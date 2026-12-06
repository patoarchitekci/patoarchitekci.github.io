// Shared helpers for /api/ft/* (fast track live poll). Not a route: lives outside /functions.

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export const UID_RE = /^[a-f0-9]{32}$/;
export const QID_RE = /^[a-z0-9-]{1,40}$/;
export const MAX_NICK = 24;
export const MAX_TEXT = 280;

export function cookies(request) {
  const out = {};
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* skip */ }
  }
  return out;
}

// Who is calling: random id and nick come from cookies set by the app.
export function identity(request) {
  const c = cookies(request);
  const uid = UID_RE.test(c.ft_uid || '') ? c.ft_uid : null;
  const nick = (c.ft_nick || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_NICK);
  return { uid, nick };
}

export function isAdmin(request, env) {
  const key = request.headers.get('x-ft-key') || '';
  return Boolean(env.FT_ADMIN_KEY) && key.length > 0 && key === env.FT_ADMIN_KEY;
}

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ft_questions (
     id TEXT PRIMARY KEY, pos INTEGER NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL,
     type TEXT NOT NULL CHECK (type IN ('open','single','multi')),
     options TEXT NOT NULL DEFAULT '[]', max_choices INTEGER NOT NULL DEFAULT 1, seconds INTEGER NOT NULL DEFAULT 30)`,
  `CREATE TABLE IF NOT EXISTS ft_state (
     id INTEGER PRIMARY KEY CHECK (id = 1), question_id TEXT, is_open INTEGER NOT NULL DEFAULT 0, changed_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ft_answers (
     question_id TEXT NOT NULL, uid TEXT NOT NULL, nick TEXT NOT NULL, value TEXT NOT NULL,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (question_id, uid))`,
  `CREATE INDEX IF NOT EXISTS ft_answers_q ON ft_answers (question_id, updated_at)`,
  `CREATE TABLE IF NOT EXISTS ft_scores (
     uid TEXT NOT NULL, question_id TEXT NOT NULL, points INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '',
     updated_at TEXT NOT NULL, PRIMARY KEY (uid, question_id))`,
];

// Statements that fail when already applied; init runs each one and ignores that failure.
export const UPGRADES = [
  'ALTER TABLE ft_state ADD COLUMN finished INTEGER NOT NULL DEFAULT 0',
  // When the active question was opened: the participant timer counts from it.
  'ALTER TABLE ft_state ADD COLUMN opened_at TEXT',
];

// Ranking: points per person, with the nick they used last. `limit` rows from the top.
export async function ranking(db, limit = 10) {
  const { results } = await db.prepare(
    `SELECT s.uid AS uid, SUM(s.points) AS points,
            (SELECT a.nick FROM ft_answers a WHERE a.uid = s.uid ORDER BY a.updated_at DESC LIMIT 1) AS nick
     FROM ft_scores s GROUP BY s.uid HAVING SUM(s.points) <> 0 ORDER BY points DESC, MIN(s.updated_at) ASC`,
  ).all();
  let place = 0; let prev = null;
  const rows = results.map((r, i) => {
    if (r.points !== prev) { place = i + 1; prev = r.points; }
    return { uid: r.uid, place, points: r.points, who: `${r.nick || 'Anonim'} #${r.uid.slice(0, 4)}` };
  });
  return { all: rows, top: rows.slice(0, limit) };
}

export const SEED = [
  ['co-robicie', 1, 'Co robicie?', 'Dostaliście ten opis w poniedziałek rano. Co robicie jako pierwsze?', 'open', [], 1, 180],
  ['zalozenia', 2, 'Założenia z tekstu', 'Jakie założenia widzicie w opisie? Jedno na odpowiedź.', 'open', [], 1, 90],
  ['charakterystyki', 3, 'Charakterystyki', 'Wybierz 3 charakterystyki, które są tu najważniejsze.', 'multi',
    ['Dostępność', 'Niezawodność', 'Wydajność', 'Skalowalność', 'Bezpieczeństwo', 'Audytowalność', 'Prostota', 'Koszt'], 3, 45],
  ['proces', 4, 'Który proces boli najbardziej?', 'Który z tych procesów zatrzymuje firmę, gdy nie działa?', 'single',
    ['Przyjęcie zamówienia', 'Przydział kursu', 'Mapa aut', 'Rozliczenia z kierowcami'], 1, 30],
  ['przestoj', 5, 'Jak długo może nie działać?', 'Piątek, 23:00. Ile może nie działać przydział kursów?', 'single',
    ['Wcale', '5 minut', '30 minut', '4 godziny'], 1, 30],
  ['utrata', 6, 'Ile możemy stracić?', 'System padł. Ile przydzielonych kursów możemy zgubić?', 'single',
    ['Żadnego', 'Z ostatniej minuty', 'Z ostatnich 15 minut', 'Wszystko jedno, kierowca zadzwoni'], 1, 30],
  ['zdarzenie', 7, 'Krytyczne zdarzenie', 'Które zdarzenie na ścieżce kursu jest krytyczne?', 'single',
    ['Klient zamówił', 'Kierowca kliknął „biorę”', 'Kurs przydzielony', 'Auto ruszyło'], 1, 45],
  ['co-robicie-teraz', 8, 'Co robicie teraz?', 'To samo pytanie co na początku. Co robicie jako pierwsze?', 'single',
    ['Rysuję diagram usług', 'Wybieram chmurę i bazę', 'Wklejam opis do agenta', 'Idę pytać klienta'], 1, 30],
];

// The phone gets the slide's time plus this margin: the slide timer starts by hand, a moment after the question opens.
export const GRACE_SECONDS = 15;

// Server time (ms) when the question stops taking answers, or null when it has no timer.
export function deadline(state, question) {
  const opened = state && question && state.opened_at ? Date.parse(state.opened_at) : NaN;
  return Number.isFinite(opened) ? opened + (question.seconds + GRACE_SECONDS) * 1000 : null;
}

// Open for answers: opened by the presenter and still before the deadline.
export function isOpen(state, question, now = Date.now()) {
  if (!state || !state.is_open) return false;
  const end = deadline(state, question);
  return end === null || now < end;
}

export function publicQuestion(row) {
  if (!row) return null;
  return {
    id: row.id, pos: row.pos, title: row.title, text: row.text, type: row.type,
    options: JSON.parse(row.options || '[]'), max: row.max_choices, seconds: row.seconds,
  };
}

// Returns a cleaned value or null when the answer does not fit the question.
export function cleanAnswer(question, value) {
  if (question.type === 'open') {
    if (typeof value !== 'string') return null;
    const text = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, MAX_TEXT);
    return text.length ? text : null;
  }
  const count = JSON.parse(question.options || '[]').length;
  const ok = (n) => Number.isInteger(n) && n >= 0 && n < count;
  if (question.type === 'single') return ok(value) ? value : null;
  if (!Array.isArray(value)) return null;
  const picked = [...new Set(value)].filter(ok).sort((a, b) => a - b);
  return picked.length >= 1 && picked.length <= question.max_choices ? picked : null;
}
