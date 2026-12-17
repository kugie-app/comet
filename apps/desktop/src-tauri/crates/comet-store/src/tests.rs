use super::*;

fn msg(id: &str, thread: &str, from: &str, labels: &[&str], date: i64) -> Message {
    Message {
        account_id: "you@kugie.app".into(),
        id: id.into(),
        thread_id: thread.into(),
        internal_date: date,
        from: Addr { name: from.split('@').next().unwrap().into(), email: from.into() },
        to: vec![Addr { name: "You".into(), email: "you@kugie.app".into() }],
        subject: format!("Subject {thread}"),
        snippet: format!("snippet {id}"),
        body_text: Some(format!("Body of {id} about the January contract")),
        labels: labels.iter().map(|s| s.to_string()).collect(),
        ..Default::default()
    }
}

fn store() -> Store {
    let s = Store::open_in_memory().unwrap();
    s.upsert_account(&Account::new("you@kugie.app", 0)).unwrap();
    s
}

#[test]
fn new_accounts_are_named_from_their_domain() {
    let w = Account::new("You@Kugie.app", 0);
    assert_eq!((w.id.as_str(), w.name.as_str(), w.domain.as_str()), ("you@kugie.app", "Work", "kugie.app"));
    assert_eq!(Account::new("you@gmail.com", 1).name, "Personal");
}

#[test]
fn threads_aggregate_their_messages() {
    let s = store();
    s.upsert_message(&msg("m1", "t1", "ayu@lumen.id", &["INBOX"], 1000)).unwrap();
    s.upsert_message(&msg("m2", "t1", "you@kugie.app", &["SENT"], 2000)).unwrap();
    s.upsert_message(&msg("m3", "t1", "ayu@lumen.id", &["INBOX", "UNREAD"], 3000)).unwrap();
    let t = s.thread("you@kugie.app", "t1").unwrap().unwrap();
    assert_eq!(t.message_count, 3);
    assert_eq!(t.last_date, 3000);
    assert!(t.unread && t.in_inbox);
    assert_eq!(t.participants, vec!["ayu", "You"]);
    assert_eq!(t.snippet, "snippet m3");
    assert_eq!(s.threads(View::Inbox, None).unwrap().len(), 1);
}

#[test]
fn archiving_removes_a_thread_from_the_inbox() {
    let s = store();
    s.upsert_message(&msg("m1", "t1", "ayu@lumen.id", &["INBOX", "UNREAD"], 1000)).unwrap();
    s.upsert_message(&msg("m2", "t2", "bima@lumen.id", &["INBOX"], 2000)).unwrap();
    let touched = s.modify_thread_labels("you@kugie.app", "t1", &[], &["INBOX", "UNREAD"]).unwrap();
    assert_eq!(touched, vec!["m1"]);
    let inbox = s.threads(View::Inbox, None).unwrap();
    assert_eq!(inbox.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), vec!["t2"]);
    s.modify_thread_labels("you@kugie.app", "t2", &["STARRED"], &[]).unwrap();
    assert_eq!(s.threads(View::Starred, None).unwrap().len(), 1);
}

#[test]
fn sent_mail_records_correspondents() {
    let s = store();
    let mut sent = msg("m1", "t1", "you@kugie.app", &["SENT"], 1000);
    sent.to = vec![Addr { name: "Ayu".into(), email: "Ayu@Lumen.id".into() }];
    s.upsert_message(&sent).unwrap();
    assert!(s.is_correspondent("ayu@lumen.id").unwrap());
    assert!(!s.is_correspondent("news@weekly.example").unwrap());
}

#[test]
fn deleting_an_account_clears_its_cache() {
    let s = store();
    s.upsert_message(&msg("m1", "t1", "ayu@lumen.id", &["INBOX"], 1000)).unwrap();
    s.delete_account("you@kugie.app").unwrap();
    assert!(s.threads(View::Inbox, None).unwrap().is_empty());
    assert!(s.search("january", 10).unwrap().is_empty());
    assert!(s.accounts().unwrap().is_empty());
}

