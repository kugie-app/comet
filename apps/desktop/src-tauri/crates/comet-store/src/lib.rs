//! Comet's local cache: accounts, messages, threads, queues and AI usage in one SQLite file.
//!
//! Threads are derived: every write to `messages` recomputes the thread row, so readers only
//! ever query `threads` for lists and `messages` for a thread's contents.

use rusqlite::{Connection, OptionalExtension, params};
use rusqlite_migration::{M, Migrations};
use serde::{Deserialize, Serialize};
use std::path::Path;

pub use rusqlite;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error(transparent)]
    Sql(#[from] rusqlite::Error),
    #[error(transparent)]
    Migration(#[from] rusqlite_migration::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, Error>;

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AccountStats {
    pub messages: i64,
    pub bytes: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub name: String,
    pub domain: String,
    pub color: i64,
    pub position: i64,
    pub history_id: Option<String>,
    pub synced_at: Option<i64>,
    pub sync_state: String,
    pub sync_error: Option<String>,
}

impl Account {
    /// A new account named after its address: "Work" for a company domain, "Personal" for gmail.com.
    pub fn new(email: &str, position: i64) -> Self {
        let domain = email.rsplit('@').next().unwrap_or("").to_lowercase();
        let personal = matches!(domain.as_str(), "gmail.com" | "googlemail.com");
        Account {
            id: email.to_lowercase(),
            name: if personal { "Personal".into() } else { "Work".into() },
            domain,
            color: position % 3 + 1,
            position,
            history_id: None,
            synced_at: None,
            sync_state: "new".into(),
            sync_error: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Addr {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentMeta {
    /// Position among the message's attachments; used to extract it from the raw message.
    pub index: usize,
    pub filename: String,
    pub mime: String,
    pub size: usize,
    /// Content-ID for inline images (without angle brackets).
    pub content_id: Option<String>,
    pub inline: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub account_id: String,
    pub id: String,
    pub thread_id: String,
    pub internal_date: i64,
    pub from: Addr,
    pub to: Vec<Addr>,
    pub cc: Vec<Addr>,
    pub reply_to: Option<String>,
    pub subject: String,
    pub snippet: String,
    pub body_text: Option<String>,
    pub body_html: Option<String>,
    pub labels: Vec<String>,
    pub list_unsubscribe: Option<String>,
    pub list_unsubscribe_post: bool,
    pub precedence: Option<String>,
    pub message_id_header: Option<String>,
    pub references_header: Option<String>,
    pub attachments: Vec<AttachmentMeta>,
    /// The address the mail came in on, when it isn't the account's own: a Google Group, an
    /// alias or a plus-address. `from` is then the real sender behind "X via Group".
    #[serde(default)]
    pub via: Option<Addr>,
}

impl Message {
    pub fn has(&self, label: &str) -> bool {
        self.labels.iter().any(|l| l == label)
    }
    pub fn category(&self) -> Option<&'static str> {
        for (label, cat) in [
            ("CATEGORY_PROMOTIONS", "promotions"),
            ("CATEGORY_SOCIAL", "social"),
            ("CATEGORY_UPDATES", "updates"),
            ("CATEGORY_FORUMS", "forums"),
            ("CATEGORY_PERSONAL", "personal"),
        ] {
            if self.has(label) {
                return Some(cat);
            }
        }
        None
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    pub account_id: String,
    pub id: String,
    pub subject: String,
    pub snippet: String,
    pub last_date: i64,
    pub message_count: i64,
    pub participants: Vec<String>,
    pub last_from_email: String,
    pub last_from_name: String,
    pub unread: bool,
    pub starred: bool,
    pub in_inbox: bool,
    pub category: Option<String>,
    pub kind: String,
    pub kind_source: String,
    /// The newest message carrying a List-Unsubscribe header, if any.
    pub unsubscribe_id: Option<String>,
    /// The address the newest message that has one came in on (see `Message::via`).
    pub via: Option<Addr>,
}

/// Which threads a list query returns.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum View {
    Inbox,
    Starred,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiUsage {
    pub at: i64,
    pub account_id: Option<String>,
    pub feature: String,
    pub model: String,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cost_usd: f64,
    pub emails: i64,
    pub kept: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboxItem {
    pub id: String,
    pub account_id: String,
    pub send_at: i64,
    pub raw: Vec<u8>,
    pub thread_id: Option<String>,
    pub draft_id: Option<String>,
    pub summary: String,
    pub state: String,
    pub error: Option<String>,
    /// The composer's state as JSON, so Undo can reopen it.
    #[serde(default)]
    pub draft: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snooze {
    pub account_id: String,
    pub thread_id: String,
    pub until: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PendingOp {
    pub id: i64,
    pub account_id: String,
    pub thread_id: String,
    pub op: serde_json::Value,
    pub attempts: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub account_id: String,
    pub message_id: String,
    pub thread_id: String,
    pub subject: String,
    pub sender: String,
    pub snippet: String,
    pub internal_date: i64,
}

fn migrations() -> Migrations<'static> {
    Migrations::new(vec![
        M::up(include_str!("schema.sql")),
        M::up(include_str!("migration_2.sql")),
        M::up("ALTER TABLE threads ADD COLUMN ai_pending INTEGER NOT NULL DEFAULT 0;"),
        M::up("ALTER TABLE threads ADD COLUMN unsubscribe_id TEXT;"),
        M::up("ALTER TABLE outbox ADD COLUMN draft_json TEXT;"),
        M::up(include_str!("migration_6.sql")),
        M::up(include_str!("migration_7.sql")),
        M::up(include_str!("migration_8.sql")),
    ])
}

pub struct Store {
    conn: Connection,
}

const THREAD_COLS: &str = "account_id, id, subject, snippet, last_date, message_count, participants_json, \
    last_from_email, last_from_name, unread, starred, in_inbox, category, kind, kind_source, unsubscribe_id, \
    via_name, via_email";

fn thread_from_row(r: &rusqlite::Row) -> rusqlite::Result<Thread> {
    let participants: String = r.get(6)?;
    Ok(Thread {
        account_id: r.get(0)?,
        id: r.get(1)?,
        subject: r.get(2)?,
        snippet: r.get(3)?,
        last_date: r.get(4)?,
        message_count: r.get(5)?,
        participants: serde_json::from_str(&participants).unwrap_or_default(),
        last_from_email: r.get(7)?,
        last_from_name: r.get(8)?,
        unread: r.get(9)?,
        starred: r.get(10)?,
        in_inbox: r.get(11)?,
        category: r.get(12)?,
        kind: r.get(13)?,
        kind_source: r.get(14)?,
        unsubscribe_id: r.get(15)?,
        via: via_from(r.get(16)?, r.get(17)?),
    })
}

const MESSAGE_COLS: &str = "account_id, id, thread_id, internal_date, from_name, from_email, to_json, cc_json, \
    reply_to, subject, snippet, body_text, body_html, labels_json, list_unsubscribe, list_unsubscribe_post, \
    precedence, message_id_header, references_header, attachments_json, via_name, via_email";

fn via_from(name: Option<String>, email: Option<String>) -> Option<Addr> {
    email.map(|email| Addr { name: name.unwrap_or_default(), email })
}

fn message_from_row(r: &rusqlite::Row) -> rusqlite::Result<Message> {
    let to: String = r.get(6)?;
    let cc: String = r.get(7)?;
    let labels: String = r.get(13)?;
    let attachments: String = r.get(19)?;
    Ok(Message {
        account_id: r.get(0)?,
        id: r.get(1)?,
        thread_id: r.get(2)?,
        internal_date: r.get(3)?,
        from: Addr { name: r.get(4)?, email: r.get(5)? },
        to: serde_json::from_str(&to).unwrap_or_default(),
        cc: serde_json::from_str(&cc).unwrap_or_default(),
        reply_to: r.get(8)?,
        subject: r.get(9)?,
        snippet: r.get(10)?,
        body_text: r.get(11)?,
        body_html: r.get(12)?,
        labels: serde_json::from_str(&labels).unwrap_or_default(),
        list_unsubscribe: r.get(14)?,
        list_unsubscribe_post: r.get(15)?,
        precedence: r.get(16)?,
        message_id_header: r.get(17)?,
        references_header: r.get(18)?,
        attachments: serde_json::from_str(&attachments).unwrap_or_default(),
        via: via_from(r.get(20)?, r.get(21)?),
    })
}

fn account_from_row(r: &rusqlite::Row) -> rusqlite::Result<Account> {
    Ok(Account {
        id: r.get(0)?,
        name: r.get(1)?,
        domain: r.get(2)?,
        color: r.get(3)?,
        position: r.get(4)?,
        history_id: r.get(5)?,
        synced_at: r.get(6)?,
        sync_state: r.get(7)?,
        sync_error: r.get(8)?,
    })
}

/// Plain text for the search index: strip tags from HTML when there is no text part.
pub fn html_to_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len() / 2);
    let mut in_tag = false;
    let mut in_skip = false;
    let lower = html.to_lowercase();
    let bytes: Vec<char> = html.chars().collect();
    let lower_chars: Vec<char> = lower.chars().collect();
    let mut i = 0;
    while i < bytes.len() {
        let c = bytes[i];
        if c == '<' {
            let rest: String = lower_chars[i..lower_chars.len().min(i + 8)].iter().collect();
            if rest.starts_with("<style") || rest.starts_with("<script") {
                in_skip = true;
            } else if rest.starts_with("</style") || rest.starts_with("</scrip") {
                in_skip = false;
            }
            in_tag = true;
        } else if c == '>' {
            in_tag = false;
            out.push(' ');
        } else if !in_tag && !in_skip {
            out.push(c);
        }
        i += 1;
    }
    let out = out.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">");
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        let mut conn = Connection::open(path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        Self::init(&mut conn)?;
        Ok(Store { conn })
    }

    pub fn open_in_memory() -> Result<Self> {
        let mut conn = Connection::open_in_memory()?;
        Self::init(&mut conn)?;
        Ok(Store { conn })
    }

    fn init(conn: &mut Connection) -> Result<()> {
        conn.pragma_update(None, "foreign_keys", "ON")?;
        migrations().to_latest(conn)?;
        Ok(())
    }

    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    // ---- accounts -------------------------------------------------------------------------

    pub fn upsert_account(&self, a: &Account) -> Result<()> {
        self.conn.execute(
            "INSERT INTO accounts (id, name, domain, color, position, history_id, synced_at, sync_state, sync_error, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, domain = excluded.domain, color = excluded.color,
               position = excluded.position, history_id = excluded.history_id, synced_at = excluded.synced_at,
               sync_state = excluded.sync_state, sync_error = excluded.sync_error",
            params![
                a.id, a.name, a.domain, a.color, a.position, a.history_id, a.synced_at, a.sync_state, a.sync_error,
                now_ms()
            ],
        )?;
        Ok(())
    }

    pub fn accounts(&self) -> Result<Vec<Account>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, domain, color, position, history_id, synced_at, sync_state, sync_error
             FROM accounts ORDER BY position, created_at",
        )?;
        let rows = stmt.query_map([], account_from_row)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn account(&self, id: &str) -> Result<Option<Account>> {
        Ok(self
            .conn
            .query_row(
                "SELECT id, name, domain, color, position, history_id, synced_at, sync_state, sync_error
                 FROM accounts WHERE id = ?1",
                [id],
                account_from_row,
            )
            .optional()?)
    }

    /// Removes the account and everything cached for it. Never touches Gmail.
    pub fn delete_account(&self, id: &str) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "DELETE FROM messages_fts WHERE rowid IN (SELECT fts_rowid FROM messages_fts_map WHERE account_id = ?1)",
            [id],
        )?;
        tx.execute("DELETE FROM messages_fts_map WHERE account_id = ?1", [id])?;
        tx.execute("DELETE FROM accounts WHERE id = ?1", [id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn set_sync_state(&self, id: &str, state: &str, error: Option<&str>) -> Result<()> {
        self.conn.execute(
            "UPDATE accounts SET sync_state = ?2, sync_error = ?3 WHERE id = ?1",
            params![id, state, error],
        )?;
        Ok(())
    }

    pub fn set_history_id(&self, id: &str, history_id: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE accounts SET history_id = ?2, synced_at = ?3 WHERE id = ?1",
            params![id, history_id, now_ms()],
        )?;
        Ok(())
    }

    pub fn rename_account(&self, id: &str, name: &str) -> Result<()> {
        self.conn.execute("UPDATE accounts SET name = ?2 WHERE id = ?1", params![id, name])?;
        Ok(())
    }

    pub fn set_account_color(&self, id: &str, color: i64) -> Result<()> {
        self.conn.execute("UPDATE accounts SET color = ?2 WHERE id = ?1", params![id, color])?;
        Ok(())
    }

    /// Moves an account to the front: it becomes the default and takes ⌃1. Others keep their order.
    pub fn make_default_account(&self, id: &str) -> Result<()> {
        let mut ids: Vec<String> = self.accounts()?.into_iter().map(|a| a.id).collect();
        let Some(i) = ids.iter().position(|a| a == id) else { return Ok(()) };
        let first = ids.remove(i);
        ids.insert(0, first);
        let tx = self.conn.unchecked_transaction()?;
        for (pos, a) in ids.iter().enumerate() {
            tx.execute("UPDATE accounts SET position = ?2 WHERE id = ?1", params![a, pos as i64])?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Forgets the sync cursor so the next sync starts from scratch. Cached mail stays.
    pub fn reset_history(&self, id: &str) -> Result<()> {
        self.conn
            .execute("UPDATE accounts SET history_id = NULL, sync_state = 'new', sync_error = NULL WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Messages and approximate bytes cached for an account: bodies, snippets and headers.
    pub fn account_stats(&self, id: &str) -> Result<AccountStats> {
        Ok(self.conn.query_row(
            "SELECT COUNT(*),
                    COALESCE(SUM(LENGTH(COALESCE(body_text, '')) + LENGTH(COALESCE(body_html, ''))
                                 + LENGTH(snippet) + LENGTH(subject) + 512), 0)
             FROM messages WHERE account_id = ?1",
            [id],
            |r| Ok(AccountStats { messages: r.get(0)?, bytes: r.get(1)? }),
        )?)
    }

    /// Outbox items still waiting to be sent from an account.
    pub fn scheduled_outbox_for(&self, account: &str) -> Result<Vec<OutboxItem>> {
        Ok(self.scheduled_outbox()?.into_iter().filter(|o| o.account_id == account).collect())
    }

    // ---- messages and threads ---------------------------------------------------------------

    /// Inserts or replaces a message, refreshes its thread and the search index.
    pub fn upsert_message(&self, m: &Message) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            &format!(
                "INSERT OR REPLACE INTO messages ({MESSAGE_COLS}, unread, starred, in_inbox, in_trash, is_sent, is_draft, category)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20,
                         ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29)"
            ),
            params![
                m.account_id,
                m.id,
                m.thread_id,
                m.internal_date,
                m.from.name,
                m.from.email.to_lowercase(),
                serde_json::to_string(&m.to)?,
                serde_json::to_string(&m.cc)?,
                m.reply_to,
                m.subject,
                m.snippet,
                m.body_text,
                m.body_html,
                serde_json::to_string(&m.labels)?,
                m.list_unsubscribe,
                m.list_unsubscribe_post,
                m.precedence,
                m.message_id_header,
                m.references_header,
                serde_json::to_string(&m.attachments)?,
                m.via.as_ref().map(|v| v.name.as_str()),
                m.via.as_ref().map(|v| v.email.to_lowercase()),
                m.has("UNREAD"),
                m.has("STARRED"),
                m.has("INBOX"),
                m.has("TRASH") || m.has("SPAM"),
                m.has("SENT"),
                m.has("DRAFT"),
                m.category(),
            ],
        )?;
        Self::unindex_in(&tx, &m.account_id, &m.id)?;
        let body = match (&m.body_text, &m.body_html) {
            (Some(t), _) if !t.trim().is_empty() => t.clone(),
            (_, Some(h)) => html_to_text(h),
            _ => m.snippet.clone(),
        };
        tx.execute(
            "INSERT INTO messages_fts (subject, sender, body, account_id, message_id) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![m.subject, format!("{} {}", m.from.name, m.from.email), body, m.account_id, m.id],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO messages_fts_map (account_id, message_id, fts_rowid) VALUES (?1, ?2, ?3)",
            params![m.account_id, m.id, tx.last_insert_rowid()],
        )?;
        if m.has("SENT") {
            for a in m.to.iter().chain(m.cc.iter()) {
                tx.execute(
                    "INSERT INTO correspondents (email, last_sent) VALUES (?1, ?2)
                     ON CONFLICT(email) DO UPDATE SET last_sent = max(last_sent, excluded.last_sent)",
                    params![a.email.to_lowercase(), m.internal_date],
                )?;
            }
        }
        Self::refresh_thread_in(&tx, &m.account_id, &m.thread_id)?;
        tx.commit()?;
        Ok(())
    }

    /// Replaces a message's labels (from Gmail history or after a local action).
    pub fn set_labels(&self, account_id: &str, id: &str, labels: &[String]) -> Result<bool> {
        let thread_id: Option<String> = self
            .conn
            .query_row(
                "SELECT thread_id FROM messages WHERE account_id = ?1 AND id = ?2",
                params![account_id, id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(thread_id) = thread_id else { return Ok(false) };
        let m = Message { labels: labels.to_vec(), ..Default::default() };
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "UPDATE messages SET labels_json = ?3, unread = ?4, starred = ?5, in_inbox = ?6, in_trash = ?7,
               is_sent = ?8, is_draft = ?9, category = ?10
             WHERE account_id = ?1 AND id = ?2",
            params![
                account_id,
                id,
                serde_json::to_string(labels)?,
                m.has("UNREAD"),
                m.has("STARRED"),
                m.has("INBOX"),
                m.has("TRASH") || m.has("SPAM"),
                m.has("SENT"),
                m.has("DRAFT"),
                m.category(),
            ],
        )?;
        Self::refresh_thread_in(&tx, account_id, &thread_id)?;
        tx.commit()?;
        Ok(true)
    }

    /// Adds and removes labels on every message of a thread; returns the message ids touched.
    pub fn modify_thread_labels(
        &self,
        account_id: &str,
        thread_id: &str,
        add: &[&str],
        remove: &[&str],
    ) -> Result<Vec<String>> {
        let msgs = self.thread_messages(account_id, thread_id)?;
        let mut ids = vec![];
        for m in msgs {
            let mut labels: Vec<String> = m.labels.into_iter().filter(|l| !remove.contains(&l.as_str())).collect();
            for a in add {
                if !labels.iter().any(|l| l == a) {
                    labels.push((*a).to_string());
                }
            }
            self.set_labels(account_id, &m.id, &labels)?;
            ids.push(m.id);
        }
        Ok(ids)
    }

    pub fn delete_message(&self, account_id: &str, id: &str) -> Result<()> {
        let thread_id: Option<String> = self
            .conn
            .query_row(
                "SELECT thread_id FROM messages WHERE account_id = ?1 AND id = ?2",
                params![account_id, id],
                |r| r.get(0),
            )
            .optional()?;
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM messages WHERE account_id = ?1 AND id = ?2", params![account_id, id])?;
        Self::unindex_in(&tx, account_id, id)?;
        if let Some(t) = thread_id {
            Self::refresh_thread_in(&tx, account_id, &t)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn has_message(&self, account_id: &str, id: &str) -> Result<bool> {
        Ok(self
            .conn
            .query_row(
                "SELECT 1 FROM messages WHERE account_id = ?1 AND id = ?2",
                params![account_id, id],
                |_| Ok(()),
            )
            .optional()?
            .is_some())
    }

    /// Takes a message out of the search index, finding its row by rowid: the index's own
    /// account_id and message_id columns are unindexed, so a lookup by them reads every row.
    fn unindex_in(conn: &Connection, account_id: &str, message_id: &str) -> Result<()> {
        let rowid: Option<i64> = conn
            .query_row(
                "SELECT fts_rowid FROM messages_fts_map WHERE account_id = ?1 AND message_id = ?2",
                params![account_id, message_id],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(rowid) = rowid {
            conn.execute("DELETE FROM messages_fts WHERE rowid = ?1", [rowid])?;
            conn.execute(
                "DELETE FROM messages_fts_map WHERE account_id = ?1 AND message_id = ?2",
                params![account_id, message_id],
            )?;
        }
        Ok(())
    }

    fn refresh_thread_in(conn: &Connection, account_id: &str, thread_id: &str) -> Result<()> {
        let mut stmt = conn.prepare(&format!(
            "SELECT {MESSAGE_COLS} FROM messages
             WHERE account_id = ?1 AND thread_id = ?2 AND is_draft = 0 ORDER BY internal_date"
        ))?;
        let msgs: Vec<Message> =
            stmt.query_map(params![account_id, thread_id], message_from_row)?.collect::<rusqlite::Result<_>>()?;
        if msgs.is_empty() {
            conn.execute("DELETE FROM threads WHERE account_id = ?1 AND id = ?2", params![account_id, thread_id])?;
            return Ok(());
        }
        let first = &msgs[0];
        let last = msgs.last().unwrap();
        let mut participants: Vec<String> = vec![];
        for m in &msgs {
            let name = if m.from.email.eq_ignore_ascii_case(account_id) {
                "You".to_string()
            } else if m.from.name.is_empty() {
                m.from.email.clone()
            } else {
                m.from.name.clone()
            };
            if !participants.contains(&name) {
                participants.push(name);
            }
        }
        let any = |f: &dyn Fn(&Message) -> bool| msgs.iter().any(f);
        let in_inbox = any(&|m| m.has("INBOX"));
        let in_trash = msgs.iter().all(|m| m.has("TRASH") || m.has("SPAM"));
        // Category comes from the newest message that has one.
        let category = msgs.iter().rev().find_map(|m| m.category());
        let unsubscribe_id = msgs.iter().rev().find(|m| m.list_unsubscribe.is_some()).map(|m| m.id.clone());
        let via = msgs.iter().rev().find_map(|m| m.via.as_ref());
        // Keep the classification already stored; the sorter updates it separately.
        conn.execute(
            "INSERT INTO threads (account_id, id, subject, snippet, last_date, message_count, participants_json,
               last_from_email, last_from_name, unread, starred, in_inbox, in_trash, category, unsubscribe_id,
               via_name, via_email)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
             ON CONFLICT(account_id, id) DO UPDATE SET subject = excluded.subject, snippet = excluded.snippet,
               last_date = excluded.last_date, message_count = excluded.message_count,
               participants_json = excluded.participants_json, last_from_email = excluded.last_from_email,
               last_from_name = excluded.last_from_name, unread = excluded.unread, starred = excluded.starred,
               in_inbox = excluded.in_inbox, in_trash = excluded.in_trash, category = excluded.category,
               unsubscribe_id = excluded.unsubscribe_id, via_name = excluded.via_name, via_email = excluded.via_email",
            params![
                account_id,
                thread_id,
                if first.subject.is_empty() { "(no subject)" } else { &first.subject },
                last.snippet,
                last.internal_date,
                msgs.len() as i64,
                serde_json::to_string(&participants)?,
                last.from.email,
                last.from.name,
                any(&|m| m.has("UNREAD")),
                any(&|m| m.has("STARRED")),
                in_inbox,
                in_trash,
                category,
                unsubscribe_id,
                via.map(|v| v.name.as_str()),
                via.map(|v| v.email.to_lowercase()),
            ],
        )?;
        Ok(())
    }

    pub fn threads(&self, view: View, account: Option<&str>) -> Result<Vec<Thread>> {
        let filter = match view {
            View::Inbox => "in_inbox = 1",
            View::Starred => "starred = 1 AND in_trash = 0",
        };
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {THREAD_COLS} FROM threads WHERE {filter} AND (?1 IS NULL OR account_id = ?1)
             ORDER BY last_date DESC LIMIT 2000"
        ))?;
        let rows = stmt.query_map([account], thread_from_row)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn thread(&self, account_id: &str, id: &str) -> Result<Option<Thread>> {
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {THREAD_COLS} FROM threads WHERE account_id = ?1 AND id = ?2"),
                params![account_id, id],
                thread_from_row,
            )
            .optional()?)
    }

    pub fn thread_messages(&self, account_id: &str, thread_id: &str) -> Result<Vec<Message>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {MESSAGE_COLS} FROM messages WHERE account_id = ?1 AND thread_id = ?2 ORDER BY internal_date"
        ))?;
        let rows = stmt.query_map(params![account_id, thread_id], message_from_row)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn message(&self, account_id: &str, id: &str) -> Result<Option<Message>> {
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {MESSAGE_COLS} FROM messages WHERE account_id = ?1 AND id = ?2"),
                params![account_id, id],
                message_from_row,
            )
            .optional()?)
    }

    pub fn set_thread_kind(&self, account_id: &str, thread_id: &str, kind: &str, source: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE threads SET kind = ?3, kind_source = ?4, ai_pending = 0 WHERE account_id = ?1 AND id = ?2",
            params![account_id, thread_id, kind, source],
        )?;
        Ok(())
    }

    /// Flags a thread the rules were unsure about, for the AI sorter.
    pub fn mark_ai_pending(&self, account_id: &str, thread_id: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE threads SET ai_pending = 1 WHERE account_id = ?1 AND id = ?2",
            params![account_id, thread_id],
        )?;
        Ok(())
    }

    /// Unsure inbox threads waiting for the AI sorter, newest first.
    pub fn ai_pending_threads(&self, limit: usize) -> Result<Vec<Thread>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {THREAD_COLS} FROM threads WHERE ai_pending = 1 AND in_inbox = 1 ORDER BY last_date DESC LIMIT ?1"
        ))?;
        let rows = stmt.query_map([limit as i64], thread_from_row)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn clear_ai_pending(&self) -> Result<()> {
        self.conn.execute("UPDATE threads SET ai_pending = 0 WHERE ai_pending = 1", [])?;
        Ok(())
    }

    /// Every cached thread with mail from this sender.
    pub fn threads_from_sender(&self, email: &str) -> Result<Vec<(String, String)>> {
        let mut stmt =
            self.conn.prepare("SELECT DISTINCT account_id, thread_id FROM messages WHERE from_email = ?1")?;
        let rows = stmt.query_map([email.to_lowercase()], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Every address mail came in on (see `Message::via`), with how many cached threads use it,
    /// most used first.
    pub fn inbox_addresses(&self) -> Result<Vec<(Addr, i64)>> {
        let mut stmt = self.conn.prepare(
            "SELECT via_email, max(via_name), count(*) FROM threads WHERE via_email IS NOT NULL
             GROUP BY via_email ORDER BY count(*) DESC, via_email",
        )?;
        let rows = stmt.query_map([], |r| Ok((Addr { email: r.get(0)?, name: r.get::<_, Option<String>>(1)?.unwrap_or_default() }, r.get(2)?)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Messages in threads the user still sees (inbox or starred), to read again once when Comet
    /// learns to keep something new from their headers. In id order, after `after` when given,
    /// so a re-read can pick up where it stopped.
    pub fn visible_message_ids(&self, account_id: &str, after: Option<&str>) -> Result<Vec<String>> {
        let mut stmt = self.conn.prepare(
            "SELECT m.id FROM messages m JOIN threads t ON t.account_id = m.account_id AND t.id = m.thread_id
             WHERE m.account_id = ?1 AND (t.in_inbox = 1 OR t.starred = 1) AND m.is_draft = 0
               AND (?2 IS NULL OR m.id > ?2)
             ORDER BY m.id",
        )?;
        let rows = stmt.query_map(params![account_id, after], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    // ---- sorting signals ----------------------------------------------------------------------

    pub fn is_correspondent(&self, email: &str) -> Result<bool> {
        Ok(self
            .conn
            .query_row("SELECT 1 FROM correspondents WHERE email = ?1", [email.to_lowercase()], |_| Ok(()))
            .optional()?
            .is_some())
    }

    pub fn sender_override(&self, email: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT kind FROM sender_overrides WHERE email = ?1", [email.to_lowercase()], |r| r.get(0))
            .optional()?)
    }

    pub fn set_sender_override(&self, email: &str, kind: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sender_overrides (email, kind, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(email) DO UPDATE SET kind = excluded.kind, updated_at = excluded.updated_at",
            params![email.to_lowercase(), kind, now_ms()],
        )?;
        Ok(())
    }

    pub fn images_allowed(&self, email: &str) -> Result<bool> {
        Ok(self
            .conn
            .query_row("SELECT 1 FROM image_allowlist WHERE email = ?1", [email.to_lowercase()], |_| Ok(()))
            .optional()?
            .is_some())
    }

    pub fn allow_images(&self, email: &str) -> Result<()> {
        self.conn.execute("INSERT OR IGNORE INTO image_allowlist (email) VALUES (?1)", [email.to_lowercase()])?;
        Ok(())
    }

    // ---- search -----------------------------------------------------------------------------

    /// Full-text search over the local cache. Each word is matched as a prefix.
    pub fn search(&self, query: &str, limit: usize) -> Result<Vec<SearchHit>> {
        let terms: Vec<String> = query
            .split_whitespace()
            .map(|t| t.chars().filter(|c| c.is_alphanumeric() || *c == '@' || *c == '.').collect::<String>())
            .filter(|t| !t.is_empty())
            .map(|t| format!("\"{t}\"*"))
            .collect();
        if terms.is_empty() {
            return Ok(vec![]);
        }
        let mut stmt = self.conn.prepare(
            "SELECT m.account_id, m.id, m.thread_id, m.subject, m.from_name, m.snippet, m.internal_date
             FROM messages_fts f JOIN messages m ON m.account_id = f.account_id AND m.id = f.message_id
             WHERE messages_fts MATCH ?1 AND m.is_draft = 0
             ORDER BY bm25(messages_fts, 4.0, 2.0, 1.0) + (-(m.internal_date / 86400000.0) * 0.0001)
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![terms.join(" "), limit as i64], |r| {
            Ok(SearchHit {
                account_id: r.get(0)?,
                message_id: r.get(1)?,
                thread_id: r.get(2)?,
                subject: r.get(3)?,
                sender: r.get(4)?,
                snippet: r.get(5)?,
                internal_date: r.get(6)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    // ---- settings ---------------------------------------------------------------------------

    pub fn setting(&self, key: &str) -> Result<Option<String>> {
        Ok(self.conn.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0)).optional()?)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    // ---- outbox (send later) ------------------------------------------------------------------

    pub fn add_outbox(&self, o: &OutboxItem) -> Result<()> {
        self.conn.execute(
            "INSERT INTO outbox (id, account_id, send_at, raw, thread_id, draft_id, summary, state, created_at, draft_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![o.id, o.account_id, o.send_at, o.raw, o.thread_id, o.draft_id, o.summary, o.state, now_ms(), o.draft],
        )?;
        Ok(())
    }

    fn outbox_where(&self, filter: &str, arg: i64) -> Result<Vec<OutboxItem>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT id, account_id, send_at, raw, thread_id, draft_id, summary, state, error, draft_json FROM outbox
             WHERE {filter} ORDER BY send_at"
        ))?;
        let rows = stmt.query_map([arg], |r| {
            Ok(OutboxItem {
                id: r.get(0)?,
                account_id: r.get(1)?,
                send_at: r.get(2)?,
                raw: r.get(3)?,
                thread_id: r.get(4)?,
                draft_id: r.get(5)?,
                summary: r.get(6)?,
                state: r.get(7)?,
                error: r.get(8)?,
                draft: r.get(9)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn due_outbox(&self, now: i64) -> Result<Vec<OutboxItem>> {
        self.outbox_where("state = 'scheduled' AND send_at <= ?1", now)
    }

    pub fn scheduled_outbox(&self) -> Result<Vec<OutboxItem>> {
        self.outbox_where("state = 'scheduled' AND ?1 = ?1", 0)
    }

    pub fn outbox_item(&self, id: &str) -> Result<Option<OutboxItem>> {
        Ok(self.outbox_where_id(id)?.into_iter().next())
    }

    fn outbox_where_id(&self, id: &str) -> Result<Vec<OutboxItem>> {
        let rowid: Option<i64> =
            self.conn.query_row("SELECT rowid FROM outbox WHERE id = ?1", [id], |r| r.get(0)).optional()?;
        match rowid {
            Some(r) => self.outbox_where("rowid = ?1", r),
            None => Ok(vec![]),
        }
    }

    /// Takes a scheduled item for sending. False when it was canceled or taken already.
    pub fn claim_outbox(&self, id: &str) -> Result<bool> {
        Ok(self.conn.execute("UPDATE outbox SET state = 'sending' WHERE id = ?1 AND state = 'scheduled'", [id])? == 1)
    }

    /// Cancels an item that has not started sending. False when it is too late.
    pub fn cancel_outbox(&self, id: &str) -> Result<bool> {
        Ok(self.conn.execute("UPDATE outbox SET state = 'canceled' WHERE id = ?1 AND state = 'scheduled'", [id])? == 1)
    }

    pub fn reschedule_outbox(&self, id: &str, send_at: i64, error: Option<&str>) -> Result<()> {
        self.conn.execute(
            "UPDATE outbox SET state = 'scheduled', send_at = ?2, error = ?3 WHERE id = ?1",
            params![id, send_at, error],
        )?;
        Ok(())
    }

    /// The display name the account sends with, from its own sent mail.
    pub fn own_name(&self, account: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT from_name FROM messages WHERE account_id = ?1 AND is_sent = 1 AND lower(from_email) = lower(?1)
                   AND from_name != '' ORDER BY internal_date DESC LIMIT 1",
                [account],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// Threads with a message from a sender whose address or name contains `pattern`, newest first.
    pub fn threads_by_sender_like(&self, pattern: &str, limit: usize) -> Result<Vec<(String, String)>> {
        let like = format!("%{}%", pattern.trim().to_lowercase().replace(['%', '_'], ""));
        let mut stmt = self.conn.prepare(
            "SELECT account_id, thread_id FROM messages
             WHERE (lower(from_email) LIKE ?1 OR lower(from_name) LIKE ?1) AND is_draft = 0
             GROUP BY account_id, thread_id ORDER BY MAX(internal_date) DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![like, limit as i64], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    // ---- contacts -----------------------------------------------------------------------------

    /// People to suggest as recipients: anyone who wrote to you or whom you wrote to, people you
    /// wrote to first, then the most recent.
    pub fn contacts(&self, query: &str, limit: usize) -> Result<Vec<Addr>> {
        let like = format!("%{}%", query.trim().to_lowercase().replace(['%', '_'], ""));
        let mut stmt = self.conn.prepare(
            "WITH people AS (
               SELECT lower(from_email) AS email, from_name AS name, internal_date AS d, 0 AS sent
                 FROM messages WHERE from_email != '' AND is_sent = 0
               UNION ALL
               SELECT lower(json_extract(j.value, '$.email')), coalesce(json_extract(j.value, '$.name'), ''), m.internal_date, 1
                 FROM messages m, json_each(m.to_json) j WHERE m.is_sent = 1
             )
             SELECT email, name, MAX(d), SUM(sent) AS s FROM people
             WHERE (email LIKE ?1 OR lower(name) LIKE ?1) AND email NOT IN (SELECT id FROM accounts)
             GROUP BY email ORDER BY s > 0 DESC, MAX(d) DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![like, limit as i64], |r| Ok(Addr { email: r.get(0)?, name: r.get(1)? }))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn set_outbox_state(&self, id: &str, state: &str, error: Option<&str>) -> Result<()> {
        self.conn.execute("UPDATE outbox SET state = ?2, error = ?3 WHERE id = ?1", params![id, state, error])?;
        Ok(())
    }

    // ---- snoozes (Remind me) ------------------------------------------------------------------

    pub fn add_snooze(&self, s: &Snooze) -> Result<()> {
        self.conn.execute(
            "INSERT INTO snoozes (account_id, thread_id, until, created_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(account_id, thread_id) DO UPDATE SET until = excluded.until",
            params![s.account_id, s.thread_id, s.until, now_ms()],
        )?;
        Ok(())
    }

    pub fn due_snoozes(&self, now: i64) -> Result<Vec<Snooze>> {
        let mut stmt =
            self.conn.prepare("SELECT account_id, thread_id, until FROM snoozes WHERE until <= ?1 ORDER BY until")?;
        let rows = stmt.query_map([now], |r| Ok(Snooze { account_id: r.get(0)?, thread_id: r.get(1)?, until: r.get(2)? }))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn snoozes(&self) -> Result<Vec<Snooze>> {
        self.due_snoozes(i64::MAX)
    }

    pub fn remove_snooze(&self, account_id: &str, thread_id: &str) -> Result<()> {
        self.conn.execute(
            "DELETE FROM snoozes WHERE account_id = ?1 AND thread_id = ?2",
            params![account_id, thread_id],
        )?;
        Ok(())
    }

    // ---- pending Gmail operations ----------------------------------------------------------

    pub fn add_pending_op(&self, account_id: &str, thread_id: &str, op: &serde_json::Value) -> Result<()> {
        self.conn.execute(
            "INSERT INTO pending_ops (account_id, thread_id, op, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![account_id, thread_id, op.to_string(), now_ms()],
        )?;
        Ok(())
    }

    pub fn pending_ops(&self, account_id: &str) -> Result<Vec<PendingOp>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, account_id, thread_id, op, attempts FROM pending_ops WHERE account_id = ?1 ORDER BY id",
        )?;
        let rows = stmt.query_map([account_id], |r| {
            let op: String = r.get(3)?;
            Ok(PendingOp {
                id: r.get(0)?,
                account_id: r.get(1)?,
                thread_id: r.get(2)?,
                op: serde_json::from_str(&op).unwrap_or_default(),
                attempts: r.get(4)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn finish_pending_op(&self, id: i64) -> Result<()> {
        self.conn.execute("DELETE FROM pending_ops WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn bump_pending_op(&self, id: i64) -> Result<()> {
        self.conn.execute("UPDATE pending_ops SET attempts = attempts + 1 WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Ids of cached messages, to skip refetching during a full sync.
    pub fn message_ids(&self, account_id: &str) -> Result<std::collections::HashSet<String>> {
        let mut stmt = self.conn.prepare("SELECT id FROM messages WHERE account_id = ?1")?;
        let rows = stmt.query_map([account_id], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn message_count(&self) -> Result<i64> {
        Ok(self.conn.query_row("SELECT count(*) FROM messages", [], |r| r.get(0))?)
    }

    pub fn unread_conversations(&self) -> Result<i64> {
        Ok(self.conn.query_row(
            "SELECT count(*) FROM threads WHERE in_inbox = 1 AND unread = 1 AND kind = 'person'",
            [],
            |r| r.get(0),
        )?)
    }

    // ---- AI usage -----------------------------------------------------------------------------

    pub fn log_ai_usage(&self, u: &AiUsage) -> Result<()> {
        self.conn.execute(
            "INSERT INTO ai_usage (at, account_id, feature, model, input_tokens, output_tokens, cost_usd, emails, kept)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![u.at, u.account_id, u.feature, u.model, u.input_tokens, u.output_tokens, u.cost_usd, u.emails, u.kept],
        )?;
        Ok(())
    }

    /// The user moved a conversation the AI had sorted: counts against "Kept where AI put it".
    pub fn record_ai_correction(&self, account_id: &str, thread_id: &str, from_kind: &str, to_kind: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO ai_corrections (at, account_id, thread_id, from_kind, to_kind) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![now_ms(), account_id, thread_id, from_kind, to_kind],
        )?;
        Ok(())
    }

    pub fn ai_corrections_between(&self, since: i64, until: i64) -> Result<i64> {
        Ok(self.conn.query_row(
            "SELECT count(*) FROM ai_corrections WHERE at >= ?1 AND at < ?2",
            params![since, until],
            |r| r.get(0),
        )?)
    }

    /// A summary written when the thread had `message_count` messages.
    pub fn ai_summary(&self, account_id: &str, thread_id: &str) -> Result<Option<(i64, String)>> {
        Ok(self
            .conn
            .query_row(
                "SELECT message_count, text FROM ai_summaries WHERE account_id = ?1 AND thread_id = ?2",
                params![account_id, thread_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    }

    pub fn save_ai_summary(&self, account_id: &str, thread_id: &str, message_count: i64, text: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO ai_summaries (account_id, thread_id, message_count, text, at) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(account_id, thread_id) DO UPDATE SET message_count = excluded.message_count, text = excluded.text, at = excluded.at",
            params![account_id, thread_id, message_count, text, now_ms()],
        )?;
        Ok(())
    }

    pub fn ai_usage_since(&self, since: i64) -> Result<Vec<AiUsage>> {
        let mut stmt = self.conn.prepare(
            "SELECT at, account_id, feature, model, input_tokens, output_tokens, cost_usd, emails, kept
             FROM ai_usage WHERE at >= ?1 ORDER BY at",
        )?;
        let rows = stmt.query_map([since], |r| {
            Ok(AiUsage {
                at: r.get(0)?,
                account_id: r.get(1)?,
                feature: r.get(2)?,
                model: r.get(3)?,
                input_tokens: r.get(4)?,
                output_tokens: r.get(5)?,
                cost_usd: r.get(6)?,
                emails: r.get(7)?,
                kept: r.get(8)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
}

#[cfg(test)]
mod tests;
