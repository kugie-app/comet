use std::sync::Arc;
use std::time::Duration;

use comet_gmail::api::{Gmail, RawMessage, encode_raw};
use comet_gmail::auth::Auth;
use comet_gmail::mime::{self, Outgoing, OutgoingAttachment};
use comet_gmail::oauth::{self, Endpoints, Loopback, OAuthClient};
use comet_gmail::secrets::{MemorySecrets, Secrets, token_key};
use comet_gmail::Error;
use comet_store::Addr;
use wiremock::matchers::{body_string_contains, header, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

fn client() -> OAuthClient {
    OAuthClient { client_id: "123-abc.apps.googleusercontent.com".into(), client_secret: "GOCSPX-test-secret".into() }
}

async fn setup() -> (MockServer, Arc<Auth>, Gmail) {
    let server = MockServer::start().await;
    let secrets: Arc<dyn Secrets> = Arc::new(MemorySecrets::default());
    let auth = Arc::new(Auth::new(
        reqwest::Client::new(),
        Endpoints {
            auth: format!("{}/auth", server.uri()),
            token: format!("{}/token", server.uri()),
            revoke: format!("{}/revoke", server.uri()),
        },
        secrets,
    ));
    auth.set_client(&client()).unwrap();
    let gmail = Gmail::with_base(auth.clone(), format!("{}/gmail", server.uri()));
    (server, auth, gmail)
}

#[test]
fn validates_pasted_clients() {
    assert!(client().validate().is_ok());
    assert!(OAuthClient { client_id: "nope".into(), client_secret: "GOCSPX-xxxx".into() }.validate().is_err());
}

#[test]
fn auth_url_carries_pkce_and_offline_access() {
    let (verifier, challenge) = oauth::pkce();
    assert!(verifier.len() >= 43);
    let url = oauth::auth_url(&Endpoints::default(), &client(), "http://127.0.0.1:5555", &challenge, "st", Some("you@kugie.app"));
    assert!(url.contains("code_challenge_method=S256"));
    assert!(url.contains("access_type=offline"));
    assert!(url.contains("gmail.modify"));
    assert!(url.contains("login_hint=you%40kugie.app"));
}

#[tokio::test]
async fn loopback_flow_exchanges_the_code() {
    let (server, _auth, _gmail) = setup().await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .and(body_string_contains("code=the-code"))
        .and(body_string_contains("code_verifier=v"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "access_token": "at", "expires_in": 3599, "refresh_token": "rt"
        })))
        .mount(&server)
        .await;
    let lb = Loopback::bind().await.unwrap();
    let redirect = lb.redirect_uri.clone();
    let browser = tokio::spawn({
        let redirect = redirect.clone();
        async move {
            // A stray request first: it must be ignored, not end the flow.
            let _ = reqwest::get(format!("{redirect}/favicon.ico")).await;
            reqwest::get(format!("{redirect}/?state=st&code=the-code")).await.unwrap().text().await.unwrap()
        }
    });
    let code = lb.wait_for_code("st", Duration::from_secs(5)).await.unwrap();
    assert!(browser.await.unwrap().contains("You're connected"));
    let ep = Endpoints { auth: String::new(), token: format!("{}/token", server.uri()), revoke: format!("{}/revoke", server.uri()) };
    let t = oauth::exchange_code(&reqwest::Client::new(), &ep, &client(), &code, "v", &redirect).await.unwrap();
    assert_eq!(t.refresh_token.as_deref(), Some("rt"));
}

#[tokio::test]
async fn loopback_reports_a_cancelled_consent() {
    let lb = Loopback::bind().await.unwrap();
    let redirect = lb.redirect_uri.clone();
    tokio::spawn(async move { reqwest::get(format!("{redirect}/?state=st&error=access_denied")).await });
    let err = lb.wait_for_code("st", Duration::from_secs(5)).await.unwrap_err();
    assert_eq!(err.to_string(), "You cancelled in the browser");
}

#[tokio::test]
async fn refreshes_tokens_and_retries_a_401_once() {
    let (server, auth, gmail) = setup().await;
    auth.store_refresh_token("you@kugie.app", "rt").unwrap();
    Mock::given(method("POST"))
        .and(path("/token"))
        .and(body_string_contains("grant_type=refresh_token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"access_token": "fresh", "expires_in": 3599})))
        .expect(2)
        .mount(&server)
        .await;
    // First call is rejected (token revoked server-side mid-session); the retry succeeds.
    Mock::given(method("GET"))
        .and(path("/gmail/profile"))
        .respond_with(ResponseTemplate::new(401))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/gmail/profile"))
        .and(header("authorization", "Bearer fresh"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"emailAddress": "you@kugie.app", "historyId": "42"})))
        .mount(&server)
        .await;
    let p = gmail.profile("you@kugie.app").await.unwrap();
    assert_eq!((p.email_address.as_str(), p.history_id.as_str()), ("you@kugie.app", "42"));
}

