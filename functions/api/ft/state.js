import { json, identity, publicQuestion } from '../../../lib/ft/shared.js';

// GET /api/ft/state: the active question and this person's answer to it.
export async function onRequestGet({ request, env }) {
  if (!env.FT_DB) return json({ error: 'no database' }, 503);
  const state = await env.FT_DB.prepare('SELECT question_id, is_open FROM ft_state WHERE id = 1').first().catch(() => null);
  if (!state || !state.question_id) return json({ question: null, open: false, mine: null });

  const row = await env.FT_DB.prepare('SELECT * FROM ft_questions WHERE id = ?').bind(state.question_id).first();
  const { uid } = identity(request);
  let mine = null;
  if (row && uid) {
    const a = await env.FT_DB.prepare('SELECT value FROM ft_answers WHERE question_id = ? AND uid = ?')
      .bind(row.id, uid).first();
    if (a) mine = JSON.parse(a.value);
  }
  return json({ question: publicQuestion(row), open: Boolean(state.is_open), mine });
}