#[test]
fn search_matches_prefixes_across_fields() {
    let s = store();
    s.upsert_message(&msg("m1", "t1", "ayu@lumen.id", &["INBOX"], 1000)).unwrap();
    let mut other = msg("m2", "t2", "bima@lumen.id", &["INBOX"], 2000);
    other.body_text = None;
    other.body_html = Some("<style>p{}</style><p>Invoice&nbsp;<b>December</b></p>".into());
    s.upsert_message(&other).unwrap();
    assert_eq!(s.search("janu", 10).unwrap()[0].message_id, "m1");
    assert_eq!(s.search("decem", 10).unwrap()[0].message_id, "m2");
    assert_eq!(s.search("ayu", 10).unwrap()[0].message_id, "m1");
    assert!(s.search("\"); DROP", 10).unwrap().is_empty());
}

#[test]
fn html_to_text_strips_tags_and_styles() {
    assert_eq!(html_to_text("<style>a{}</style><p>Hi&nbsp;<b>there</b></p>"), "Hi there");
}

#[test]
fn labels_update_from_history() {
    let s = store();
    s.upsert_message(&msg("m1", "t1", "ayu@lumen.id", &["INBOX", "UNREAD"], 1000)).unwrap();
    assert!(s.set_labels("you@kugie.app", "m1", &["INBOX".into()]).unwrap());
    assert!(!s.thread("you@kugie.app", "t1").unwrap().unwrap().unread);
    assert!(!s.set_labels("you@kugie.app", "missing", &[]).unwrap());
    s.delete_message("you@kugie.app", "m1").unwrap();
    assert!(s.thread("you@kugie.app", "t1").unwrap().is_none());
}

#[test]
fn queues_return_due_items() {
    let s = store();
    s.add_outbox(&OutboxItem {
        id: "o1".into(),
        account_id: "you@kugie.app".into(),
        send_at: 5000,
        raw: b"raw".to_vec(),
        thread_id: None,
        draft_id: None,
        summary: "To Ayu: Contract".into(),
        state: "scheduled".into(),
        error: None,
        draft: Some("{}".into()),
    })
    .unwrap();
    assert!(s.due_outbox(4000).unwrap().is_empty());
    assert_eq!(s.due_outbox(6000).unwrap().len(), 1);
    assert_eq!(s.outbox_item("o1").unwrap().unwrap().draft.as_deref(), Some("{}"));
    assert!(s.claim_outbox("o1").unwrap());
    assert!(!s.claim_outbox("o1").unwrap(), "only one sender takes an item");
    assert!(!s.cancel_outbox("o1").unwrap(), "too late to cancel once sending");
    s.reschedule_outbox("o1", 7000, Some("offline")).unwrap();
    assert!(s.cancel_outbox("o1").unwrap());
    assert!(s.due_outbox(9000).unwrap().is_empty());

    s.add_snooze(&Snooze { account_id: "you@kugie.app".into(), thread_id: "t1".into(), until: 5000 }).unwrap();
    assert_eq!(s.due_snoozes(6000).unwrap().len(), 1);
    s.remove_snooze("you@kugie.app", "t1").unwrap();
    assert!(s.snoozes().unwrap().is_empty());
}

#[test]
fn overrides_settings_and_usage_round_trip() {
    let s = store();
    s.set_sender_override("News@Weekly.example", "newsletters").unwrap();
    assert_eq!(s.sender_override("news@weekly.example").unwrap().as_deref(), Some("newsletters"));
    s.set_setting("ai.enabled", "true").unwrap();
    assert_eq!(s.setting("ai.enabled").unwrap().as_deref(), Some("true"));
    s.allow_images("ayu@lumen.id").unwrap();
    assert!(s.images_allowed("AYU@lumen.id").unwrap());
    s.log_ai_usage(&AiUsage {
        at: 10,
        account_id: Some("you@kugie.app".into()),
        feature: "sorting".into(),
        model: "typesafe/jev-1.13".into(),
        input_tokens: 1200,
        output_tokens: 40,
        cost_usd: 0.0019,
        emails: 12,
        kept: 12,
    })
    .unwrap();
    assert_eq!(s.ai_usage_since(0).unwrap().len(), 1);
}

