use std::sync::{Arc, Mutex};

use comet_gmail::api::encode_raw;
use comet_gmail::mime::{self, Outgoing};
use comet_store::{Account, Addr, View};
use serde_json::{Value, json};
use wiremock::matchers::{method, path, path_regex, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

use crate::mail::Action;
use crate::sync::{Emit, Syncer};
use crate::tests::fake_google;

const ME: &str = "you@kugie.app";

fn raw_json(id: &str, thread: &str, from: &str, subject: &str, labels: &[&str]) -> Value {
    let bytes = mime::build(&Outgoing {
        from: Addr { name: from.split('@').next().unwrap().into(), email: from.into() },
        to: vec![Addr { name: String::new(), email: ME.into() }],
        subject: subject.into(),
        text: format!("{subject} body"),
        html: format!("<p>{subject} body</p>"),
        ..Default::default()
    })
    .unwrap();
    json!({ "id": id, "threadId": thread, "labelIds": labels, "snippet": subject, "internalDate": "1765180800000", "raw": encode_raw(&bytes) })
}

async fn setup() -> (MockServer, Arc<Syncer>, Arc<Mutex<Vec<String>>>) {
    let (server, state, _secrets) = fake_google().await;
    state.auth.store_refresh_token(ME, "rt").unwrap();
    state.store().upsert_account(&Account::new(ME, 0)).unwrap();
    Mock::given(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"access_token": "at", "expires_in": 3599})))
        .mount(&server)
        .await;
    let events = Arc::new(Mutex::new(vec![]));
    let log = events.clone();
    let emit: Emit = Arc::new(move |e, _| log.lock().unwrap().push(e.to_string()));
    (server, Arc::new(Syncer::new(Arc::new(state), emit)), events)
}

async fn mount_profile(server: &MockServer, history: &str) {
    Mock::given(path("/gmail/profile"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"emailAddress": ME, "historyId": history})))
        .mount(server)
        .await;
}

async fn mount_message(server: &MockServer, v: Value) {
    Mock::given(method("GET"))
        .and(path(format!("/gmail/messages/{}", v["id"].as_str().unwrap())))
        .and(query_param("format", "raw"))
        .respond_with(ResponseTemplate::new(200).set_body_json(v))
        .mount(server)
        .await;
}

async fn mount_full_sync(server: &MockServer) {
    mount_profile(server, "100").await;
    Mock::given(path("/gmail/messages"))
        .and(query_param("q", "in:inbox"))
        .respond_with(ResponseTemplate::new(200).set_body_json(
            json!({"messages": [{"id": "m1", "threadId": "t1"}, {"id": "m2", "threadId": "t2"}]}),
        ))
        .mount(server)
        .await;
    Mock::given(path("/gmail/messages"))
        .and(query_param("q", "is:starred"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"messages": [{"id": "m2", "threadId": "t2"}]})))
        .mount(server)
        .await;
    Mock::given(path("/gmail/messages"))
        .and(query_param("q", "newer_than:90d -in:inbox"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"resultSizeEstimate": 0})))
        .mount(server)
        .await;
    mount_message(server, raw_json("m1", "t1", "ayu@lumen.example", "Contract draft", &["INBOX", "UNREAD"])).await;
    mount_message(server, raw_json("m2", "t2", "bima@lumen.example", "Offsite", &["INBOX", "STARRED"])).await;
}

#[tokio::test]
async fn first_sync_fetches_everything_in_scope_once() {
    let (server, sync, events) = setup().await;
    mount_full_sync(&server).await;
    sync.incremental_sync(ME).await.unwrap(); // no cursor yet: does a full sync
    let store = sync.state.store();
    assert_eq!(store.threads(View::Inbox, None).unwrap().len(), 2);
    assert_eq!(store.threads(View::Starred, None).unwrap().len(), 1);
    let a = store.account(ME).unwrap().unwrap();
    assert_eq!((a.history_id.as_deref(), a.sync_state.as_str()), (Some("100"), "ready"));
    drop(store);
    let gets = server.received_requests().await.unwrap().iter().filter(|r| r.url.path().starts_with("/gmail/messages/m")).count();
    assert_eq!(gets, 2, "m2 is listed twice but fetched once");
    assert!(events.lock().unwrap().contains(&"sync-progress".to_string()));
}

