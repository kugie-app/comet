//! A small AI client, and the prompts Comet sends through it.
//!
//! Two kinds of model are used. Sorting runs on a decisions model by default (OpenRouter's
//! `typesafe/jev-1.13`): it answers typed choices through `/alpha/decisions` and writes no prose.
//! Writing and summaries need a chat model on the OpenAI-compatible `/chat/completions`. A
//! custom base URL can serve either. OpenRouter reports what a call cost; anything else is priced
//! from the configured rates.

pub mod prompts;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;

pub const OPENROUTER_BASE: &str = "https://openrouter.ai/api/v1";
/// Sorts mail. A decisions model: typed answers only, no prose.
pub const DEFAULT_MODEL: &str = "typesafe/jev-1.13";
/// Writes and summarises. Any chat model works.
pub const DEFAULT_CHAT_MODEL: &str = "anthropic/claude-haiku-5.5";

/// Models known to answer only through the decisions endpoint. Others that do are found when the
/// chat endpoint refuses them.
pub fn is_decisions_model(model: &str) -> bool {
    let m = model.trim_start_matches('~');
    [
        "typesafe/jev",
        "cloudflare/clef",
        "inception/mercury-decide",
        "liquid/d1",
    ]
    .iter()
    .any(|p| m.starts_with(p))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProviderKind {
    OpenRouter,
    Custom,
}

/// Where requests go and with which key.
#[derive(Debug, Clone)]
pub struct Provider {
    pub kind: ProviderKind,
    pub base_url: String,
    pub model: String,
    pub api_key: String,
}

impl Provider {
    pub fn openrouter(api_key: impl Into<String>, model: impl Into<String>) -> Self {
        Provider {
            kind: ProviderKind::OpenRouter,
            base_url: OPENROUTER_BASE.into(),
            model: model.into(),
            api_key: api_key.into(),
        }
    }
}

/// Dollars per million tokens, used when the provider does not report a call's cost.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prices {
    pub input_per_m: f64,
    pub output_per_m: f64,
}

impl Default for Prices {
    /// OpenRouter's listed price for typesafe/jev-1.13.
    fn default() -> Self {
        Prices {
            input_per_m: 0.042,
            output_per_m: 0.0,
        }
    }
}

impl Prices {
    pub fn cost(&self, input_tokens: i64, output_tokens: i64) -> f64 {
        (input_tokens as f64 * self.input_per_m + output_tokens as f64 * self.output_per_m)
            / 1_000_000.0
    }
}

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("The provider refused the key: {0}")]
    Unauthorized(String),
    #[error("The provider is rate limiting requests. Try again in a minute.")]
    RateLimited,
    #[error("The provider answered {status}: {message}")]
    Http { status: u16, message: String },
    #[error("Couldn't reach the provider: {0}")]
    Network(String),
    #[error("The provider's answer didn't make sense: {0}")]
    BadResponse(String),
}

impl Error {
    pub fn is_auth(&self) -> bool {
        matches!(self, Error::Unauthorized(_))
    }

    /// The chat endpoint turned the model away because it only answers decisions.
    pub fn wants_decisions(&self) -> bool {
        matches!(self, Error::Http { status: 400, message } if message.contains("decisions"))
    }
}

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Message {
    pub role: String,
    pub content: String,
}

impl Message {
    pub fn system(content: impl Into<String>) -> Self {
        Message {
            role: "system".into(),
            content: content.into(),
        }
    }
    pub fn user(content: impl Into<String>) -> Self {
        Message {
            role: "user".into(),
            content: content.into(),
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Options {
    pub max_tokens: u32,
    pub temperature: f32,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            max_tokens: 800,
            temperature: 0.2,
        }
    }
}

/// One finished call: the text and what it used.
#[derive(Debug, Clone, PartialEq)]
pub struct Completion {
    pub text: String,
    pub model: String,
    pub input_tokens: i64,
    pub output_tokens: i64,
    /// What the provider says the call cost, when it says.
    pub reported_cost: Option<f64>,
}

impl Completion {
    pub fn cost(&self, prices: &Prices) -> f64 {
        self.reported_cost
            .unwrap_or_else(|| prices.cost(self.input_tokens, self.output_tokens))
    }
}

pub struct Client {
    http: reqwest::Client,
    provider: Provider,
}

impl Client {
    pub fn new(http: reqwest::Client, provider: Provider) -> Self {
        Client { http, provider }
    }

