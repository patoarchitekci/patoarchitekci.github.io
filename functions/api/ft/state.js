import { json, identity, publicQuestion, ranking, deadline, isOpen, GRACE_SECONDS } from '../../../lib/ft/shared.js';

// GET /api/ft/state: the active question and this person's answer to it.
export async function onRequestGet({ request, env }) {
  if (!env.FT_DB) return json({ error: 'no database' }, 503);
  const state = await env.FT_DB.prepare('SELECT * FROM ft_state WHERE id = 1').first().catch(() => null);
  if (state && state.finished) {
    const { uid } = identity(request);
    const r = await ranking(env.FT_DB, 10);
    const me = uid ? r.all.find((x) => x.uid === uid) : null;
    return json({
      question: null, open: false, mine: null, finished: true,
      ranking: { top: r.top.map(({ place, points, who }) => ({ place, points, who })), me: me ? { place: me.place, points: me.points } : null, people: r.all.length },
    });
  }
  if (!state || !state.question_id) return json({ question: null, open: false, mine: null, finished: false });

  const row = await env.FT_DB.prepare('SELECT * FROM ft_questions WHERE id = ?').bind(state.question_id).first();
  const { uid } = identity(request);
  let mine = null;
  if (row && uid) {
    const a = await env.FT_DB.prepare('SELECT value FROM ft_answers WHERE question_id = ? AND uid = ?')
      .bind(row.id, uid).first();
    if (a) mine = JSON.parse(a.value);
  }
  // Timer: both values are server time in ms, so the phone only needs the difference to its own clock.
  // The question closes by itself at endsAt.
  const now = Date.now();
  const open = isOpen(state, row, now);
  return json({
    question: publicQuestion(row), open, mine, finished: false,
    now, endsAt: open ? deadline(state, row) : null, total: row ? row.seconds + GRACE_SECONDS : null,
  });
}
