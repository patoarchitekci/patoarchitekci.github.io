import { json, identity, cleanAnswer, isOpen, QID_RE } from '../../../lib/ft/shared.js';

// POST /api/ft/answer {questionId, value}: one answer per person and question; a new one replaces the old.
export async function onRequestPost({ request, env }) {
  if (!env.FT_DB) return json({ error: 'no database' }, 503);
  const { uid, nick } = identity(request);
  if (!uid || !nick) return json({ error: 'login' }, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const qid = String(body?.questionId || '');
  if (!QID_RE.test(qid)) return json({ error: 'bad question' }, 400);

  const state = await env.FT_DB.prepare('SELECT * FROM ft_state WHERE id = 1').first().catch(() => null);
  if (!state || state.question_id !== qid || !state.is_open) return json({ error: 'closed' }, 409);

  const question = await env.FT_DB.prepare('SELECT * FROM ft_questions WHERE id = ?').bind(qid).first();
  if (!question) return json({ error: 'bad question' }, 400);
  // 2 s of slack for an answer sent at the last moment on a slow network.
  if (!isOpen(state, question, Date.now() - 2000)) return json({ error: 'closed' }, 409);
  const value = cleanAnswer(question, body.value);
  if (value === null) return json({ error: 'bad answer' }, 400);

  const now = new Date().toISOString();
  await env.FT_DB.prepare(
    `INSERT INTO ft_answers (question_id, uid, nick, value, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (question_id, uid) DO UPDATE SET nick = excluded.nick, value = excluded.value, updated_at = excluded.updated_at`,
  ).bind(qid, uid, nick, JSON.stringify(value), now, now).run();
  return json({ ok: true, value });
}
