-- The address mail came in on when it isn't the account's own: a Google Group, an alias or a
-- plus-address. On a message, from_* is then the real sender behind "X via Group".
ALTER TABLE messages ADD COLUMN via_name TEXT;
ALTER TABLE messages ADD COLUMN via_email TEXT;
ALTER TABLE threads ADD COLUMN via_name TEXT;
ALTER TABLE threads ADD COLUMN via_email TEXT;
