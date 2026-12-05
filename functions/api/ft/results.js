import { json, isAdmin, publicQuestion, QID_RE } from '../../../lib/ft/shared.js';

// GET /api/ft/results?q=<id>&since=<iso>: raw answers for the presenter and for the analysis session.
export async function onRequestGet({ request, env }) {
  if (!isAdmin(request, env)) return json({ error: 'forbidden' }, 403);
  if (!env.FT_DB) return json({ error: 'no database' }, 503);
  const url = new URL(request.url);
  const state = await env.FT_DB.prepare('SELECT question_id, is_open FROM ft_state WHERE id = 1').first();
  const qid = url.searchParams.get('q') || state?.question_id;
  if (!qid || !QID_RE.test(qid)) return json({ question: null, answers: [], counts: null });

  const row = await env.FT_DB.prepare('SELECT * FROM ft_questions WHERE id = ?').bind(qid).first();
  if (!row) return json({ error: 'unknown question' }, 404);
  const since = url.searchParams.get('since') || '';
  const { results } = await env.FT_DB.prepare(
    'SELECT uid, nick, value, updated_at FROM ft_answers WHERE question_id = ? AND updated_at > ? ORDER BY updated_at',
  ).bind(qid, since).all();

  const question = publicQuestion(row);
  const answers = results.map((r) => ({ uid: r.uid, who: `${r.nick} #${r.uid.slice(0, 4)}`, value: JSON.parse(r.value), at: r.updated_at }));
  let counts = null;
  if (question.type !== 'open' && !since) {
    counts = question.options.map(() => 0);
    for (const a of answers) for (const i of [].concat(a.value)) counts[i] += 1;
  }
  return json({ question, active: state?.question_id === qid, open: Boolean(state?.is_open), total: answers.length, counts, answers });
}
