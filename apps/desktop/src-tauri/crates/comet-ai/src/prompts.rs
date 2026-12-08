//! The three things Comet asks a model for, and how it reads the answers.
//!
//! Sorting sends only sender, subject, Gmail's category and a short preview. Writing sends the
//! draft and the thread being replied to. Summaries send a long thread's messages.

use crate::Message;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Where a conversation can go. Matches the stacks in the app.
pub const KINDS: &[&str] = &[
    "person",
    "newsletters",
    "notifications",
    "receipts",
    "social",
    "updates",
];

/// Characters of preview sent per email when sorting.
pub const PREVIEW_CHARS: usize = 200;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SortItem {
    pub id: String,
    pub from: String,
    pub subject: String,
    pub preview: String,
    pub category: Option<String>,
}

const SORT_SYSTEM: &str = "You sort email for one person's inbox. For each email decide where it belongs:\n\
- person: written by a human to this person, expecting them to read or reply (colleagues, friends, clients, recruiters writing personally)\n\
- newsletters: editorial content sent to a list (digests, blogs, community posts)\n\
- notifications: automated alerts from tools and services (CI, calendars, security, shipping updates)\n\
- receipts: orders, invoices, payment confirmations, bookings\n\
- social: social networks and their notifications\n\
- updates: marketing, promotions, product announcements\n\
Gmail's own category is a hint and is often wrong for real people. \
Answer with JSON only, no prose: {\"results\":[{\"id\":\"…\",\"kind\":\"…\"}]}";

fn clip(s: &str, n: usize) -> String {
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if s.chars().count() <= n {
        s
    } else {
        s.chars().take(n).collect::<String>() + "…"
    }
}

pub fn sort_messages(items: &[SortItem]) -> Vec<Message> {
    let lines: Vec<String> = items
        .iter()
        .map(|i| {
            serde_json::json!({
                "id": i.id,
                "from": i.from,
                "subject": clip(&i.subject, 160),
                "preview": clip(&i.preview, PREVIEW_CHARS),
                "gmailCategory": i.category,
            })
            .to_string()
        })
        .collect();
    vec![
        Message::system(SORT_SYSTEM),
        Message::user(lines.join("\n")),
    ]
}

/// The first JSON object in a model's answer, tolerating code fences and prose around it.
pub fn json_in(text: &str) -> Option<serde_json::Value> {
    let start = text.find('{')?;
    let end = text.rfind('}')?;
    serde_json::from_str(text.get(start..=end)?).ok()
}

/// Reads a sorting answer: id → kind, keeping only ids that were asked about and known kinds.
pub fn parse_sort(text: &str, asked: &[SortItem]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let Some(v) = json_in(text) else { return out };
    let Some(results) = v["results"].as_array() else {
        return out;
    };
    for r in results {
        let (Some(id), Some(kind)) = (r["id"].as_str(), r["kind"].as_str()) else {
            continue;
        };
        let kind = kind.trim().to_lowercase();
        if asked.iter().any(|i| i.id == id) && KINDS.contains(&kind.as_str()) {
            out.insert(id.to_string(), kind);
        }
    }
    out
}

/// Write with AI: drafts from an instruction, or rewrites the draft the user has.
pub fn write_messages(
    instruction: &str,
    draft: &str,
    thread: Option<&str>,
    from_name: &str,
) -> Vec<Message> {
    let system = format!(
        "You write email for {from_name}. Write in their voice: plain, warm, direct, no filler, no subject line, \
         no placeholders in brackets. Answer with the email body only, ready to send. Keep the language of the \
         conversation or the draft."
    );
    let mut user = String::new();
    if let Some(t) = thread {
        user.push_str("The conversation being replied to, oldest first:\n");
        user.push_str(&clip_block(t, 6000));
        user.push_str("\n\n");
    }
    if draft.trim().is_empty() {
        user.push_str(&format!("Write the email. {instruction}"));
    } else {
        user.push_str(&format!(
            "The current draft:\n{}\n\nRewrite it: {instruction}",
            clip_block(draft, 4000)
        ));
    }
    vec![Message::system(system), Message::user(user)]
}

/// One message of a thread, for summaries and reply context.
#[derive(Debug, Clone, PartialEq)]
pub struct ThreadMessage {
    pub from: String,
    pub date: String,
    pub text: String,
}

/// Renders thread messages oldest first, keeping the newest when it has to cut.
pub fn render_thread(messages: &[ThreadMessage], budget: usize) -> String {
    let per = (budget / messages.len().max(1)).clamp(300, 1500);
    let mut parts: Vec<String> = messages
        .iter()
        .map(|m| {
            format!(
                "From {} on {}:\n{}",
                m.from,
                m.date,
                clip_block(&m.text, per)
            )
        })
        .collect();
    while parts.iter().map(String::len).sum::<usize>() > budget && parts.len() > 1 {
        parts.remove(0);
    }
    parts.join("\n\n")
}

fn clip_block(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        s.trim().to_string()
    } else {
        s.chars().take(n).collect::<String>().trim().to_string() + "…"
    }
}

pub fn summary_messages(subject: &str, messages: &[ThreadMessage]) -> Vec<Message> {
    let system = "You summarise long email threads. Answer with exactly two short sentences, no more than 40 words \
                  in all: where the thread stands now, and what is being asked of the reader if anything. Name \
                  people by first name. No preamble.";
    let user = format!("Subject: {subject}\n\n{}", render_thread(messages, 12_000));
    vec![Message::system(system), Message::user(user)]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: &str) -> SortItem {
        SortItem {
            id: id.into(),
            from: "Mira <mira@example.com>".into(),
            subject: "Offsite".into(),
            preview: "Hi".into(),
            category: Some("promotions".into()),
        }
    }

    #[test]
    fn reads_fenced_json_and_drops_unknown_answers() {
        let text = "```json\n{\"results\":[{\"id\":\"1\",\"kind\":\"Person\"},{\"id\":\"2\",\"kind\":\"spam\"},{\"id\":\"9\",\"kind\":\"receipts\"}]}\n```";
        let got = parse_sort(text, &[item("1"), item("2")]);
        assert_eq!(got.len(), 1);
        assert_eq!(got["1"], "person");
    }

    #[test]
    fn sorting_sends_a_short_preview_only() {
        let mut i = item("1");
        i.preview = "x".repeat(5000);
        let m = sort_messages(&[i]);
        assert!(m[1].content.len() < 600);
    }

    #[test]
    fn long_threads_keep_the_newest_messages() {
        let msgs: Vec<ThreadMessage> = (0..40)
            .map(|n| ThreadMessage {
                from: format!("p{n}"),
                date: "d".into(),
                text: "y".repeat(1500),
            })
            .collect();
        let out = render_thread(&msgs, 12_000);
        assert!(out.contains("From p39"));
        assert!(!out.contains("From p0 "));
        assert!(out.len() <= 13_000);
    }
}
