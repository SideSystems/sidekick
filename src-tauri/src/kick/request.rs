//! What the frontend may ask for: one described request.

use reqwest::Method;
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Api {
    Official,
    Web,
    #[serde(rename = "webapp")]
    WebApp,
    Search,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "UPPERCASE")]
pub enum HttpMethod {
    Get,
    Post,
    Patch,
    Put,
    Delete,
}

impl From<HttpMethod> for Method {
    fn from(method: HttpMethod) -> Self {
        match method {
            HttpMethod::Get => Method::GET,
            HttpMethod::Post => Method::POST,
            HttpMethod::Patch => Method::PATCH,
            HttpMethod::Put => Method::PUT,
            HttpMethod::Delete => Method::DELETE,
        }
    }
}

/// `auto`: user token when signed in, otherwise an app token (public data).
/// `user`: fail with `unauthorized` unless signed in (e.g. sending chat).
#[derive(Deserialize, Clone, Copy, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AuthMode {
    #[default]
    Auto,
    User,
}

#[derive(Deserialize)]
pub struct KickRequest {
    pub(super) api: Api,
    pub(super) method: HttpMethod,
    pub(super) path: String,
    #[serde(default)]
    pub(super) query: Vec<(String, String)>,
    pub(super) body: Option<Value>,
    #[serde(default)]
    pub(super) auth: AuthMode,
}
