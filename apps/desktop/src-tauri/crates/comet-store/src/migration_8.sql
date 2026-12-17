-- Where each message sits in the search index. The index's account_id and message_id columns are
-- UNINDEXED, so finding a message's row by them read the whole index: seconds per message on a
-- large mailbox, with the store locked. This finds it by rowid instead.
CREATE TABLE messages_fts_map (
  account_id    TEXT NOT NULL,
  message_id    TEXT NOT NULL,
  fts_rowid     INTEGER NOT NULL,
  PRIMARY KEY (account_id, message_id)
) WITHOUT ROWID;

-- The newest row per message wins; any older duplicates are dropped from the index.
INSERT OR REPLACE INTO messages_fts_map (account_id, message_id, fts_rowid)
  SELECT account_id, message_id, rowid FROM messages_fts ORDER BY rowid;
DELETE FROM messages_fts WHERE rowid NOT IN (SELECT fts_rowid FROM messages_fts_map);
