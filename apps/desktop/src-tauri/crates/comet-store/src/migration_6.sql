-- Conversations the user moved after the AI sorted them.
CREATE TABLE ai_corrections (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  at            INTEGER NOT NULL,
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  thread_id     TEXT NOT NULL,
  from_kind     TEXT NOT NULL,
  to_kind       TEXT NOT NULL
);
CREATE INDEX ai_corrections_at ON ai_corrections(at);

-- Two-line summaries of long threads, rewritten when the thread grows.
CREATE TABLE ai_summaries (
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  thread_id     TEXT NOT NULL,
  message_count INTEGER NOT NULL,
  text          TEXT NOT NULL,
  at            INTEGER NOT NULL,
  PRIMARY KEY (account_id, thread_id)
);
