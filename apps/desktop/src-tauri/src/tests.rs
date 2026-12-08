use std::sync::Arc;

use comet_gmail::oauth::{Endpoints, OAuthClient};
use comet_gmail::secrets::{MemorySecrets, Secrets, token_key};
use comet_store::Store;
use serde_json::{Value, json};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use crate::accounts::{connect, elide};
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
        Endpoints { auth: format!("{}/auth", server.uri()), token: format!("{}/token", server.uri()) },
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
    let account = connect(&state, browser, None).await.unwrap();
    assert_eq!((account.id.as_str(), account.name.as_str()), ("you@kugie.app", "Work"));
    assert_eq!(secrets.get(&token_key("you@kugie.app")).as_deref(), Some("rt"));
    assert_eq!(state.store().accounts().unwrap().len(), 1);
}
