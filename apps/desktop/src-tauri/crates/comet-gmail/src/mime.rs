//! Raw RFC 5322 messages (as Gmail returns them with format=raw) into Comet's message model,
//! and outgoing mail into MIME.

use comet_store::{Addr, AttachmentMeta, Message};
use mail_parser::{Address, MessageParser, MimeHeaders};

use crate::api::RawMessage;

fn addrs(a: Option<&Address>) -> Vec<Addr> {
    let Some(a) = a else { return vec![] };
    a.iter()
        .filter_map(|x| {
            let email = x.address()?.to_string();
            Some(Addr { name: x.name().map(|n| n.trim_matches('"').to_string()).unwrap_or_default(), email })
        })
        .collect()
}

/// Parses one raw message. `aliases` are the account's other addresses (Gmail's send-as list):
/// mail that reached the account through one of them is marked with it, like Group mail.
pub fn parse(account_id: &str, aliases: &[String], raw: &RawMessage) -> crate::Result<Message> {
    let bytes = raw.bytes()?;
    let parsed = MessageParser::default()
        .parse(&bytes)
        .ok_or_else(|| crate::Error::Other(format!("could not parse message {}", raw.id)))?;
    let header_text = |name: &str| parsed.header_raw(name).map(|v| v.split_whitespace().collect::<Vec<_>>().join(" "));
    let to = addrs(parsed.to());
    let cc = addrs(parsed.cc());
    let mut from = addrs(parsed.from()).into_iter().next().unwrap_or_default();
    let mut reply_to = addrs(parsed.reply_to()).into_iter().next().map(|a| a.email);
    let group = google_group(&header_text, &from);
    let via = match group {
        Some(g) => {
            if let Some(real) = g.sender {
                // Replies still go where Gmail would send them: to the group, unless it set Reply-To.
                if reply_to.is_none() {
                    reply_to = Some(g.address.email.clone());
                }
                from = real;
            }
            Some(g.address)
        }
        None => alias_used(account_id, aliases, &to, &cc, &header_text),
    };
    let attachments = parsed
        .attachments()
        .enumerate()
        .map(|(index, part)| AttachmentMeta {
            index,
            filename: part.attachment_name().unwrap_or("attachment").to_string(),
            mime: part
                .content_type()
                .map(|c| format!("{}/{}", c.ctype(), c.subtype().unwrap_or("octet-stream")))
                .unwrap_or_else(|| "application/octet-stream".into()),
            size: part.len(),
            content_id: part.content_id().map(|c| c.trim_matches(['<', '>']).to_string()),
            inline: part.content_disposition().map(|d| d.ctype() == "inline").unwrap_or(false)
                || part.content_id().is_some(),
        })
        .collect();
    Ok(Message {
        account_id: account_id.to_lowercase(),
        id: raw.id.clone(),
        thread_id: raw.thread_id.clone(),
        internal_date: raw.internal_date.parse().unwrap_or(0),
        from,
        to,
        cc,
        reply_to,
        subject: parsed.subject().unwrap_or("").to_string(),
        snippet: html_unescape(&raw.snippet),
        body_text: parsed.body_text(0).map(|t| t.to_string()).filter(|_| parsed.text_body.first().is_some_and(|&i| !is_html_part(&parsed, i))),
        body_html: if parsed.html_body.iter().any(|&i| is_html_part(&parsed, i)) {
            parsed.body_html(0).map(|t| t.to_string())
        } else {
            None
        },
        labels: raw.label_ids.clone(),
        list_unsubscribe: header_text("List-Unsubscribe"),
        list_unsubscribe_post: header_text("List-Unsubscribe-Post").is_some(),
        precedence: header_text("Precedence").map(|p| p.to_lowercase()),
        message_id_header: parsed.message_id().map(|m| format!("<{m}>")),
        references_header: header_text("References"),
        attachments,
        via,
    })
}

struct Group {
    address: Addr,
    /// The real sender, when the group rewrote From to its own address ("'X' via Group").
    sender: Option<Addr>,
}

