-- Ranking. The same statements run from POST /api/ft/admin {"action":"init"}.
CREATE TABLE IF NOT EXISTS ft_scores (
  uid TEXT NOT NULL, question_id TEXT NOT NULL, points INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL, PRIMARY KEY (uid, question_id));
ALTER TABLE ft_state ADD COLUMN finished INTEGER NOT NULL DEFAULT 0;
