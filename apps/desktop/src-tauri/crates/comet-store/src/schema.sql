-- Comet local cache. One database per Mac, shared by every connected account.

CREATE TABLE accounts (
  id            TEXT PRIMARY KEY,           -- the Gmail address
  name          TEXT NOT NULL,              -- short label the user sees, e.g. "Work"
  domain        TEXT NOT NULL,              -- e.g. "kugie.app"
  color         INTEGER NOT NULL DEFAULT 0, -- index into --color-account-N
  position      INTEGER NOT NULL DEFAULT 0, -- order for ⌃1..⌃9
  history_id    TEXT,                       -- Gmail history cursor
  synced_at     INTEGER,                    -- unix ms of the last successful sync
  sync_state    TEXT NOT NULL DEFAULT 'new',-- new | initial | ready | error
  sync_error    TEXT,
  created_at    INTEGER NOT NULL
);

CREATE TABLE messages (
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id            TEXT NOT NULL,
  thread_id     TEXT NOT NULL,
  internal_date INTEGER NOT NULL,           -- unix ms
  from_name     TEXT NOT NULL DEFAULT '',
  from_email    TEXT NOT NULL DEFAULT '',
  to_json       TEXT NOT NULL DEFAULT '[]',
  cc_json       TEXT NOT NULL DEFAULT '[]',
  reply_to      TEXT,
  subject       TEXT NOT NULL DEFAULT '',
  snippet       TEXT NOT NULL DEFAULT '',
  body_text     TEXT,
  body_html     TEXT,
  labels_json   TEXT NOT NULL DEFAULT '[]',
  unread        INTEGER NOT NULL DEFAULT 0,
  starred       INTEGER NOT NULL DEFAULT 0,
  in_inbox      INTEGER NOT NULL DEFAULT 0,
  in_trash      INTEGER NOT NULL DEFAULT 0,
  is_sent       INTEGER NOT NULL DEFAULT 0,
  is_draft      INTEGER NOT NULL DEFAULT 0,
  category      TEXT,                       -- personal | promotions | social | updates | forums
  list_unsubscribe      TEXT,
  list_unsubscribe_post INTEGER NOT NULL DEFAULT 0,
  precedence    TEXT,
  message_id_header TEXT,
  references_header TEXT,
  attachments_json  TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (account_id, id)
);
CREATE INDEX messages_thread ON messages(account_id, thread_id);
CREATE INDEX messages_date ON messages(internal_date DESC);

-- One row per thread, recomputed from its messages whenever one changes.
CREATE TABLE threads (
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id            TEXT NOT NULL,
  subject       TEXT NOT NULL,
  snippet       TEXT NOT NULL,
  last_date     INTEGER NOT NULL,
  message_count INTEGER NOT NULL,
  participants_json TEXT NOT NULL,          -- display names, oldest first, excluding the account
  last_from_email   TEXT NOT NULL,
  last_from_name    TEXT NOT NULL,
  unread        INTEGER NOT NULL,
  starred       INTEGER NOT NULL,
  in_inbox      INTEGER NOT NULL,
  in_trash      INTEGER NOT NULL,
  category      TEXT,
  kind          TEXT NOT NULL DEFAULT 'person', -- person | newsletters | notifications | receipts | social | updates
  kind_source   TEXT NOT NULL DEFAULT 'rules',  -- rules | ai | override
  PRIMARY KEY (account_id, id)
);
CREATE INDEX threads_inbox ON threads(in_inbox, last_date DESC);

-- Addresses the user has sent mail to: a strong "this is a person" signal.
CREATE TABLE correspondents (
  email         TEXT PRIMARY KEY,
  last_sent     INTEGER NOT NULL
);

-- The user's corrections: a sender moved to a stack, or back to conversations. Always wins.
CREATE TABLE sender_overrides (
  email         TEXT PRIMARY KEY,
  kind          TEXT NOT NULL,
  updated_at    INTEGER NOT NULL
);

-- Senders whose remote images always load.
CREATE TABLE image_allowlist (
  email         TEXT PRIMARY KEY
);

-- Send later: mail Comet holds and sends itself.
CREATE TABLE outbox (
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  send_at       INTEGER NOT NULL,
  raw           BLOB NOT NULL,
  thread_id     TEXT,
  draft_id      TEXT,
  summary       TEXT NOT NULL,
  state         TEXT NOT NULL DEFAULT 'scheduled', -- scheduled | sending | sent | failed | canceled
  error         TEXT,
  created_at    INTEGER NOT NULL
);

-- Remind me: threads archived now and returned to the inbox later.
CREATE TABLE snoozes (
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  thread_id     TEXT NOT NULL,
  until         INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  PRIMARY KEY (account_id, thread_id)
);

-- Every AI call, for the usage screen.
CREATE TABLE ai_usage (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  at            INTEGER NOT NULL,
  account_id    TEXT,
  feature       TEXT NOT NULL,              -- sorting | write | summary
  model         TEXT NOT NULL,
  input_tokens  INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cost_usd      REAL NOT NULL,
  emails        INTEGER NOT NULL DEFAULT 0, -- emails sorted by this call
  kept          INTEGER NOT NULL DEFAULT 0  -- of those, how many the user did not move afterwards
);
CREATE INDEX ai_usage_at ON ai_usage(at);

CREATE TABLE settings (
  key           TEXT PRIMARY KEY,
  value         TEXT NOT NULL
);

CREATE VIRTUAL TABLE messages_fts USING fts5(
  subject, sender, body,
  account_id UNINDEXED, message_id UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);
