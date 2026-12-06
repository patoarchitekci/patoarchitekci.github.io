import { json, isAdmin, publicQuestion, ranking, deadline, isOpen, SCHEMA, SEED, UPGRADES, QID_RE, UID_RE } from '../../../lib/ft/shared.js';

async function overview(db) {
  const state = await db.prepare('SELECT * FROM ft_state WHERE id = 1').first();
  const { results: questions } = await db.prepare('SELECT * FROM ft_questions ORDER BY pos').all();
  const { results: counts } = await db.prepare('SELECT question_id, COUNT(*) AS n FROM ft_answers GROUP BY question_id').all();
  const people = await db.prepare('SELECT COUNT(DISTINCT uid) AS n FROM ft_answers').first();
  const byId = Object.fromEntries(counts.map((c) => [c.question_id, c.n]));
  const active = questions.find((q) => q.id === state?.question_id) || null;
  return {
    active: state?.question_id || null, open: isOpen(state, active), changedAt: state?.changed_at || null, openedAt: state?.opened_at || null,
    endsAt: deadline(state, active),
    people: people?.n || 0, finished: Boolean(state?.finished),
    ranking: (await ranking(db, 20)).top,
    questions: questions.map((q) => ({ ...publicQuestion(q), answers: byId[q.id] || 0 })),
  };
}

// GET /api/ft/admin: list of questions with answer counts.
export async function onRequestGet({ request, env }) {
  if (!isAdmin(request, env)) return json({ error: 'forbidden' }, 403);
  if (!env.FT_DB) return json({ error: 'no database' }, 503);
  try { return json(await overview(env.FT_DB)); } catch { return json({ error: 'not initialised', hint: 'POST {"action":"init"}' }, 409); }
}

// POST /api/ft/admin {action, ...}: init | activate | open | close | next | off | finish | score | scores-clear | options | wipe
export async function onRequestPost({ request, env }) {
  if (!isAdmin(request, env)) return json({ error: 'forbidden' }, 403);
  if (!env.FT_DB) return json({ error: 'no database' }, 503);
  const db = env.FT_DB;
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const now = new Date().toISOString();
  // Choosing a question always leaves the end screen. Opening it starts the participant timer.
  const setState = (qid, open) =>
    db.prepare('UPDATE ft_state SET question_id = ?, is_open = ?, finished = 0, changed_at = ?, opened_at = ? WHERE id = 1')
      .bind(qid, open ? 1 : 0, now, open ? now : null).run();

  switch (body?.action) {
    case 'init': {
      await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
      for (const sql of UPGRADES) { try { await db.prepare(sql).run(); } catch { /* already applied */ } }
      await db.prepare('INSERT OR IGNORE INTO ft_state (id, question_id, is_open, changed_at) VALUES (1, NULL, 0, ?)').bind(now).run();
      await db.batch(SEED.map(([id, pos, title, text, type, options, max, seconds]) =>
        db.prepare('INSERT OR IGNORE INTO ft_questions (id, pos, title, text, type, options, max_choices, seconds) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(id, pos, title, text, type, JSON.stringify(options), max, seconds)));
      break;
    }
    case 'activate': {
      if (!QID_RE.test(String(body.id || ''))) return json({ error: 'bad id' }, 400);
      const q = await db.prepare('SELECT id FROM ft_questions WHERE id = ?').bind(body.id).first();
      if (!q) return json({ error: 'unknown question' }, 404);
      await setState(q.id, true);
      break;
    }
    case 'open': {
      // Opening again restarts the timer.
      await db.prepare('UPDATE ft_state SET is_open = 1, changed_at = ?, opened_at = ? WHERE id = 1').bind(now, now).run();
      break;
    }
    case 'close': {
      await db.prepare('UPDATE ft_state SET is_open = 0, changed_at = ? WHERE id = 1').bind(now).run();
      break;
    }
    case 'next': {
      const state = await db.prepare('SELECT question_id FROM ft_state WHERE id = 1').first();
      const cur = state?.question_id
        ? await db.prepare('SELECT pos FROM ft_questions WHERE id = ?').bind(state.question_id).first()
        : null;
      const nxt = await db.prepare('SELECT id FROM ft_questions WHERE pos > ? ORDER BY pos LIMIT 1').bind(cur?.pos ?? 0).first();
      if (!nxt) return json({ error: 'no more questions' }, 409);
      await setState(nxt.id, true);
      break;
    }
    case 'off': {
      await setState(null, false);
      break;
    }
    case 'options': {
      // Used before the last question: options come from the grouped answers to the first one.
      if (!QID_RE.test(String(body.id || '')) || !Array.isArray(body.options)) return json({ error: 'bad input' }, 400);
      const options = body.options.map((o) => String(o).trim().slice(0, 80)).filter(Boolean).slice(0, 8);
      if (options.length < 2) return json({ error: 'need 2-8 options' }, 400);
      await db.prepare('UPDATE ft_questions SET options = ? WHERE id = ?').bind(JSON.stringify(options), body.id).run();
      break;
    }
    case 'finish': {
      // End screen with the ranking for everyone.
      await db.prepare('UPDATE ft_state SET question_id = NULL, is_open = 0, finished = 1, changed_at = ? WHERE id = 1').bind(now).run();
      break;
    }
    case 'score': {
      // {scores: [{uid, questionId, points, note?}]}: one score per person and question; sending it again replaces it.
      if (!Array.isArray(body.scores) || body.scores.length < 1 || body.scores.length > 500) return json({ error: 'scores: 1-500 items' }, 400);
      const rows = [];
      for (const s of body.scores) {
        const points = Number(s?.points);
        if (!UID_RE.test(String(s?.uid || '')) || !QID_RE.test(String(s?.questionId || '')) || !Number.isInteger(points) || Math.abs(points) > 1000) {
          return json({ error: 'bad score', item: s }, 400);
        }
        rows.push([s.uid, s.questionId, points, String(s.note || '').slice(0, 200)]);
      }
      await db.batch(rows.map((r) => db.prepare(
        `INSERT INTO ft_scores (uid, question_id, points, note, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (uid, question_id) DO UPDATE SET points = excluded.points, note = excluded.note, updated_at = excluded.updated_at`,
      ).bind(...r, now)));
      break;
    }
    case 'scores-clear': {
      await db.prepare('DELETE FROM ft_scores').run();
      break;
    }
    case 'wipe': {
      if (body.confirm !== 'WIPE') return json({ error: 'send confirm: "WIPE"' }, 400);
      await db.prepare('DELETE FROM ft_answers').run();
      await db.prepare('DELETE FROM ft_scores').run();
      await setState(null, false);
      break;
    }
    default:
      return json({ error: 'unknown action' }, 400);
  }
  return json(await overview(db));
}