/// "Name <a@b>" or "a@b".
fn one_addr(s: &str) -> Option<Addr> {
    let s = s.trim();
    let (name, email) = match (s.rfind('<'), s.rfind('>')) {
        (Some(l), Some(r)) if l < r => (s[..l].trim().trim_matches(['"', '\'']).trim(), s[l + 1..r].trim()),
        _ => ("", s),
    };
    email.contains('@').then(|| Addr { name: name.to_string(), email: email.to_lowercase() })
}

/// "'OpenRouter' via Company" into ("OpenRouter", "Company").
fn split_via(name: &str) -> Option<(String, String)> {
    let (who, group) = name.rsplit_once(" via ")?;
    Some((who.trim().trim_matches(['"', '\'']).trim().to_string(), group.trim().to_string()))
}

/// A Google Group (or another list that names itself the same way) the mail came through.
/// Newsletters carry List-Id too, so only Google's own headers count.
fn google_group(header: &dyn Fn(&str) -> Option<String>, from: &Addr) -> Option<Group> {
    let mailing_list = header("Mailing-list");
    if header("X-Google-Group-Id").is_none() && mailing_list.is_none() {
        return None;
    }
    // "list company@kugie.app; contact company+owners@kugie.app"
    let email = mailing_list
        .as_deref()
        .and_then(|m| m.split(';').find_map(|p| p.trim().strip_prefix("list ").map(|e| e.trim().to_lowercase())))
        .or_else(|| {
            header("List-Post")?
                .split(',')
                .find_map(|p| p.trim().trim_matches(['<', '>']).strip_prefix("mailto:").map(|e| e.to_lowercase()))
        })
        .filter(|e| e.contains('@'))?;
    let via_name = split_via(&from.name);
    // "Company <company.kugie.app>"
    let list_name = header("List-Id")
        .and_then(|l| l.split('<').next().map(|n| n.trim().trim_matches('"').to_string()))
        .filter(|n| !n.is_empty());
    let name = via_name.as_ref().map(|(_, g)| g.clone()).or(list_name).unwrap_or_default();
    let rewritten = from.email.eq_ignore_ascii_case(&email);
    let sender = if rewritten {
        header("X-Original-From")
            .and_then(|f| one_addr(&f))
            .or_else(|| header("X-Original-Sender").and_then(|s| one_addr(&s)))
            .map(|mut a| {
                if a.name.is_empty() {
                    a.name = via_name.as_ref().map(|(w, _)| w.clone()).unwrap_or_default();
                }
                a
            })
    } else {
        None
    };
    Some(Group { address: Addr { name, email }, sender })
}

/// An alias or plus-address of the account the mail was sent to, when the account's own
/// address isn't among the recipients.
fn alias_used(
    account: &str,
    aliases: &[String],
    to: &[Addr],
    cc: &[Addr],
    header: &dyn Fn(&str) -> Option<String>,
) -> Option<Addr> {
    let account = account.to_lowercase();
    let recipients: Vec<&Addr> = to.iter().chain(cc).collect();
    if recipients.iter().any(|r| r.email.eq_ignore_ascii_case(&account)) {
        return None;
    }
    let (local, domain) = account.split_once('@')?;
    let is_ours = |e: &str| {
        let e = e.to_lowercase();
        let plus = e.split_once('@').is_some_and(|(l, d)| d == domain && l.split_once('+').is_some_and(|(base, _)| base == local));
        plus || aliases.iter().any(|a| a.eq_ignore_ascii_case(&e) && !a.eq_ignore_ascii_case(&account))
    };
    recipients
        .iter()
        .find(|r| is_ours(&r.email))
        .map(|r| Addr { name: r.name.clone(), email: r.email.to_lowercase() })
        .or_else(|| {
            // Bcc'd to an alias: only the delivery headers name it.
            ["X-Original-To", "Delivered-To"]
                .iter()
                .filter_map(|h| header(h))
                .find(|e| is_ours(e))
                .map(|e| Addr { name: String::new(), email: e.to_lowercase() })
        })
}

