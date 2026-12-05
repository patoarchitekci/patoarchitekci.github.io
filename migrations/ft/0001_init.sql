-- Fast track live poll. The same statements run from POST /api/ft/admin {"action":"init"}.
CREATE TABLE IF NOT EXISTS ft_questions (
  id TEXT PRIMARY KEY, pos INTEGER NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('open','single','multi')),
  options TEXT NOT NULL DEFAULT '[]', max_choices INTEGER NOT NULL DEFAULT 1, seconds INTEGER NOT NULL DEFAULT 30);
CREATE TABLE IF NOT EXISTS ft_state (
  id INTEGER PRIMARY KEY CHECK (id = 1), question_id TEXT, is_open INTEGER NOT NULL DEFAULT 0, changed_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ft_answers (
  question_id TEXT NOT NULL, uid TEXT NOT NULL, nick TEXT NOT NULL, value TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (question_id, uid));
CREATE INDEX IF NOT EXISTS ft_answers_q ON ft_answers (question_id, updated_at);