fn quota_exceeded() -> ResponseTemplate {
    ResponseTemplate::new(403).insert_header("retry-after", "0").set_body_json(serde_json::json!({ "error": {
        "code": 403,
        "message": "Quota exceeded for quota metric 'Queries' and limit 'Queries per minute per user' of service 'gmail.googleapis.com'.",
        "errors": [{ "reason": "rateLimitExceeded" }],
        "status": "PERMISSION_DENIED"
    }}))
}

#[tokio::test]
async fn waits_out_gmails_per_minute_quota() {
    let (server, auth, gmail) = setup().await;
    auth.store_refresh_token("you@kugie.app", "rt").unwrap();
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"access_token": "at", "expires_in": 3599})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/gmail/profile"))
        .respond_with(quota_exceeded())
        .up_to_n_times(2)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/gmail/profile"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"emailAddress": "you@kugie.app", "historyId": "42"})))
        .mount(&server)
        .await;
    assert_eq!(gmail.profile("you@kugie.app").await.unwrap().history_id, "42");
}

#[tokio::test]
async fn one_quota_error_pauses_the_accounts_other_requests() {
    let (server, auth, gmail) = setup().await;
    for account in ["you@kugie.app", "other@kugie.app"] {
        auth.store_refresh_token(account, "rt").unwrap();
    }
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"access_token": "at", "expires_in": 3599})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/gmail/profile"))
        .respond_with(quota_exceeded().insert_header("retry-after", "1"))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/gmail/profile"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"emailAddress": "you@kugie.app", "historyId": "42"})))
        .mount(&server)
        .await;
    let start = tokio::time::Instant::now();
    let limited = tokio::spawn({
        let gmail = gmail.clone();
        async move { gmail.profile("you@kugie.app").await }
    });
    tokio::time::sleep(Duration::from_millis(300)).await;
    gmail.profile("other@kugie.app").await.unwrap();
    assert!(start.elapsed() < Duration::from_millis(900), "another account has its own quota");
    gmail.profile("you@kugie.app").await.unwrap();
    assert!(start.elapsed() >= Duration::from_secs(1), "the same account waits out the pause");
    limited.await.unwrap().unwrap();
    let asked = server.received_requests().await.unwrap().iter().filter(|r| r.url.path() == "/gmail/profile").count();
    assert_eq!(asked, 4, "no request was spent during the pause");
}

#[tokio::test]
async fn a_quota_that_stays_spent_is_a_transient_rate_limit() {
    let (server, auth, gmail) = setup().await;
    auth.store_refresh_token("you@kugie.app", "rt").unwrap();
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"access_token": "at", "expires_in": 3599})))
        .mount(&server)
        .await;
    Mock::given(method("GET")).and(path("/gmail/profile")).respond_with(quota_exceeded()).expect(6).mount(&server).await;
    let err = gmail.profile("you@kugie.app").await.unwrap_err();
    assert!(matches!(err, Error::RateLimited));
    assert!(err.is_transient());
    server.verify().await;
    server.reset().await;
    // A plain 403 is not a rate limit: one try, and the message comes through.
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"access_token": "at", "expires_in": 3599})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/gmail/profile"))
        .respond_with(ResponseTemplate::new(403).set_body_json(serde_json::json!({"error": {"code": 403, "message": "Insufficient Permission"}})))
        .expect(1)
        .mount(&server)
        .await;
    let err = gmail.profile("you@kugie.app").await.unwrap_err();
    assert!(matches!(err, Error::Api { status: 403, ref message } if message == "Insufficient Permission"));
}

#[tokio::test]
async fn pacing_spaces_requests_out() {
    let pace = comet_gmail::api::Pace::new(Duration::from_millis(20));
    let start = tokio::time::Instant::now();
    for _ in 0..4 {
        pace.wait().await;
    }
    // The first goes at once; the other three wait 20 ms each.
    assert!(start.elapsed() >= Duration::from_millis(60));
}

