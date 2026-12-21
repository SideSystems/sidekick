use serde::Serialize;

/// Errors crossing the IPC boundary. Serialized as `{ kind, ...fields }` so the
/// frontend can branch on `kind` without parsing messages.
#[derive(Debug, thiserror::Error, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AppError {
    #[error("network error: {message}")]
    Network { message: String },
    #[error("unauthorized")]
    Unauthorized,
    #[error("rate limited")]
    RateLimited { retry_after_secs: Option<u64> },
    #[error("unexpected HTTP status {status}{}", .detail.as_deref().map(|d| format!(": {d}")).unwrap_or_default())]
    Http {
        status: u16,
        /// What Kick said about it (its `message`), when the body had something readable.
        #[serde(skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
    },
    #[error("invalid response: {message}")]
    InvalidResponse { message: String },
    #[error("invalid request: {message}")]
    InvalidRequest { message: String },
    #[error("Kick app credentials are not configured")]
    NotConfigured,
    /// The kick.com website session is missing or expired; the user must sign in on kick.com.
    #[error("kick.com sign-in required")]
    WebSessionRequired,
    #[error("sign-in was cancelled")]
    AuthCancelled,
    #[error("sign-in timed out")]
    AuthTimeout,
    #[error("sign-in failed: {message}")]
    AuthFailed { message: String },
    #[error("secure storage error: {message}")]
    Storage { message: String },
}

pub type AppResult<T> = Result<T, AppError>;

impl From<reqwest::Error> for AppError {
    fn from(error: reqwest::Error) -> Self {
        // `reqwest` keeps the real reason (DNS, TLS, proxy, refused…) in the source chain.
        let mut causes = String::new();
        let mut source = std::error::Error::source(&error);
        while let Some(cause) = source {
            causes.push_str(": ");
            causes.push_str(&cause.to_string());
            source = cause.source();
        }
        AppError::Network { message: format!("{}{causes}", error.without_url()) }
    }
}

impl From<keyring::Error> for AppError {
    fn from(error: keyring::Error) -> Self {
        // On Linux the usual failure is no Secret Service running (or a locked one), which
        // `keyring` reports as a bare platform error; say what the user can do about it.
        #[cfg(target_os = "linux")]
        if matches!(error, keyring::Error::PlatformFailure(_) | keyring::Error::NoStorageAccess(_)) {
            return AppError::Storage {
                message: format!("{error} (is a Secret Service such as GNOME Keyring or KWallet running and unlocked?)"),
            };
        }
        AppError::Storage { message: error.to_string() }
    }
}

impl AppError {
    pub fn invalid_request(message: impl Into<String>) -> Self {
        AppError::InvalidRequest { message: message.into() }
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn storage_error_names_the_secret_service() {
        let error: AppError = keyring::Error::PlatformFailure("no secret service".into()).into();
        assert!(error.to_string().contains("Secret Service"));
    }
}
