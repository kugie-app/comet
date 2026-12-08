//! Comet on the Mac: notifications for new mail from people, the Dock badge, and a window that
//! hides instead of quitting so sync keeps running. ⌘Q quits.

use comet_store::Store;
use serde::{Deserialize, Serialize};

/// A new conversation from a person, worth a notification.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewMail {
    pub account_id: String,
    pub thread_id: String,
    pub from: String,
    pub subject: String,
    pub snippet: String,
}

fn on(store: &Store, key: &str) -> bool {
    store.setting(key).ok().flatten().as_deref() != Some("false")
}

pub fn notifications_on(store: &Store) -> bool {
    on(store, "notify.people")
}

pub fn badge_on(store: &Store) -> bool {
    on(store, "notify.badge")
}

/// Messages that just arrived, unread in the inbox, in conversations sorted as people.
/// Robots, stacks, your own mail and anything already read stay quiet.
pub fn people_mail(store: &Store, account: &str, new_ids: &[String]) -> Vec<NewMail> {
    let mut out: Vec<NewMail> = vec![];
    for id in new_ids {
        let Ok(Some(m)) = store.message(account, id) else { continue };
        if !m.has("INBOX") || !m.has("UNREAD") || m.has("SENT") || m.from.email.eq_ignore_ascii_case(account) {
            continue;
        }
        let Ok(Some(t)) = store.thread(account, &m.thread_id) else { continue };
        if t.kind != "person" || out.iter().any(|n| n.thread_id == t.id) {
            continue;
        }
        out.push(NewMail {
            account_id: account.into(),
            thread_id: t.id.clone(),
            from: if m.from.name.is_empty() { m.from.email.clone() } else { m.from.name.clone() },
            subject: if m.subject.is_empty() { "(no subject)".into() } else { m.subject.clone() },
            snippet: m.snippet.clone(),
        });
    }
    out
}

/// One notification per conversation, or one summary when a lot arrives at once.
pub fn notifications(mail: &[NewMail]) -> Vec<(String, String)> {
    if mail.len() > 3 {
        let names: Vec<&str> = mail.iter().take(3).map(|m| m.from.as_str()).collect();
        return vec![(format!("{} new conversations", mail.len()), format!("From {} and others", names.join(", ")))];
    }
    mail.iter()
        .map(|m| {
            let body = if m.snippet.is_empty() { m.subject.clone() } else { format!("{}\n{}", m.subject, m.snippet) };
            (m.from.clone(), body)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use comet_store::{Account, Addr};

    const ME: &str = "you@kugie.app";

    fn msg(id: &str, thread: &str, from: &str, labels: &[&str]) -> comet_store::Message {
        let mut m = crate::sync::sample_message(ME, id, thread, labels);
        m.from = Addr { name: String::new(), email: from.into() };
        m.subject = "Lunch".into();
        m
    }

    #[test]
    fn only_unread_inbox_mail_from_people_notifies() {
        let s = Store::open_in_memory().unwrap();
        s.upsert_account(&Account::new(ME, 0)).unwrap();
        s.upsert_message(&msg("a", "t1", "mira@studio.example", &["INBOX", "UNREAD"])).unwrap();
        s.upsert_message(&msg("b", "t1", "mira@studio.example", &["INBOX", "UNREAD"])).unwrap();
        s.upsert_message(&msg("c", "t2", "deals@shop.example", &["INBOX", "UNREAD"])).unwrap();
        s.upsert_message(&msg("d", "t3", "ayu@lumen.example", &["INBOX"])).unwrap();
        s.upsert_message(&msg("e", "t4", ME, &["SENT", "INBOX", "UNREAD"])).unwrap();
        for t in ["t1", "t3", "t4"] {
            s.set_thread_kind(ME, t, "person", "rules").unwrap();
        }
        s.set_thread_kind(ME, "t2", "updates", "rules").unwrap();
        let ids: Vec<String> = ["a", "b", "c", "d", "e"].iter().map(|s| s.to_string()).collect();
        let got = people_mail(&s, ME, &ids);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].thread_id, "t1");
        assert_eq!(got[0].from, "mira@studio.example");
    }

    #[test]
    fn a_burst_becomes_one_notification() {
        let one = |n: &str| NewMail { account_id: ME.into(), thread_id: n.into(), from: n.into(), subject: "s".into(), snippet: String::new() };
        assert_eq!(notifications(&[one("Mira")]), vec![("Mira".to_string(), "s".to_string())]);
        let many: Vec<NewMail> = ["A", "B", "C", "D", "E"].iter().map(|n| one(n)).collect();
        let n = notifications(&many);
        assert_eq!(n.len(), 1);
        assert_eq!(n[0].0, "5 new conversations");
        assert_eq!(n[0].1, "From A, B, C and others");
    }

    #[test]
    fn both_are_on_until_turned_off() {
        let s = Store::open_in_memory().unwrap();
        assert!(notifications_on(&s) && badge_on(&s));
        s.set_setting("notify.people", "false").unwrap();
        assert!(!notifications_on(&s));
    }
}
