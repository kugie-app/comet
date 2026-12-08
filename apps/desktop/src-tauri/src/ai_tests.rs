//! AI against a fake OpenAI-compatible provider.

use chrono::{Local, NaiveDate, TimeZone};
use comet_ai::ProviderKind;
use comet_store::{Account, Addr, AiUsage};
use serde_json::json;
use wiremock::matchers::{body_string_contains, header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use crate::ai::{self, AiPatch, KEY};
use crate::state::AppState;
use crate::tests::fake_google;

const ME: &str = "you@kugie.app";

fn answer(text: &str, input: i64, output: i64) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json(json!({
        "model": "test-model",
        "choices": [{ "message": { "content": text } }],
        "usage": { "prompt_tokens": input, "completion_tokens": output }
    }))
}

/// AI on, pointed at the fake provider, with a key in the Keychain.
async fn with_ai() -> (MockServer, AppState) {
    let (_google, state, _) = fake_google().await;
    let server = MockServer::start().await;
    ai::update(
        &state,
        AiPatch {
            provider: Some(ProviderKind::Custom),
            base_url: Some(format!("http://127.0.0.1:{}/v1", server.address().port())),
            model: Some("test-model".into()),
            ..Default::default()
        },
    )
    .unwrap();
    state
        .auth
        .secrets
        .set(KEY, "sk-test-1234567890abcd")
        .unwrap();
    ai::update(
        &state,
        AiPatch {
            enabled: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    state.store().upsert_account(&Account::new(ME, 0)).unwrap();
    (server, state)
}

fn message(
    id: &str,
    thread: &str,
    from: (&str, &str),
    labels: &[&str],
    date: i64,
) -> comet_store::Message {
    let mut m = crate::sync::sample_message(ME, id, thread, labels);
    m.from = Addr {
        name: from.0.into(),
        email: from.1.into(),
    };
    m.subject = format!("Subject {thread}");
    m.snippet = "A short preview".into();
    m.body_text = Some(format!(
        "Body of {id}\n> quoted history\nOn Mon, someone wrote:\nolder"
    ));
    m.internal_date = date;
    m
}

#[tokio::test]
async fn a_key_is_tried_before_it_is_kept() {
    let (_google, state, _) = fake_google().await;
    let server = MockServer::start().await;
    ai::update(
        &state,
        AiPatch {
            provider: Some(ProviderKind::Custom),
            base_url: Some(format!("http://127.0.0.1:{}/v1", server.address().port())),
            ..Default::default()
        },
    )
    .unwrap();
    Mock::given(method("POST"))
        .and(header("authorization", "Bearer sk-bad"))
        .respond_with(
            ResponseTemplate::new(401)
                .set_body_json(json!({ "error": { "message": "Invalid key" } })),
        )
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(header("authorization", "Bearer sk-or-v1-good-key-3f9a"))
        .respond_with(answer("OK", 9, 1))
        .mount(&server)
        .await;

    let err = ai::set_key(&state, "sk-bad").await.unwrap_err();
    assert_eq!(err.kind, "ai_auth");
    assert!(state.auth.secrets.get(KEY).is_none());
    assert!(!ai::settings(&state).enabled);

    let s = ai::set_key(&state, "  sk-or-v1-good-key-3f9a ")
        .await
        .unwrap();
    assert!(s.enabled);
    assert_eq!(s.key_hint.as_deref(), Some("sk-or-v1••••3f9a"));
    assert_eq!(
        state.auth.secrets.get(KEY).as_deref(),
        Some("sk-or-v1-good-key-3f9a")
    );

    let s = ai::remove_key(&state).unwrap();
    assert!(!s.enabled && s.key_hint.is_none());
    assert!(state.auth.secrets.get(KEY).is_none());
    assert!(
        ai::update(
            &state,
            AiPatch {
                enabled: Some(true),
                ..Default::default()
            }
        )
        .is_err(),
        "no key, no AI"
    );
}

#[tokio::test]
async fn unsure_mail_is_sorted_logged_and_corrections_count() {
    let (server, state) = with_ai().await;
    {
        let store = state.store();
        store
            .upsert_message(&message(
                "m1",
                "t1",
                ("Mira Tan", "mira@studio.example"),
                &["INBOX", "CATEGORY_PROMOTIONS"],
                10,
            ))
            .unwrap();
        store
            .upsert_message(&message(
                "m2",
                "t2",
                ("Deals", "hello@shop.example"),
                &["INBOX"],
                20,
            ))
            .unwrap();
        store
            .upsert_message(&message(
                "m3",
                "t3",
                ("Ayu", "ayu@lumen.example"),
                &["INBOX"],
                30,
            ))
            .unwrap();
        for t in ["t1", "t2", "t3"] {
            store.set_thread_kind(ME, t, "updates", "rules").unwrap();
            store.mark_ai_pending(ME, t).unwrap();
        }
        // The user already decided this sender: the AI must not touch it.
        store
            .set_thread_kind(ME, "t3", "updates", "override")
            .unwrap();
        store.mark_ai_pending(ME, "t3").unwrap();
    }
    // Newest first: t3 is 1, t2 is 2, t1 is 3. Only sender, subject and preview go out.
    Mock::given(method("POST"))
        .and(path("/v1/chat/completions"))
        .and(body_string_contains("mira@studio.example"))
        .respond_with(answer(r#"{"results":[{"id":"1","kind":"person"},{"id":"2","kind":"receipts"},{"id":"3","kind":"person"}]}"#, 900, 40))
        .expect(1)
        .mount(&server)
        .await;

    let report = ai::sort_pending(&state, 200).await.unwrap();
    assert_eq!(report.sorted, 2);
    let t1 = state.store().thread(ME, "t1").unwrap().unwrap();
    assert_eq!(
        (t1.kind.as_str(), t1.kind_source.as_str()),
        ("person", "ai")
    );
    assert_eq!(
        state.store().thread(ME, "t2").unwrap().unwrap().kind,
        "receipts"
    );
    assert_eq!(
        state.store().thread(ME, "t3").unwrap().unwrap().kind_source,
        "override"
    );
    assert!(report.moves.iter().any(|m| m.to == "person"
        && m.from_category.as_deref() == Some("promotions")
        && m.count == 1));
    assert!(state.store().ai_pending_threads(10).unwrap().is_empty());

    // The user moves Mira back to Updates: one correction.
    crate::sort::move_sender(&state, "mira@studio.example", "updates").unwrap();
    let usage = ai::usage(&state, 7, Local::now().date_naive()).unwrap();
    assert_eq!(usage.emails, 3);
    assert_eq!(usage.tokens, 940);
    assert_eq!(usage.corrections, 1);
    assert_eq!(usage.by_account[0].key, ME);
}

/// Two unsure conversations from different senders, both pending.
fn two_pending(state: &AppState) {
    let store = state.store();
    for (id, from, date) in [
        ("t1", ("Mira Tan", "mira@studio.example"), 10),
        ("t2", ("Deals", "hello@shop.example"), 20),
    ] {
        store
            .upsert_message(&message(&format!("m{id}"), id, from, &["INBOX"], date))
            .unwrap();
        store.set_thread_kind(ME, id, "updates", "rules").unwrap();
        store.mark_ai_pending(ME, id).unwrap();
    }
}

fn decisions(answers: serde_json::Value) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json(json!({
        "id": "gen-dec-1",
        "model": "typesafe/jev-1.13",
        "answers": answers,
        "usage": { "input_tokens": 410, "output_tokens": 0, "cost": 0.0000172 }
    }))
}

#[tokio::test]
async fn a_decisions_model_sorts_through_the_decisions_endpoint() {
    let (server, state) = with_ai().await;
    ai::update(
        &state,
        AiPatch {
            model: Some("typesafe/jev-1.13".into()),
            ..Default::default()
        },
    )
    .unwrap();
    two_pending(&state);
    // Newest first: t2 is e1, t1 is e2. Jev refuses one; that one keeps the rules' guess.
    Mock::given(method("POST"))
        .and(path("/alpha/decisions"))
        .and(body_string_contains(r#""type":"choice""#))
        .and(body_string_contains("typesafe/jev-1.13"))
        .respond_with(decisions(json!({
            "e1": { "type": "refusal" },
            "e2": { "type": "choice", "choice": "person", "confidence": 0.93 }
        })))
        .expect(1)
        .mount(&server)
        .await;

    let report = ai::sort_pending(&state, 200).await.unwrap();
    assert_eq!(report.sorted, 1);
    let t1 = state.store().thread(ME, "t1").unwrap().unwrap();
    assert_eq!((t1.kind.as_str(), t1.kind_source.as_str()), ("person", "ai"));
    let t2 = state.store().thread(ME, "t2").unwrap().unwrap();
    assert_eq!((t2.kind.as_str(), t2.kind_source.as_str()), ("updates", "rules"));
    assert!(state.store().ai_pending_threads(10).unwrap().is_empty());
    let usage = ai::usage(&state, 7, Local::now().date_naive()).unwrap();
    assert_eq!((usage.emails, usage.tokens), (1, 410));
    assert!((usage.cost_usd - 0.0000172).abs() < 1e-12);
}

#[tokio::test]
async fn a_model_the_chat_endpoint_turns_away_is_asked_for_decisions() {
    let (server, state) = with_ai().await;
    two_pending(&state);
    Mock::given(method("POST"))
        .and(path("/v1/chat/completions"))
        .respond_with(ResponseTemplate::new(400).set_body_json(json!({ "error": {
            "code": 400,
            "message": "test-model is a decisions model and cannot be used with the chat/completions endpoint."
        }})))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/alpha/decisions"))
        .respond_with(decisions(json!({
            "e1": { "type": "choice", "choice": "receipts" },
            "e2": { "type": "choice", "choice": "person" }
        })))
        .expect(1)
        .mount(&server)
        .await;

    let report = ai::sort_pending(&state, 200).await.unwrap();
    assert_eq!(report.sorted, 2);
    assert_eq!(state.store().thread(ME, "t2").unwrap().unwrap().kind, "receipts");
}

#[tokio::test]
async fn long_threads_are_summarised_once_until_they_grow() {
    let (server, state) = with_ai().await;
    ai::update(
        &state,
        AiPatch {
            summaries: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    for n in 0..6 {
        state
            .store()
            .upsert_message(&message(
                &format!("m{n}"),
                "t1",
                ("Mira", "mira@studio.example"),
                &["INBOX"],
                n,
            ))
            .unwrap();
    }
    Mock::given(method("POST"))
        .and(body_string_contains("Body of m5"))
        .respond_with(answer(
            "Mira moved the offsite. She needs your dates by Friday.",
            700,
            20,
        ))
        .expect(1)
        .mount(&server)
        .await;
    let first = ai::summary(&state, ME, "t1").await.unwrap();
    assert_eq!(
        first.as_deref(),
        Some("Mira moved the offsite. She needs your dates by Friday.")
    );
    assert_eq!(
        ai::summary(&state, ME, "t1").await.unwrap(),
        first,
        "cached, no second call"
    );

    ai::update(
        &state,
        AiPatch {
            summaries: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(ai::summary(&state, ME, "t1").await.unwrap(), None);
}

#[tokio::test]
async fn write_with_ai_sends_the_thread_without_quoted_history() {
    let (server, state) = with_ai().await;
    let mut mine = message("m2", "t1", ("Sena Randata", ME), &["SENT"], 2);
    mine.body_text = Some("Thanks Mira".into());
    state
        .store()
        .upsert_message(&message(
            "m1",
            "t1",
            ("Mira", "mira@studio.example"),
            &["INBOX"],
            1,
        ))
        .unwrap();
    state.store().upsert_message(&mine).unwrap();
    Mock::given(method("POST"))
        .and(body_string_contains("Sena Randata"))
        .and(body_string_contains("say yes to Thursday"))
        .respond_with(answer("Thursday works for me.", 300, 6))
        .expect(1)
        .mount(&server)
        .await;
    let text = ai::write(&state, ME, Some("t1"), "say yes to Thursday", "")
        .await
        .unwrap();
    assert_eq!(text, "Thursday works for me.");
    let req = &server.received_requests().await.unwrap()[0];
    assert!(!String::from_utf8_lossy(&req.body).contains("quoted history"));

    ai::update(
        &state,
        AiPatch {
            write: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        ai::write(&state, ME, None, "hi", "")
            .await
            .unwrap_err()
            .kind,
        "ai_off"
    );
}

#[tokio::test]
async fn usage_is_bucketed_by_local_day_and_compared_with_the_period_before() {
    let (_server, state) = with_ai().await;
    let today = NaiveDate::from_ymd_opt(2026, 12, 9).unwrap();
    let at = |d: u32, h: u32| {
        Local
            .with_ymd_and_hms(2026, 12, d, h, 0, 0)
            .unwrap()
            .timestamp_millis()
    };
    let row = |at: i64, feature: &str, tokens: i64, emails: i64| AiUsage {
        at,
        account_id: Some(ME.into()),
        feature: feature.into(),
        model: "m".into(),
        input_tokens: tokens,
        output_tokens: 0,
        cost_usd: 0.01,
        emails,
        kept: emails,
    };
    let store = state.store();
    store
        .log_ai_usage(&row(at(9, 8), "sorting", 1000, 20))
        .unwrap();
    store.log_ai_usage(&row(at(9, 9), "write", 300, 0)).unwrap();
    store
        .log_ai_usage(&row(at(3, 9), "summary", 200, 0))
        .unwrap();
    store
        .log_ai_usage(&row(at(1, 9), "sorting", 500, 10))
        .unwrap(); // the 7 days before
    drop(store);
    let r = ai::usage(&state, 7, today).unwrap();
    assert_eq!(r.daily.len(), 7);
    assert_eq!(r.daily[0].date, "2026-12-03");
    assert_eq!(r.daily[0].summary, 200);
    assert_eq!((r.daily[6].sorting, r.daily[6].write), (1000, 300));
    assert_eq!(
        (r.tokens, r.tokens_before, r.emails, r.emails_before),
        (1500, 500, 20, 10)
    );
    assert!((r.cost_usd - 0.03).abs() < 1e-9);
    assert_eq!(
        r.by_feature.iter().map(|s| s.tokens).collect::<Vec<_>>(),
        vec![1000, 300, 200]
    );
}