    pub fn provider(&self) -> &Provider {
        &self.provider
    }

    pub async fn complete(&self, messages: &[Message], opts: Options) -> Result<Completion> {
        let url = format!(
            "{}/chat/completions",
            self.provider.base_url.trim_end_matches('/')
        );
        let mut body = json!({
            "model": self.provider.model,
            "messages": messages,
            "max_tokens": opts.max_tokens,
            "temperature": opts.temperature,
        });
        if self.provider.kind == ProviderKind::OpenRouter {
            body["usage"] = json!({ "include": true });
        }
        let value = self.post(&url, &body).await?;
        parse_completion(&value, &self.provider.model)
    }

    /// Asks a decisions model to pick one option per question. Questions it refuses or skips are
    /// left out of the answer.
    pub async fn decide(
        &self,
        state: &Value,
        questions: &[Question],
    ) -> Result<(HashMap<String, String>, Completion)> {
        let qs: serde_json::Map<String, Value> = questions
            .iter()
            .map(|q| {
                (
                    q.key.clone(),
                    json!({
                        "type": "choice",
                        "instructions": q.instructions,
                        "criteria": q.options.iter().cloned().collect::<serde_json::Map<_, _>>(),
                    }),
                )
            })
            .collect();
        let body = json!({ "model": self.provider.model, "state": state, "questions": qs });
        let value = self
            .post(&decisions_url(&self.provider.base_url), &body)
            .await?;
        Ok(parse_decisions(&value, questions, &self.provider.model))
    }

    async fn post(&self, url: &str, body: &Value) -> Result<Value> {
        let mut req = self
            .http
            .post(url)
            .bearer_auth(&self.provider.api_key)
            .json(body);
        if self.provider.kind == ProviderKind::OpenRouter {
            req = req.header("X-Title", "Comet");
        }
        let res = req
            .send()
            .await
            .map_err(|e| Error::Network(e.to_string()))?;
        let status = res.status().as_u16();
        let text = res
            .text()
            .await
            .map_err(|e| Error::Network(e.to_string()))?;
        let value: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        if !(200..300).contains(&status) {
            let message = error_message(&value).unwrap_or_else(|| truncate(&text, 200));
            return Err(match status {
                401 | 403 => Error::Unauthorized(message),
                429 => Error::RateLimited,
                _ => Error::Http { status, message },
            });
        }
        // OpenRouter can answer 200 with an error body.
        if let Some(message) = error_message(&value) {
            return Err(Error::Http { status, message });
        }
        Ok(value)
    }
}

/// One choice question: a key, what to decide, and the options with what each means.
#[derive(Debug, Clone, PartialEq)]
pub struct Question {
    pub key: String,
    pub instructions: String,
    pub options: Vec<(String, Value)>,
}

/// `https://openrouter.ai/api/v1` → `https://openrouter.ai/api/alpha/decisions`.
pub fn decisions_url(base: &str) -> String {
    let base = base.trim_end_matches('/');
    let root = base.strip_suffix("/v1").unwrap_or(base);
    format!("{root}/alpha/decisions")
}

fn parse_decisions(
    v: &Value,
    questions: &[Question],
    fallback_model: &str,
) -> (HashMap<String, String>, Completion) {
    let mut out = HashMap::new();
    for q in questions {
        let a = &v["answers"][&q.key];
        // A refusal, a missing answer or an unknown option means "not answered".
        if a["type"] != "choice" {
            continue;
        }
        if let Some(c) = a["choice"].as_str() {
            if q.options.iter().any(|(k, _)| k == c) {
                out.insert(q.key.clone(), c.to_string());
            }
        }
    }
    let usage = &v["usage"];
    let c = Completion {
        text: String::new(),
        model: v["model"].as_str().unwrap_or(fallback_model).to_string(),
        input_tokens: usage["input_tokens"].as_i64().unwrap_or(0),
        output_tokens: usage["output_tokens"].as_i64().unwrap_or(0),
        reported_cost: usage["cost"].as_f64(),
    };
    (out, c)
}

fn error_message(v: &Value) -> Option<String> {
    let e = v.get("error")?;
    Some(
        e.get("message")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| e.to_string()),
    )
}

