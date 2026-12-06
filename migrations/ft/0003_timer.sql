-- Timer for participants: when the active question was opened. Applied by POST /api/ft/admin {"action":"init"} too.
ALTER TABLE ft_state ADD COLUMN opened_at TEXT;
