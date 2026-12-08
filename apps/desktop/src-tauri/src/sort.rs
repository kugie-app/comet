//! Sorting threads into conversations and stacks.
//!
//! Order of authority: the user's sender override, then rules from signals that cost nothing
//! (threads you replied in, people you've written to, Gmail's category, list headers, robot
//! senders, receipt words). When the rules are unsure and AI is on, the AI sorter decides; see
//! `ai::sort_uncertain`.

use comet_store::{Message, Store};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

use crate::state::AppState;

pub const KINDS: &[&str] = &["person", "newsletters", "notifications", "receipts", "social", "updates"];
/// A sender override that archives new mail as it arrives.
pub const MUTED: &str = "muted";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Decision {
    pub kind: &'static str,
    pub certain: bool,
}

const fn sure(kind: &'static str) -> Decision {
    Decision { kind, certain: true }
}
const fn guess(kind: &'static str) -> Decision {
    Decision { kind, certain: false }
}

/// Addresses that never belong to a person.
pub fn is_robot(email: &str) -> bool {
    let local = email.split('@').next().unwrap_or("").to_lowercase();
    const ROBOTS: &[&str] = &[
        "noreply", "no-reply", "no_reply", "donotreply", "do-not-reply", "notifications", "notification", "notify",
        "alerts", "alert", "mailer-daemon", "postmaster", "bounce", "bounces", "automated", "calendar-notification",
        "drive-shares-noreply", "newsletter", "digest", "marketing", "promo", "deals", "receipts", "orders",
    ];
    ROBOTS.iter().any(|r| local == *r || local.starts_with(&format!("{r}+")) || local.contains("noreply") || local.contains("no-reply"))
}

fn has_receipt_words(m: &Message) -> bool {
    let s = m.subject.to_lowercase();
    const WORDS: &[&str] = &[
        "receipt", "invoice", "your order", "order confirm", "order #", "payment received", "payment confirm",
        "you paid", "e-receipt", "purchase", "subscription renew", "billing statement", "struk", "pesanan", "pembayaran",
        "tagihan", "bukti",
    ];
    WORDS.iter().any(|w| s.contains(w))
}

/// Rules for one inbound message. `replied` is true when the user has sent mail in the thread;
/// `known` when the sender is someone the user has written to.
pub fn rules(m: &Message, replied: bool, known: bool) -> Decision {
    if replied || known {
        return sure("person");
    }
    let bulk = m.list_unsubscribe.is_some()
        || matches!(m.precedence.as_deref(), Some("bulk" | "list" | "junk"));
    let robot = is_robot(&m.from.email);
    if has_receipt_words(m) && (bulk || robot || m.category() != Some("personal")) {
        return sure("receipts");
    }
    match m.category() {
        Some("social") => sure("social"),
        Some("promotions") => sure("updates"),
        Some("forums") => sure("newsletters"),
        Some("updates") => {
            if robot {
                sure("notifications")
            } else if bulk {
                sure("newsletters")
            } else {
                guess("notifications")
            }
        }
        _ => {
            if robot && bulk {
                guess("notifications")
            } else if bulk {
                guess("newsletters")
            } else if robot {
                guess("notifications")
            } else {
                sure("person")
            }
        }
    }
}

/// The message a thread is judged by: its newest message not sent by the account.
fn judged_message(msgs: &[Message], account: &str) -> Option<Message> {
    msgs.iter().rev().find(|m| !m.from.email.eq_ignore_ascii_case(account) && !m.has("SENT")).cloned()
}

pub struct Outcome {
    pub kind: String,
    pub source: &'static str,
    pub certain: bool,
    pub sender: String,
}

/// Decides one thread without writing anything.
pub fn decide(store: &Store, account: &str, thread_id: &str) -> comet_store::Result<Option<Outcome>> {
    let msgs = store.thread_messages(account, thread_id)?;
    let replied = msgs.iter().any(|m| m.has("SENT"));
    let Some(m) = judged_message(&msgs, account) else {
        // Only your own mail in the thread: a conversation.
        return Ok(Some(Outcome { kind: "person".into(), source: "rules", certain: true, sender: account.into() }));
    };
    let sender = m.from.email.to_lowercase();
    if let Some(kind) = store.sender_override(&sender)? {
        return Ok(Some(Outcome { kind, source: "override", certain: true, sender }));
    }
    let d = rules(&m, replied, store.is_correspondent(&sender)?);
    Ok(Some(Outcome { kind: d.kind.into(), source: "rules", certain: d.certain, sender }))
}

