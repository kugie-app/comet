use comet_ai::{Client, Error, Message, Options, Prices, Provider, ProviderKind};
use serde_json::json;
use wiremock::matchers::{body_partial_json, header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

fn provider(server: &MockServer, kind: ProviderKind) -> Provider {
    Provider {
        kind,
        base_url: format!("{}/api/v1", server.uri()),
        model: "typesafe/jev-1.13".into(),
        api_key: "sk-test".into(),
    }
}

#[tokio::test]
async fn openrouter_calls_ask_for_the_cost_and_report_it() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/api/v1/chat/completions"))
        .and(header("authorization", "Bearer sk-test"))
        .and(body_partial_json(
            json!({ "model": "typesafe/jev-1.13", "usage": { "include": true } }),
        ))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "model": "typesafe/jev-1.13",
            "choices": [{ "message": { "content": "Sounds good." } }],
            "usage": { "prompt_tokens": 40, "completion_tokens": 3, "cost": 0.0000017 }
        })))
        .expect(1)
        .mount(&server)
        .await;
    let c = Client::new(
        reqwest::Client::new(),
        provider(&server, ProviderKind::OpenRouter),
    );
    let out = c
        .complete(&[Message::user("hi")], Options::default())
        .await
        .unwrap();
    assert_eq!(out.text, "Sounds good.");
    assert_eq!(out.cost(&Prices::default()), 0.0000017);
}

#[tokio::test]
async fn custom_providers_are_priced_from_settings() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/api/v1/chat/completions"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "choices": [{ "message": { "content": "ok" } }],
            "usage": { "prompt_tokens": 1_000_000, "completion_tokens": 0 }
        })))
        .mount(&server)
        .await;
    let c = Client::new(
        reqwest::Client::new(),
        provider(&server, ProviderKind::Custom),
    );
    let out = c
        .complete(&[Message::user("hi")], Options::default())
        .await
        .unwrap();
    assert_eq!(out.model, "typesafe/jev-1.13");
    assert!(
        (out.cost(&Prices {
            input_per_m: 0.5,
            output_per_m: 0.0
        }) - 0.5)
            .abs()
            < 1e-9
    );
}

#[tokio::test]
async fn a_bad_key_is_an_auth_error_with_the_providers_words() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(401).set_body_json(
            json!({ "error": { "message": "No auth credentials found", "code": 401 } }),
        ))
        .mount(&server)
        .await;
    let c = Client::new(
        reqwest::Client::new(),
        provider(&server, ProviderKind::OpenRouter),
    );
    let err = c
        .complete(&[Message::user("hi")], Options::default())
        .await
        .unwrap_err();
    assert!(err.is_auth());
    assert!(err.to_string().contains("No auth credentials found"));
}

#[tokio::test]
async fn errors_inside_a_200_are_still_errors() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({ "error": { "message": "Model is overloaded" } })),
        )
        .mount(&server)
        .await;
    let c = Client::new(
        reqwest::Client::new(),
        provider(&server, ProviderKind::OpenRouter),
    );
    assert!(matches!(
        c.complete(&[Message::user("hi")], Options::default()).await,
        Err(Error::Http { .. })
    ));
}