#[test]
fn pending_ops_queue_in_order() {
    let s = store();
    s.add_pending_op("you@kugie.app", "t1", &serde_json::json!({"remove": ["INBOX"]})).unwrap();
    s.add_pending_op("you@kugie.app", "t2", &serde_json::json!({"trash": true})).unwrap();
    let ops = s.pending_ops("you@kugie.app").unwrap();
    assert_eq!(ops.iter().map(|o| o.thread_id.as_str()).collect::<Vec<_>>(), vec!["t1", "t2"]);
    s.bump_pending_op(ops[0].id).unwrap();
    s.finish_pending_op(ops[1].id).unwrap();
    let ops = s.pending_ops("you@kugie.app").unwrap();
    assert_eq!((ops.len(), ops[0].attempts), (1, 1));
}

#[test]
fn contacts_put_people_you_wrote_to_first() {
    let s = store();
    let mut a = msg("m1", "t1", "Daniel@okafor.example", &["INBOX"], 1000);
    a.from.name = "Daniel Okafor".into();
    s.upsert_message(&a).unwrap();
    let mut b = msg("m2", "t2", "you@kugie.app", &["SENT"], 500);
    b.to = vec![Addr { name: "Dana Lim".into(), email: "dana@lim.example".into() }];
    s.upsert_message(&b).unwrap();
    let found = s.contacts("da", 5).unwrap();
    assert_eq!(found.iter().map(|a| a.email.as_str()).collect::<Vec<_>>(), ["dana@lim.example", "daniel@okafor.example"]);
    assert_eq!(found[1].name, "Daniel Okafor");
}

#[test]
fn accounts_reorder_recolour_and_report_their_cache() {
    let s = store();
    s.upsert_account(&Account::new("you@gmail.com", 1)).unwrap();
    s.upsert_account(&Account::new("you@studio.example", 2)).unwrap();
    s.make_default_account("you@studio.example").unwrap();
    let order: Vec<_> = s.accounts().unwrap().into_iter().map(|a| a.id).collect();
    assert_eq!(order, ["you@studio.example", "you@kugie.app", "you@gmail.com"]);
    s.set_account_color("you@gmail.com", 3).unwrap();
    assert_eq!(s.account("you@gmail.com").unwrap().unwrap().color, 3);

    s.upsert_message(&msg("m1", "t1", "ayu@lumen.id", &["INBOX"], 1000)).unwrap();
    let stats = s.account_stats("you@kugie.app").unwrap();
    assert_eq!(stats.messages, 1);
    assert!(stats.bytes > 512);
    assert_eq!(s.account_stats("you@gmail.com").unwrap().messages, 0);

    s.set_history_id("you@kugie.app", "42").unwrap();
    s.reset_history("you@kugie.app").unwrap();
    assert!(s.account("you@kugie.app").unwrap().unwrap().history_id.is_none());

    s.add_outbox(&OutboxItem {
        id: "o1".into(),
        account_id: "you@kugie.app".into(),
        send_at: 5000,
        raw: vec![],
        thread_id: None,
        draft_id: None,
        summary: "To Mira: Offsite".into(),
        state: "scheduled".into(),
        error: None,
        draft: None,
    })
    .unwrap();
    assert_eq!(s.scheduled_outbox_for("you@kugie.app").unwrap().len(), 1);
    s.delete_account("you@kugie.app").unwrap();
    assert!(s.outbox_item("o1").unwrap().is_none(), "scheduled sends go with the account");
}

#[test]
fn ai_corrections_and_summaries_are_kept_per_thread() {
    let s = store();
    s.upsert_message(&msg("m1", "t1", "ayu@lumen.id", &["INBOX"], 1000)).unwrap();
    s.record_ai_correction("you@kugie.app", "t1", "updates", "person").unwrap();
    assert_eq!(s.ai_corrections_between(0, i64::MAX).unwrap(), 1);
    assert_eq!(s.ai_corrections_between(0, 1).unwrap(), 0);

    assert!(s.ai_summary("you@kugie.app", "t1").unwrap().is_none());
    s.save_ai_summary("you@kugie.app", "t1", 6, "First.").unwrap();
    s.save_ai_summary("you@kugie.app", "t1", 7, "Second.").unwrap();
    assert_eq!(s.ai_summary("you@kugie.app", "t1").unwrap(), Some((7, "Second.".into())));
    s.delete_account("you@kugie.app").unwrap();
    assert!(s.ai_summary("you@kugie.app", "t1").unwrap().is_none());
    assert_eq!(s.ai_corrections_between(0, i64::MAX).unwrap(), 0);
}