/// Classifies threads after new mail or label changes. Leaves an AI decision in place when the
/// rules are unsure, and archives mail from muted senders.
pub fn classify(state: &AppState, threads: &BTreeSet<(String, String)>) {
    let store = state.store();
    for (account, thread_id) in threads {
        let Ok(Some(o)) = decide(&store, account, thread_id) else { continue };
        let Ok(Some(existing)) = store.thread(account, thread_id) else { continue };
        if o.kind == MUTED {
            if existing.in_inbox {
                let _ = store.modify_thread_labels(account, thread_id, &[], &["INBOX", "UNREAD"]);
                let _ = store.add_pending_op(account, thread_id, &serde_json::json!({"remove": ["INBOX", "UNREAD"]}));
            }
            let _ = store.set_thread_kind(account, thread_id, "notifications", "override");
            continue;
        }
        if !o.certain && existing.kind_source == "ai" {
            continue;
        }
        if existing.kind != o.kind || existing.kind_source != o.source {
            let _ = store.set_thread_kind(account, thread_id, &o.kind, o.source);
        }
        if !o.certain {
            let _ = store.mark_ai_pending(account, thread_id);
        }
    }
}

/// Moves a sender for good: stores the override and re-sorts every cached thread from them.
pub fn move_sender(state: &AppState, email: &str, kind: &str) -> comet_store::Result<usize> {
    let store = state.store();
    let threads = store.threads_from_sender(email)?;
    drop(store);
    if kind != MUTED {
        crate::ai::record_corrections(state, &threads, kind);
    }
    state.store().set_sender_override(email, kind)?;
    let set: BTreeSet<(String, String)> = threads.into_iter().collect();
    let n = set.len();
    classify(state, &set);
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;
    use comet_store::Addr;

    fn m(from: &str, labels: &[&str]) -> Message {
        Message {
            from: Addr { name: String::new(), email: from.into() },
            labels: labels.iter().map(|s| s.to_string()).collect(),
            subject: "Hello".into(),
            ..Default::default()
        }
    }

    #[test]
    fn people_you_talk_to_are_conversations() {
        let x = m("news@weekly.example", &["CATEGORY_PROMOTIONS"]);
        assert_eq!(rules(&x, true, false), sure("person"));
        assert_eq!(rules(&x, false, true), sure("person"));
        assert_eq!(rules(&m("ayu@lumen.example", &["CATEGORY_PERSONAL"]), false, false), sure("person"));
    }

    #[test]
    fn gmail_categories_map_to_stacks() {
        assert_eq!(rules(&m("a@social.example", &["CATEGORY_SOCIAL"]), false, false), sure("social"));
        assert_eq!(rules(&m("deals@shop.example", &["CATEGORY_PROMOTIONS"]), false, false), sure("updates"));
        assert_eq!(rules(&m("list@forum.example", &["CATEGORY_FORUMS"]), false, false), sure("newsletters"));
        assert_eq!(rules(&m("notifications@github.example", &["CATEGORY_UPDATES"]), false, false), sure("notifications"));
    }

    #[test]
    fn list_headers_without_a_category_are_unsure() {
        let mut x = m("writer@substack.example", &["CATEGORY_PERSONAL"]);
        x.list_unsubscribe = Some("<https://x.example/u>".into());
        assert_eq!(rules(&x, false, false), guess("newsletters"));
        let mut y = m("writer@substack.example", &["CATEGORY_UPDATES"]);
        y.list_unsubscribe = Some("<https://x.example/u>".into());
        assert_eq!(rules(&y, false, false), sure("newsletters"));
    }

    #[test]
    fn receipts_win_over_categories() {
        let mut x = m("receipts@grab.example", &["CATEGORY_UPDATES"]);
        x.subject = "Your Grab E-Receipt".into();
        assert_eq!(rules(&x, false, false), sure("receipts"));
        let mut personal = m("ayu@lumen.example", &["CATEGORY_PERSONAL"]);
        personal.subject = "Invoice question".into();
        assert_eq!(rules(&personal, false, false), sure("person"), "a person writing about an invoice stays a conversation");
    }

    #[test]
    fn robots_are_recognised() {
        assert!(is_robot("noreply@github.example"));
        assert!(is_robot("calendar-notification@google.example"));
        assert!(is_robot("notifications+abc@vercel.example"));
        assert!(!is_robot("ayu@lumen.example"));
    }
}