#[tokio::test]
async fn history_adds_relabels_and_deletes() {
    let (server, sync, _) = setup().await;
    mount_full_sync(&server).await;
    sync.full_sync(ME).await.unwrap();
    Mock::given(path("/gmail/history"))
        .and(query_param("startHistoryId", "100"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "historyId": "120",
            "history": [
                {"messagesAdded": [{"message": {"id": "m3", "threadId": "t1", "labelIds": ["INBOX"]}}]},
                {"labelsRemoved": [{"message": {"id": "m1", "threadId": "t1"}, "labelIds": ["UNREAD"]}]},
                {"messagesDeleted": [{"message": {"id": "m2", "threadId": "t2"}}]}
            ]
        })))
        .mount(&server)
        .await;
    mount_message(&server, raw_json("m3", "t1", "ayu@lumen.example", "Re: Contract draft", &["INBOX"])).await;
    Mock::given(path("/gmail/messages/m1"))
        .and(query_param("format", "minimal"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id": "m1", "threadId": "t1", "labelIds": ["INBOX"]})))
        .mount(&server)
        .await;
    sync.incremental_sync(ME).await.unwrap();
    let store = sync.state.store();
    let inbox = store.threads(View::Inbox, None).unwrap();
    assert_eq!(inbox.len(), 1);
    assert_eq!((inbox[0].message_count, inbox[0].unread), (2, false));
    assert_eq!(store.account(ME).unwrap().unwrap().history_id.as_deref(), Some("120"));
}

#[tokio::test]
async fn expired_history_falls_back_to_a_full_sync() {
    let (server, sync, _) = setup().await;
    mount_full_sync(&server).await;
    sync.state.store().set_history_id(ME, "1").unwrap();
    Mock::given(path("/gmail/history"))
        .respond_with(ResponseTemplate::new(404).set_body_json(json!({"error": {"message": "not found"}})))
        .mount(&server)
        .await;
    sync.incremental_sync(ME).await.unwrap();
    assert_eq!(sync.state.store().threads(View::Inbox, None).unwrap().len(), 2);
    assert_eq!(sync.state.store().account(ME).unwrap().unwrap().history_id.as_deref(), Some("100"));
}

#[tokio::test]
async fn actions_apply_locally_and_reach_gmail() {
    let (server, sync, _) = setup().await;
    mount_full_sync(&server).await;
    sync.full_sync(ME).await.unwrap();
    Mock::given(method("POST"))
        .and(path_regex("^/gmail/threads/t1/modify$"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id": "t1"})))
        .expect(1)
        .mount(&server)
        .await;
    sync.apply(ME, &["t1".into()], Action::Archive.op()).await.unwrap();
    assert_eq!(sync.state.store().threads(View::Inbox, None).unwrap().len(), 1);
    // The queue reaches Gmail in the background; waiting on a replay waits for that one too.
    sync.replay_pending(ME).await;
    assert!(sync.state.store().pending_ops(ME).unwrap().is_empty());
}

#[tokio::test]
async fn an_action_returns_before_gmail_answers() {
    let (server, sync, _) = setup().await;
    mount_full_sync(&server).await;
    sync.full_sync(ME).await.unwrap();
    Mock::given(method("POST"))
        .and(path_regex("^/gmail/threads/t1/modify$"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id": "t1"})).set_delay(std::time::Duration::from_secs(2)))
        .expect(1)
        .mount(&server)
        .await;
    let started = std::time::Instant::now();
    sync.apply(ME, &["t1".into()], Action::Archive.op()).await.unwrap();
    assert!(started.elapsed() < std::time::Duration::from_millis(500), "apply waited on Gmail: {:?}", started.elapsed());
    assert_eq!(sync.state.store().threads(View::Inbox, None).unwrap().len(), 1);
    sync.replay_pending(ME).await;
    assert!(sync.state.store().pending_ops(ME).unwrap().is_empty());
}

#[tokio::test]
async fn overlapping_replays_send_each_action_once() {
    let (server, sync, _) = setup().await;
    mount_full_sync(&server).await;
    sync.full_sync(ME).await.unwrap();
    Mock::given(method("POST"))
        .and(path_regex("^/gmail/threads/t1/modify$"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id": "t1"})).set_delay(std::time::Duration::from_millis(300)))
        .expect(1)
        .mount(&server)
        .await;
    // Archiving, opening a thread (mark read) and the background sync can all replay at once.
    sync.apply(ME, &["t1".into()], Action::Archive.op()).await.unwrap();
    tokio::join!(sync.replay_pending(ME), sync.replay_pending(ME), sync.replay_pending(ME));
    assert!(sync.state.store().pending_ops(ME).unwrap().is_empty());
}

#[tokio::test]
async fn offline_actions_wait_in_the_queue() {
    let (server, sync, _) = setup().await;
    mount_full_sync(&server).await;
    sync.full_sync(ME).await.unwrap();
    Mock::given(method("POST"))
        .and(path_regex("^/gmail/threads/.*/trash$"))
        .respond_with(ResponseTemplate::new(503))
        .mount(&server)
        .await;
    sync.apply(ME, &["t2".into()], Action::Trash.op()).await.unwrap();
    // Gone from the inbox right away, still queued for Gmail.
    assert_eq!(sync.state.store().threads(View::Inbox, None).unwrap().len(), 1);
    assert_eq!(sync.state.store().pending_ops(ME).unwrap().len(), 1);
}

#[tokio::test]
async fn a_revoked_account_is_marked_with_an_error() {
    let (server, state, _) = fake_google().await;
    state.auth.store_refresh_token(ME, "rt").unwrap();
    state.store().upsert_account(&Account::new(ME, 0)).unwrap();
    Mock::given(path("/token"))
        .respond_with(ResponseTemplate::new(400).set_body_json(json!({"error": "invalid_grant"})))
        .mount(&server)
        .await;
    let sync = Syncer::new(Arc::new(state), Arc::new(|_, _| {}));
    sync.sync_account(ME).await;
    let a = sync.state.store().account(ME).unwrap().unwrap();
    assert_eq!(a.sync_state, "error");
    assert!(a.sync_error.unwrap().contains("revoked"));
}

#[tokio::test]
async fn synced_mail_is_sorted_and_senders_can_be_moved() {
    let (server, sync, _) = setup().await;
    mount_profile(&server, "100").await;
    Mock::given(path("/gmail/messages"))
        .and(query_param("q", "in:inbox"))
        .respond_with(ResponseTemplate::new(200).set_body_json(
            json!({"messages": [{"id": "m1", "threadId": "t1"}, {"id": "m2", "threadId": "t2"}]}),
        ))
        .mount(&server)
        .await;
    Mock::given(path("/gmail/messages"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
        .mount(&server)
        .await;
    mount_message(&server, raw_json("m1", "t1", "ayu@lumen.example", "Contract", &["INBOX", "CATEGORY_PERSONAL"])).await;
    mount_message(&server, raw_json("m2", "t2", "notifications@github.example", "PR merged", &["INBOX", "CATEGORY_UPDATES"])).await;
    sync.full_sync(ME).await.unwrap();
    let kind = |t: &str| sync.state.store().thread(ME, t).unwrap().unwrap().kind;
    assert_eq!(kind("t1"), "person");
    assert_eq!(kind("t2"), "notifications");
    crate::sort::move_sender(&sync.state, "notifications@github.example", "person").unwrap();
    assert_eq!(kind("t2"), "person");
    assert_eq!(sync.state.store().thread(ME, "t2").unwrap().unwrap().kind_source, "override");
    crate::sort::move_sender(&sync.state, "ayu@lumen.example", "muted").unwrap();
    assert!(!sync.state.store().thread(ME, "t1").unwrap().unwrap().in_inbox, "muting archives");
}

#[tokio::test]
async fn the_reader_fetches_inline_images_and_attachments() {
    let (server, state, _secrets) = fake_google().await;
    state.auth.store_refresh_token(ME, "rt").unwrap();
    state.store().upsert_account(&Account::new(ME, 0)).unwrap();
    Mock::given(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"access_token": "at", "expires_in": 3599})))
        .mount(&server)
        .await;
    let mime_text = "From: Ayu <ayu@lumen.example>\r\nTo: you@kugie.app\r\nSubject: Logo\r\nMIME-Version: 1.0\r\n\
Content-Type: multipart/mixed; boundary=\"b\"\r\n\r\n--b\r\nContent-Type: text/html\r\n\r\n<p><img src=\"cid:logo@x\"></p>\r\n\
--b\r\nContent-Type: image/png\r\nContent-ID: <logo@x>\r\nContent-Disposition: inline\r\nContent-Transfer-Encoding: base64\r\n\r\niVBORw==\r\n\
--b\r\nContent-Type: application/pdf; name=\"Contract.pdf\"\r\nContent-Disposition: attachment; filename=\"Contract.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0=\r\n--b--\r\n";
    let v = json!({ "id": "m1", "threadId": "t1", "labelIds": ["INBOX"], "snippet": "", "internalDate": "1765180800000", "raw": encode_raw(mime_text.as_bytes()) });
    let raw: comet_gmail::api::RawMessage = serde_json::from_value(v.clone()).unwrap();
    state.store().upsert_message(&mime::parse(ME, &[], &raw).unwrap()).unwrap();
    mount_message(&server, v).await;

    let images = crate::reader::inline_images(&state, ME, "m1").await.unwrap();
    assert_eq!(images.get("logo@x").map(String::as_str), Some("data:image/png;base64,iVBORw=="));

    let dir = std::env::temp_dir().join(format!("comet-att-{}", std::process::id()));
    let m = state.store().message(ME, "m1").unwrap().unwrap();
    let pdf = m.attachments.iter().find(|a| a.filename == "Contract.pdf").expect("pdf listed");
    let path = crate::reader::fetch_attachment(&state, ME, "m1", pdf.index, &dir).await.unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), b"%PDF-");
    assert!(path.ends_with("m1/Contract.pdf"));
    std::fs::remove_dir_all(dir).unwrap();
}

mod outbox {
    use super::*;
    use crate::compose::{Draft, Outbox, Staging, queue};
    use comet_store::now_ms;

    fn draft() -> Draft {
        Draft {
            account: ME.into(),
            to: vec![Addr { name: "Rani Kusuma".into(), email: "rani@kusuma.example".into() }],
            subject: "Comet beta".into(),
            html: "<p>Hi Rani</p>".into(),
            text: "Hi Rani".into(),
            draft_id: Some("d1".into()),
            ..Default::default()
        }
    }

    async fn setup_outbox() -> (MockServer, Arc<Outbox>, Arc<Mutex<Vec<String>>>, Staging) {
        let (server, sync, events) = setup().await;
        mount_profile(&server, "100").await;
        Mock::given(method("GET")).and(path("/gmail/history")).respond_with(ResponseTemplate::new(200).set_body_json(json!({"historyId": "100"}))).mount(&server).await;
        Mock::given(method("GET")).and(path("/gmail/messages")).respond_with(ResponseTemplate::new(200).set_body_json(json!({}))).mount(&server).await;
        (server, Arc::new(Outbox::new(sync)), events, Staging::default())
    }

    #[tokio::test]
    async fn due_mail_is_sent_once_and_its_draft_removed() {
        let (server, outbox, events, staging) = setup_outbox().await;
        Mock::given(method("POST"))
            .and(path("/gmail/messages/send"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id": "s1", "threadId": "t9"})))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("DELETE")).and(path("/gmail/drafts/d1")).respond_with(ResponseTemplate::new(204)).expect(1).mount(&server).await;
        let state = outbox.sync.state.clone();
        let item = queue(&state, &staging, &draft(), now_ms() + 10_000).unwrap();
        assert_eq!(outbox.send_due(now_ms()).await, 0, "not due inside the undo window");
        assert_eq!(outbox.send_due(item.send_at + 1).await, 1);
        assert_eq!(outbox.send_due(item.send_at + 2).await, 0, "never twice");
        assert!(events.lock().unwrap().contains(&"outbox-sent".to_string()));
    }

    #[tokio::test]
    async fn undo_takes_mail_back_before_it_goes() {
        let (server, outbox, _events, staging) = setup_outbox().await;
        Mock::given(method("POST")).and(path("/gmail/messages/send")).respond_with(ResponseTemplate::new(200)).expect(0).mount(&server).await;
        let state = outbox.sync.state.clone();
        let item = queue(&state, &staging, &draft(), now_ms() + 10_000).unwrap();
        assert!(state.store().cancel_outbox(&item.id).unwrap());
        let back: Draft = serde_json::from_str(&state.store().outbox_item(&item.id).unwrap().unwrap().draft.unwrap()).unwrap();
        assert_eq!(back, draft());
        assert_eq!(outbox.send_due(item.send_at + 1).await, 0);
    }

    #[tokio::test]
    async fn offline_sends_retry_and_rejected_ones_fail() {
        let (server, outbox, events, staging) = setup_outbox().await;
        Mock::given(method("POST")).and(path("/gmail/messages/send")).respond_with(ResponseTemplate::new(503)).up_to_n_times(4).mount(&server).await;
        let state = outbox.sync.state.clone();
        let item = queue(&state, &staging, &draft(), 1000).unwrap();
        assert_eq!(outbox.send_due(2000).await, 0);
        let o = state.store().outbox_item(&item.id).unwrap().unwrap();
        assert_eq!(o.state, "scheduled");
        assert!(o.send_at > 2000, "retried later");

        server.reset().await;
        Mock::given(path("/token")).respond_with(ResponseTemplate::new(200).set_body_json(json!({"access_token": "at", "expires_in": 3599}))).mount(&server).await;
        Mock::given(method("POST")).and(path("/gmail/messages/send")).respond_with(ResponseTemplate::new(400).set_body_json(json!({"error": {"message": "Invalid To header"}}))).mount(&server).await;
        outbox.send_due(o.send_at + 1).await;
        assert_eq!(state.store().outbox_item(&item.id).unwrap().unwrap().state, "failed");
        assert!(events.lock().unwrap().contains(&"outbox-failed".to_string()));
    }

    #[test]
    fn mail_needs_a_recipient() {
        let state = AppState::with(comet_store::Store::open_in_memory().unwrap(), Arc::new(comet_gmail::secrets::MemorySecrets::default()), Default::default(), None);
        let d = Draft { to: vec![], ..draft() };
        assert!(queue(&state, &Staging::default(), &d, 0).is_err());
    }
    use crate::state::AppState;
}

#[tokio::test]
async fn reminders_return_threads_to_the_inbox_when_due() {
    let (server, sync, events) = setup().await;
    mount_full_sync(&server).await;
    sync.full_sync(ME).await.unwrap();
    Mock::given(method("POST"))
        .and(path_regex("^/gmail/threads/t1/modify$"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id": "t1"})))
        .mount(&server)
        .await;
    let inbox = |s: &Syncer| s.state.store().threads(View::Inbox, None).unwrap().iter().any(|t| t.id == "t1");
    sync.state.store().add_snooze(&comet_store::Snooze { account_id: ME.into(), thread_id: "t1".into(), until: 5_000 }).unwrap();
    sync.apply(ME, &["t1".into()], Action::Archive.op()).await.unwrap();
    assert!(!inbox(&sync));
    assert_eq!(crate::remind::return_due(&sync, 4_000).await, 0);
    assert_eq!(crate::remind::return_due(&sync, 100_000).await, 1);
    assert!(inbox(&sync));
    assert!(sync.state.store().snoozes().unwrap().is_empty());
    assert!(events.lock().unwrap().contains(&"reminders-returned".to_string()));
}

#[tokio::test]
async fn local_search_matches_text_and_senders() {
    let (server, sync, _) = setup().await;
    mount_full_sync(&server).await;
    sync.full_sync(ME).await.unwrap();
    let all = crate::search::local(&sync.state, "body").unwrap();
    assert!(!all.is_empty());
    let first = all[0].last_from_email.clone();
    let who = first.split('@').next().unwrap();
    let by = crate::search::local(&sync.state, &format!("from:{who}")).unwrap();
    assert!(by.iter().all(|t| t.last_from_email == first || t.participants.iter().any(|p| p.contains(who))));
    assert!(crate::search::local(&sync.state, "from:nobody-at-all").unwrap().is_empty());
}

#[tokio::test]
async fn gmail_search_fetches_older_mail_into_the_cache() {
    let (server, sync, _) = setup().await;
    mount_full_sync(&server).await;
    sync.full_sync(ME).await.unwrap();
    Mock::given(path("/gmail/messages"))
        .and(query_param("q", "invoice 2024"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"messages": [{"id": "m9", "threadId": "t9"}]})))
        .mount(&server)
        .await;
    mount_message(&server, raw_json("m9", "t9", "billing@vendor.example", "Invoice 2024-11", &["CATEGORY_UPDATES"])).await;
    let found = crate::search::remote(&sync, "invoice 2024").await.unwrap();
    assert_eq!(found.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), ["t9"]);
    assert!(sync.state.store().has_message(ME, "m9").unwrap());
    assert!(!crate::search::local(&sync.state, "Invoice").unwrap().is_empty(), "now searchable offline");
}

#[tokio::test]
async fn new_mail_from_people_notifies_but_a_first_sync_does_not() {
    let (server, sync, events) = setup().await;
    mount_full_sync(&server).await;
    sync.incremental_sync(ME).await.unwrap();
    assert!(!events.lock().unwrap().contains(&"people-mail".to_string()), "years of mail must not ring");

    Mock::given(path("/gmail/history"))
        .and(query_param("startHistoryId", "100"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "historyId": "130",
            "history": [{"messagesAdded": [{"message": {"id": "m9", "threadId": "t9", "labelIds": ["INBOX", "UNREAD"]}}]}]
        })))
        .mount(&server)
        .await;
    mount_message(&server, raw_json("m9", "t9", "rani@kusuma.example", "Coffee next week?", &["INBOX", "UNREAD"])).await;
    sync.incremental_sync(ME).await.unwrap();
    assert!(events.lock().unwrap().contains(&"people-mail".to_string()));
}

#[tokio::test]
async fn an_interrupted_reread_picks_up_where_it_stopped() {
    let (server, sync, _) = setup().await;
    mount_full_sync(&server).await;
    sync.incremental_sync(ME).await.unwrap();
    {
        // As if an update asked for a re-read and an earlier try got through m1 only.
        let store = sync.state.store();
        store.set_setting(&format!("reparsed.{ME}"), "0").unwrap();
        store.set_setting(&format!("reparse_from.{ME}"), "1:m1").unwrap();
    }
    server.reset().await;
    mount_message(&server, raw_json("m2", "t2", "bima@lumen.example", "Offsite", &["INBOX", "STARRED"])).await;
    sync.reparse_visible(ME).await;
    let fetched: Vec<String> = server.received_requests().await.unwrap().iter().map(|r| r.url.path().to_string()).collect();
    assert_eq!(fetched, vec!["/gmail/messages/m2"], "m1 is not read again");
    let store = sync.state.store();
    assert_eq!(store.setting(&format!("reparsed.{ME}")).unwrap().as_deref(), Some("1"));
    assert_eq!(store.setting(&format!("reparse_from.{ME}")).unwrap().as_deref(), Some(""));
}

#[tokio::test]
async fn requests_during_a_sync_join_it() {
    let (server, sync, _) = setup().await;
    sync.state.store().set_history_id(ME, "100").unwrap();
    Mock::given(path("/gmail/history"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_delay(std::time::Duration::from_millis(300))
                .set_body_json(json!({"historyId": "100"})),
        )
        .mount(&server)
        .await;
    async fn passes(server: &MockServer) -> usize {
        server.received_requests().await.unwrap().iter().filter(|r| r.url.path() == "/gmail/history").count()
    }
    let (a, b, c) = tokio::join!(sync.sync_accounts(), sync.sync_accounts(), sync.sync_accounts());
    assert_eq!([a, b, c].iter().filter(|ran| **ran).count(), 1, "one call syncs, the others wait for it");
    assert_eq!(passes(&server).await, 1);
    // Once it's over, the next request syncs again.
    assert!(sync.sync_accounts().await);
    assert_eq!(passes(&server).await, 2);
}
