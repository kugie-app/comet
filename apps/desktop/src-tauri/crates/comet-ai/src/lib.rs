//! A small OpenAI-compatible chat client, and the prompts Comet sends through it.
//!
//! Comet only speaks the `/chat/completions` shape, so any compatible provider works. Two presets
//! ship: OpenRouter (the default, running `typesafe/jev-1.13`) and a custom base URL. OpenRouter
//! reports what a call cost when asked to; anything else is priced from the configured rates.

pub mod prompts;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const OPENROUTER_BASE: &str = "https://openrouter.ai/api/v1";
pub const DEFAULT_MODEL: &str = "typesafe/jev-1.13";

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
        let mut req = self
            .http
            .post(&url)
            .bearer_auth(&self.provider.api_key)
            .json(&body);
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
        parse_completion(&value, &self.provider.model)
    }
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
    fn prices_the_call_when_the_provider_does_not() {
        let p = Prices {
            input_per_m: 1.0,
            output_per_m: 4.0,
        };
        assert!((p.cost(500_000, 250_000) - 1.5).abs() < 1e-9);
    }
}