#[test]
fn threads_carry_the_address_mail_came_in_on() {
    let s = store();
    let company = Addr { name: "Company".into(), email: "Company@kugie.app".into() };
    let mut m1 = msg("m1", "t1", "hello@openrouter.example", &["INBOX"], 1000);
    m1.via = Some(company.clone());
    s.upsert_message(&m1).unwrap();
    s.upsert_message(&msg("m2", "t2", "ayu@lumen.id", &["INBOX"], 2000)).unwrap();
    let mut m3 = msg("m3", "t3", "billing@vercel.example", &[], 3000);
    m3.via = Some(company);
    s.upsert_message(&m3).unwrap();

    let t1 = s.thread("you@kugie.app", "t1").unwrap().unwrap();
    assert_eq!(t1.via, Some(Addr { name: "Company".into(), email: "company@kugie.app".into() }));
    assert_eq!(t1.last_from_email, "hello@openrouter.example", "the real sender, not the group");
    assert_eq!(s.thread("you@kugie.app", "t2").unwrap().unwrap().via, None);
    assert_eq!(s.message("you@kugie.app", "m1").unwrap().unwrap().via.unwrap().email, "company@kugie.app");
    assert_eq!(s.inbox_addresses().unwrap(), vec![(Addr { name: "Company".into(), email: "company@kugie.app".into() }, 2)]);
    // Only mail still in view is read again after an update.
    assert_eq!(s.visible_message_ids("you@kugie.app", None).unwrap(), vec!["m1", "m2"]);
    assert_eq!(s.visible_message_ids("you@kugie.app", Some("m1")).unwrap(), vec!["m2"]);
}

#[test]
fn search_index_keeps_one_row_per_message() {
    let s = store();
    let mut m = msg("m1", "t1", "ayu@lumen.id", &["INBOX"], 1000);
    s.upsert_message(&m).unwrap();
    m.subject = "February invoice".into();
    s.upsert_message(&m).unwrap();
    s.upsert_message(&msg("m2", "t2", "ayu@lumen.id", &["INBOX"], 2000)).unwrap();
    let rows = |s: &Store| -> i64 { s.conn().query_row("SELECT count(*) FROM messages_fts", [], |r| r.get(0)).unwrap() };
    assert_eq!(rows(&s), 2, "re-storing a message replaces its search row");
    assert!(s.search("february", 10).unwrap().iter().any(|h| h.message_id == "m1"));
    s.delete_message("you@kugie.app", "m1").unwrap();
    assert_eq!(rows(&s), 1);
    assert!(!s.search("february", 10).unwrap().iter().any(|h| h.message_id == "m1"));
    s.delete_account("you@kugie.app").unwrap();
    assert_eq!(rows(&s), 0);
    let map: i64 = s.conn().query_row("SELECT count(*) FROM messages_fts_map", [], |r| r.get(0)).unwrap();
    assert_eq!(map, 0);
}

#[test]
fn upgrading_maps_the_existing_search_index() {
    let mut conn = Connection::open_in_memory().unwrap();
    migrations().to_version(&mut conn, 7).unwrap();
    for id in ["m1", "m1", "m2"] {
        conn.execute(
            "INSERT INTO messages_fts (subject, sender, body, account_id, message_id) VALUES ('s', 'x', 'b', 'you@kugie.app', ?1)",
            [id],
        )
        .unwrap();
    }
    migrations().to_latest(&mut conn).unwrap();
    let rows: i64 = conn.query_row("SELECT count(*) FROM messages_fts", [], |r| r.get(0)).unwrap();
    assert_eq!(rows, 2, "the older duplicate is dropped");
    let m1: i64 = conn
        .query_row("SELECT fts_rowid FROM messages_fts_map WHERE message_id = 'm1'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(m1, 2, "the newest row is kept");
}
