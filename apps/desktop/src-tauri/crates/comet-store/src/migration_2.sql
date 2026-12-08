-- Actions taken while offline (or whose Gmail call failed), replayed on the next sync.
CREATE TABLE pending_ops (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  thread_id   TEXT NOT NULL,
  op          TEXT NOT NULL,   -- JSON: { "add": [...], "remove": [...] } or { "trash": true }
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