fn is_html_part(m: &mail_parser::Message, i: u32) -> bool {
    m.parts
        .get(i as usize)
        .and_then(|p| p.content_type())
        .is_some_and(|c| c.subtype().is_some_and(|s| s.eq_ignore_ascii_case("html")))
}

fn html_unescape(s: &str) -> String {
    s.replace("&#39;", "'").replace("&quot;", "\"").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
}

/// The bytes and metadata of one attachment, found again in the raw message.
pub fn attachment(raw: &RawMessage, index: usize) -> crate::Result<(String, String, Vec<u8>)> {
    let bytes = raw.bytes()?;
    let parsed = MessageParser::default()
        .parse(&bytes)
        .ok_or_else(|| crate::Error::Other("could not parse message".into()))?;
    let part = parsed.attachments().nth(index).ok_or_else(|| crate::Error::Other("no such attachment".into()))?;
    let mime = part
        .content_type()
        .map(|c| format!("{}/{}", c.ctype(), c.subtype().unwrap_or("octet-stream")))
        .unwrap_or_else(|| "application/octet-stream".into());
    Ok((part.attachment_name().unwrap_or("attachment").to_string(), mime, part.contents().to_vec()))
}

/// Inline images by Content-ID, so the reader can swap `cid:` URLs for data URLs.
pub fn inline_images(raw: &RawMessage) -> crate::Result<Vec<(String, String, Vec<u8>)>> {
    let bytes = raw.bytes()?;
    let parsed = MessageParser::default()
        .parse(&bytes)
        .ok_or_else(|| crate::Error::Other("could not parse message".into()))?;
    Ok(parsed
        .attachments()
        .filter_map(|p| {
            let cid = p.content_id()?.trim_matches(['<', '>']).to_string();
            let ct = p.content_type()?;
            if ct.ctype() != "image" {
                return None;
            }
            Some((cid, format!("image/{}", ct.subtype().unwrap_or("png")), p.contents().to_vec()))
        })
        .collect())
}

#[derive(Debug, Clone, Default)]
pub struct Outgoing {
    pub from: Addr,
    pub to: Vec<Addr>,
    pub cc: Vec<Addr>,
    pub bcc: Vec<Addr>,
    pub subject: String,
    pub html: String,
    pub text: String,
    pub in_reply_to: Option<String>,
    pub references: Option<String>,
    pub attachments: Vec<OutgoingAttachment>,
}

#[derive(Debug, Clone, Default)]
pub struct OutgoingAttachment {
    pub filename: String,
    pub mime: String,
    pub data: Vec<u8>,
}

/// Builds a multipart message: text and HTML alternatives, plus attachments.
pub fn build(o: &Outgoing) -> crate::Result<Vec<u8>> {
    use mail_builder::MessageBuilder;
    use mail_builder::headers::address::Address as BAddr;
    fn to_list(v: &[Addr]) -> BAddr<'_> {
        BAddr::new_list(
            v.iter()
                .map(|a| BAddr::new_address(Some(a.name.as_str()).filter(|n| !n.is_empty()), a.email.as_str()))
                .collect(),
        )
    }
    let mut b = MessageBuilder::new()
        .from((o.from.name.as_str(), o.from.email.as_str()))
        .to(to_list(&o.to))
        .subject(o.subject.as_str())
        .text_body(o.text.as_str())
        .html_body(o.html.as_str());
    if !o.cc.is_empty() {
        b = b.cc(to_list(&o.cc));
    }
    if !o.bcc.is_empty() {
        b = b.bcc(to_list(&o.bcc));
    }
    if let Some(r) = &o.in_reply_to {
        b = b.in_reply_to(r.trim_matches(['<', '>']));
    }
    if let Some(r) = &o.references {
        let refs: Vec<&str> = r.split_whitespace().map(|s| s.trim_matches(['<', '>'])).collect();
        b = b.references(refs);
    }
    for a in &o.attachments {
        b = b.attachment(a.mime.as_str(), a.filename.as_str(), a.data.as_slice());
    }
    b.write_to_vec().map_err(crate::Error::Io)
}
