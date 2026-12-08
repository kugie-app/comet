use std::sync::Arc;

use comet_gmail::oauth::{Endpoints, OAuthClient};
use comet_gmail::secrets::{MemorySecrets, Secrets, token_key};
use comet_store::Store;
use serde_json::{Value, json};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use crate::accounts::{connect, disconnect, disconnect_preview, elide};
use crate::state::AppState;

fn config() -> Value {
    serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json is valid JSON")
}

#[test]
fn app_identity() {
    let config = config();
    assert_eq!(config["productName"], "Comet");
    assert_eq!(config["identifier"], "app.kugie.comet");
    assert_eq!(config["app"]["windows"][0]["title"], "Comet");
}

#[test]
fn client_ids_are_elided_for_display() {
    assert_eq!(elide("48210937-k2v8q9q3e.apps.googleusercontent.com"), "4821…9q3e.apps.googleusercontent.com");
}

pub async fn fake_google() -> (MockServer, AppState, Arc<MemorySecrets>) {
    let server = MockServer::start().await;
    let secrets = Arc::new(MemorySecrets::default());
    let state = AppState::with(
        Store::open_in_memory().unwrap(),
        secrets.clone(),
        Endpoints {
            auth: format!("{}/auth", server.uri()),
            token: format!("{}/token", server.uri()),
            revoke: format!("{}/revoke", server.uri()),
        },
        Some(format!("{}/gmail", server.uri())),
    );
    state
        .auth
        .set_client(&OAuthClient { client_id: "1-a.apps.googleusercontent.com".into(), client_secret: "GOCSPX-secret".into() })
        .unwrap();
    (server, state, secrets)
}

#[tokio::test]
async fn connecting_stores_the_account_and_its_token() {
    let (server, state, secrets) = fake_google().await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"access_token": "at", "expires_in": 3599, "refresh_token": "rt"})))
        .mount(&server)
        .await;
    Mock::given(path("/gmail/profile"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"emailAddress": "You@Kugie.app", "historyId": "9"})))
        .mount(&server)
        .await;
    // Play the browser: follow the auth URL's redirect_uri with the state it carries.
    let browser = |url: &str| {
        let u = url::Url::parse(url).unwrap();
        let get = |k: &str| u.query_pairs().find(|(q, _)| q == k).unwrap().1.to_string();
        let target = format!("{}/?state={}&code=c", get("redirect_uri"), get("state"));
        tokio::spawn(async move { reqwest::get(target).await });
        Ok(())
    };
    let account = connect(&state, browser, None, &tokio::sync::Notify::new()).await.unwrap();
    assert_eq!((account.id.as_str(), account.name.as_str()), ("you@kugie.app", "Work"));
    assert_eq!(secrets.get(&token_key("you@kugie.app")).as_deref(), Some("rt"));
    assert_eq!(state.store().accounts().unwrap().len(), 1);
}

#[tokio::test]
async fn cancel_stops_a_connect_waiting_on_the_browser() {
    let (_server, state, _secrets) = fake_google().await;
    let cancel = Arc::new(tokio::sync::Notify::new());
    let c = cancel.clone();
    let open = move |_: &str| {
        let c = c.clone();
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            c.notify_waiters();
        });
        Ok(())
    };
    let err = connect(&state, open, None, &cancel).await.unwrap_err();
    assert_eq!(err.kind, "cancelled");
}

#[tokio::test]
async fn disconnecting_revokes_at_google_and_clears_the_mac() {
    let (server, state, secrets) = fake_google().await;
    Mock::given(method("POST"))
        .and(path("/revoke"))
        .and(wiremock::matchers::body_string("token=rt"))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;
    state.store().upsert_account(&comet_store::Account::new("you@gmail.com", 0)).unwrap();
    secrets.set(&token_key("you@gmail.com"), "rt").unwrap();
    state.store().upsert_message(&crate::sync::sample_message("you@gmail.com", "m1", "t1", &["INBOX"])).unwrap();

    let preview = disconnect_preview(&state, "you@gmail.com").unwrap();
    assert_eq!(preview.messages, 1);
    let done = disconnect(&state, "you@gmail.com", true).await.unwrap();
    assert!(done.revoked);
    assert_eq!(done.bytes, preview.bytes);
    assert!(secrets.get(&token_key("you@gmail.com")).is_none());
    assert!(state.store().accounts().unwrap().is_empty());
}

#[tokio::test]
async fn disconnect_still_clears_the_mac_when_google_is_unreachable() {
    let (server, state, secrets) = fake_google().await;
    Mock::given(path("/revoke")).respond_with(ResponseTemplate::new(503)).mount(&server).await;
    state.store().upsert_account(&comet_store::Account::new("you@gmail.com", 0)).unwrap();
    secrets.set(&token_key("you@gmail.com"), "rt").unwrap();
    let done = disconnect(&state, "you@gmail.com", true).await.unwrap();
    assert!(!done.revoked);
    assert!(state.store().accounts().unwrap().is_empty());
}