#[tokio::test]
async fn revoked_refresh_tokens_are_reported() {
    let (server, auth, gmail) = setup().await;
    auth.store_refresh_token("you@kugie.app", "rt").unwrap();
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(400).set_body_json(serde_json::json!({"error": "invalid_grant"})))
        .mount(&server)
        .await;
    assert!(matches!(gmail.profile("you@kugie.app").await, Err(Error::Revoked)));
    auth.forget("you@kugie.app").await.unwrap();
    assert!(auth.secrets.get(&token_key("you@kugie.app")).is_none());
    assert!(matches!(gmail.profile("you@kugie.app").await, Err(Error::NotConnected)));
}

#[tokio::test]
async fn expired_history_is_its_own_error() {
    let (server, auth, gmail) = setup().await;
    auth.store_refresh_token("you@kugie.app", "rt").unwrap();
    Mock::given(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"access_token": "a", "expires_in": 3599})))
        .mount(&server)
        .await;
    Mock::given(path("/gmail/history"))
        .and(query_param("startHistoryId", "1"))
        .respond_with(ResponseTemplate::new(404).set_body_json(serde_json::json!({"error": {"message": "Requested entity was not found."}})))
        .mount(&server)
        .await;
    assert!(matches!(gmail.history("you@kugie.app", "1", None).await, Err(Error::HistoryExpired)));
}

fn raw(bytes: &[u8], labels: &[&str]) -> RawMessage {
    RawMessage {
        id: "m1".into(),
        thread_id: "t1".into(),
        label_ids: labels.iter().map(|s| s.to_string()).collect(),
        snippet: "Hi &amp; welcome".into(),
        internal_date: "1765180800000".into(),
        raw: encode_raw(bytes),
    }
}

#[test]
fn builds_and_parses_mail_with_attachments() {
    let out = Outgoing {
        from: Addr { name: "You".into(), email: "you@kugie.app".into() },
        to: vec![Addr { name: "Ayu Pratiwi".into(), email: "ayu@lumen.example".into() }],
        subject: "Contract v3".into(),
        text: "See attached.".into(),
        html: "<p>See <b>attached</b>.</p>".into(),
        in_reply_to: Some("<abc@mail.example>".into()),
        references: Some("<abc@mail.example>".into()),
        attachments: vec![OutgoingAttachment { filename: "c.pdf".into(), mime: "application/pdf".into(), data: b"%PDF-1".to_vec() }],
        ..Default::default()
    };
    let bytes = mime::build(&out).unwrap();
    let r = raw(&bytes, &["INBOX", "UNREAD", "CATEGORY_PERSONAL"]);
    let m = mime::parse("You@Kugie.app", &[], &r).unwrap();
    assert_eq!(m.account_id, "you@kugie.app");
    assert_eq!(m.from.email, "you@kugie.app");
    assert_eq!(m.to[0].name, "Ayu Pratiwi");
    assert_eq!(m.subject, "Contract v3");
    assert_eq!(m.snippet, "Hi & welcome");
    assert_eq!(m.body_text.as_deref().map(str::trim), Some("See attached."));
    assert!(m.body_html.as_deref().unwrap().contains("<b>attached</b>"));
    assert_eq!(m.attachments.len(), 1);
    assert_eq!(m.attachments[0].filename, "c.pdf");
    assert_eq!(m.internal_date, 1765180800000);
    assert_eq!(m.category(), Some("personal"));
    let (name, mime_type, data) = mime::attachment(&r, 0).unwrap();
    assert_eq!((name.as_str(), mime_type.as_str(), data.as_slice()), ("c.pdf", "application/pdf", b"%PDF-1".as_slice()));
}

#[test]
fn parses_bulk_headers() {
    let bytes = b"From: Weekly Brief <news@weekly.example>\r\nTo: you@kugie.app\r\nSubject: Issue 12\r\nList-Unsubscribe: <https://weekly.example/u/1>, <mailto:u@weekly.example>\r\nList-Unsubscribe-Post: List-Unsubscribe=One-Click\r\nPrecedence: Bulk\r\nMessage-ID: <x@weekly.example>\r\nContent-Type: text/plain\r\n\r\nHello\r\n";
    let m = mime::parse("you@kugie.app", &[], &raw(bytes, &["INBOX", "CATEGORY_UPDATES"])).unwrap();
    assert_eq!(m.from.name, "Weekly Brief");
    assert!(m.list_unsubscribe.as_deref().unwrap().contains("https://weekly.example/u/1"));
    assert!(m.list_unsubscribe_post);
    assert_eq!(m.precedence.as_deref(), Some("bulk"));
    assert_eq!(m.message_id_header.as_deref(), Some("<x@weekly.example>"));
    assert_eq!(m.body_html, None);
}