fn truncate(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        s.to_string()
    } else {
        s.chars().take(n).collect::<String>() + "…"
    }
}

fn parse_completion(v: &Value, fallback_model: &str) -> Result<Completion> {
    let text = v["choices"][0]["message"]["content"]
        .as_str()
        .ok_or_else(|| Error::BadResponse("no message in the answer".into()))?
        .trim()
        .to_string();
    let usage = &v["usage"];
    Ok(Completion {
        text,
        model: v["model"].as_str().unwrap_or(fallback_model).to_string(),
        input_tokens: usage["prompt_tokens"].as_i64().unwrap_or(0),
        output_tokens: usage["completion_tokens"].as_i64().unwrap_or(0),
        reported_cost: usage["cost"].as_f64(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_usage_and_openrouter_cost() {
        let v = json!({
            "model": "typesafe/jev-1.13",
            "choices": [{ "message": { "role": "assistant", "content": " hi " } }],
            "usage": { "prompt_tokens": 120, "completion_tokens": 8, "cost": 0.000005 }
        });
        let c = parse_completion(&v, "x").unwrap();
        assert_eq!(c.text, "hi");
        assert_eq!((c.input_tokens, c.output_tokens), (120, 8));
        assert_eq!(c.cost(&Prices::default()), 0.000005);
    }

    #[test]
    fn finds_the_decisions_endpoint_next_to_the_chat_one() {
        assert_eq!(
            decisions_url("https://openrouter.ai/api/v1/"),
            "https://openrouter.ai/api/alpha/decisions"
        );
        assert_eq!(
            decisions_url("http://localhost:9/x"),
            "http://localhost:9/x/alpha/decisions"
        );
        assert!(is_decisions_model("~typesafe/jev-latest"));
        assert!(!is_decisions_model(DEFAULT_CHAT_MODEL));
    }

    #[test]
    fn reads_choices_and_skips_refusals() {
        let q = |k: &str| Question {
            key: k.into(),
            instructions: "Where?".into(),
            options: vec![
                ("person".into(), json!("a human")),
                ("updates".into(), json!("ads")),
            ],
        };
        let v = json!({
            "model": "typesafe/jev-1.13",
            "answers": {
                "e1": { "type": "choice", "choice": "person", "confidence": 0.9 },
                "e2": { "type": "refusal" },
                "e3": { "type": "choice", "choice": "spam" }
            },
            "usage": { "input_tokens": 300, "output_tokens": 0, "cost": 0.0000126 }
        });
        let (got, c) = parse_decisions(&v, &[q("e1"), q("e2"), q("e3"), q("e4")], "x");
        assert_eq!(got.len(), 1);
        assert_eq!(got["e1"], "person");
        assert_eq!((c.input_tokens, c.reported_cost), (300, Some(0.0000126)));
    }

    #[test]
    fn prices_the_call_when_the_provider_does_not() {
        let p = Prices {
            input_per_m: 1.0,
            output_per_m: 4.0,
        };
        assert!((p.cost(500_000, 250_000) - 1.5).abs() < 1e-9);
    }
}