#[test]
fn group_mail_names_the_real_sender_and_the_group() {
    let bytes = b"From: 'OpenRouter' via Company <company@kugie.app>\r\nTo: Company <company@kugie.app>\r\nSubject: [company] Your invoice\r\nX-Original-Sender: hello@openrouter.example\r\nX-Original-From: OpenRouter <hello@openrouter.example>\r\nMailing-list: list company@kugie.app; contact company+owners@kugie.app\r\nList-ID: <company.kugie.app>\r\nX-Google-Group-Id: 123\r\nContent-Type: text/plain\r\n\r\nHi\r\n";
    let m = mime::parse("seta@kugie.app", &[], &raw(bytes, &["INBOX"])).unwrap();
    assert_eq!(m.from, Addr { name: "OpenRouter".into(), email: "hello@openrouter.example".into() });
    assert_eq!(m.via, Some(Addr { name: "Company".into(), email: "company@kugie.app".into() }));
    assert_eq!(m.reply_to.as_deref(), Some("company@kugie.app"), "a reply still goes to the group, as in Gmail");
}

#[test]
fn group_mail_without_original_headers_keeps_the_name_from_via() {
    let bytes = b"From: \"'Ayu Pratiwi' via Design\" <design@lumen.example>\r\nTo: design@lumen.example\r\nSubject: Review\r\nX-Original-Sender: ayu@lumen.example\r\nX-Google-Group-Id: 9\r\nList-Post: <https://groups.google.com/a/lumen.example/group/design/post>, <mailto:design@lumen.example>\r\nContent-Type: text/plain\r\n\r\nHi\r\n";
    let m = mime::parse("you@lumen.example", &[], &raw(bytes, &["INBOX"])).unwrap();
    assert_eq!(m.from, Addr { name: "Ayu Pratiwi".into(), email: "ayu@lumen.example".into() });
    assert_eq!(m.via.unwrap().email, "design@lumen.example");
}

#[test]
fn newsletters_with_list_id_are_not_groups() {
    let bytes = b"From: Weekly <news@weekly.example>\r\nTo: you@kugie.app\r\nSubject: Issue\r\nList-Id: Weekly <weekly.example>\r\nContent-Type: text/plain\r\n\r\nHi\r\n";
    let m = mime::parse("you@kugie.app", &[], &raw(bytes, &["INBOX"])).unwrap();
    assert_eq!(m.via, None);
    assert_eq!(m.from.email, "news@weekly.example");
}

#[test]
fn aliases_and_plus_addresses_are_the_address_mail_came_in_on() {
    let aliases = vec!["you@kugie.app".to_string(), "hello@kugie.app".to_string()];
    let to_alias = b"From: Ayu <ayu@lumen.example>\r\nTo: hello@kugie.app\r\nSubject: Hi\r\nContent-Type: text/plain\r\n\r\nHi\r\n";
    let m = mime::parse("you@kugie.app", &aliases, &raw(to_alias, &["INBOX"])).unwrap();
    assert_eq!(m.via.unwrap().email, "hello@kugie.app");
    let plus = b"From: Shop <orders@shop.example>\r\nTo: you+shop@kugie.app\r\nSubject: Hi\r\nContent-Type: text/plain\r\n\r\nHi\r\n";
    let m = mime::parse("you@kugie.app", &[], &raw(plus, &["INBOX"])).unwrap();
    assert_eq!(m.via.unwrap().email, "you+shop@kugie.app");
    let direct = b"From: Ayu <ayu@lumen.example>\r\nTo: you@kugie.app, hello@kugie.app\r\nSubject: Hi\r\nContent-Type: text/plain\r\n\r\nHi\r\n";
    assert_eq!(mime::parse("you@kugie.app", &aliases, &raw(direct, &["INBOX"])).unwrap().via, None, "mail to you directly has no chip");
    let bcc = b"From: Ayu <ayu@lumen.example>\r\nTo: bima@lumen.example\r\nDelivered-To: you@kugie.app\r\nSubject: Hi\r\nContent-Type: text/plain\r\n\r\nHi\r\n";
    assert_eq!(mime::parse("you@kugie.app", &aliases, &raw(bcc, &["INBOX"])).unwrap().via, None, "a Bcc to you is not an alias");
}
