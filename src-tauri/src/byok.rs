use folio_core::{Result, ViewerError};
use serde::{Deserialize, Serialize};

#[cfg(feature = "byok")]
const KEYCHAIN_SERVICE: &str = "app.folioviewer.mac.byok";

#[cfg_attr(not(feature = "byok"), allow(dead_code))]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokRequest {
    pub provider: String,
    pub base_url: String,
    pub model: String,
    pub prompt: String,
    pub context: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokResponse {
    pub text: String,
    pub model: String,
    pub context_chars: usize,
}

#[tauri::command]
pub fn byok_available() -> bool {
    cfg!(feature = "byok")
}

#[tauri::command]
pub fn byok_set_key(provider: String, api_key: String) -> Result<()> {
    #[cfg(all(feature = "byok", target_os = "macos"))]
    {
        if provider.trim().is_empty() || api_key.trim().is_empty() {
            return Err(ViewerError::Parse("Provider and API key cannot be empty".into()));
        }
        security_framework::passwords::set_generic_password(
            KEYCHAIN_SERVICE,
            provider.trim(),
            api_key.trim().as_bytes(),
        )
        .map_err(|e| ViewerError::Parse(format!("Keychain save failed: {e}")))?;
        Ok(())
    }
    #[cfg(not(all(feature = "byok", target_os = "macos")))]
    {
        let _ = (provider, api_key);
        Err(ViewerError::UnsupportedFormat(
            "BYOK is disabled in this offline build".into(),
        ))
    }
}

#[tauri::command]
pub fn byok_has_key(provider: String) -> bool {
    #[cfg(all(feature = "byok", target_os = "macos"))]
    {
        security_framework::passwords::get_generic_password(KEYCHAIN_SERVICE, provider.trim()).is_ok()
    }
    #[cfg(not(all(feature = "byok", target_os = "macos")))]
    {
        let _ = provider;
        false
    }
}

#[tauri::command]
pub fn byok_delete_key(provider: String) -> Result<()> {
    #[cfg(all(feature = "byok", target_os = "macos"))]
    {
        let _ = security_framework::passwords::delete_generic_password(
            KEYCHAIN_SERVICE,
            provider.trim(),
        );
        Ok(())
    }
    #[cfg(not(all(feature = "byok", target_os = "macos")))]
    {
        let _ = provider;
        Err(ViewerError::UnsupportedFormat(
            "BYOK is disabled in this offline build".into(),
        ))
    }
}

#[cfg(feature = "byok")]
fn validate_endpoint_url(base_url: &str) -> Result<String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    let lower = trimmed.to_ascii_lowercase();
    let is_https = lower.starts_with("https://");
    let is_loopback_http = lower.starts_with("http://localhost")
        || lower.starts_with("http://127.0.0.1")
        || lower.starts_with("http://[::1]");
    if !is_https && !is_loopback_http {
        return Err(ViewerError::SecurityViolation(
            "BYOK endpoints must use HTTPS (or HTTP only for localhost loopback)".into(),
        ));
    }
    Ok(format!("{trimmed}/chat/completions"))
}

#[tauri::command]
pub async fn byok_complete(req: ByokRequest) -> Result<ByokResponse> {
    #[cfg(feature = "byok")]
    {
        let endpoint = validate_endpoint_url(&req.base_url)?;
        if req.context.len() > 24_000 {
            return Err(ViewerError::LimitExceeded(
                "AI context exceeds 24,000 byte limit; select a smaller section".into(),
            ));
        }

        let api_key = {
            #[cfg(target_os = "macos")]
            {
                security_framework::passwords::get_generic_password(
                    KEYCHAIN_SERVICE,
                    req.provider.trim(),
                )
                .ok()
                .and_then(|b| String::from_utf8(b).ok())
            }
            #[cfg(not(target_os = "macos"))]
            {
                None::<String>
            }
        };

        let is_local = endpoint.starts_with("http://localhost")
            || endpoint.starts_with("http://127.0.0.1")
            || endpoint.starts_with("http://[::1]");

        if !is_local && api_key.is_none() {
            return Err(ViewerError::SecurityViolation(format!(
                "No API key stored in macOS Keychain for provider '{}'",
                req.provider
            )));
        }

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(60))
            .build()
            .map_err(|e| ViewerError::Parse(format!("HTTP client error: {e}")))?;

        let body = serde_json::json!({
            "model": req.model,
            "messages": [
                {
                    "role": "system",
                    "content": "You are a concise assistant embedded in Folio. Answer strictly from the provided document context."
                },
                {
                    "role": "user",
                    "content": format!("Context:\n{}\n\nRequest:\n{}", req.context, req.prompt)
                }
            ]
        });

        let mut http = client.post(&endpoint).json(&body);
        if let Some(key) = api_key {
            http = http.bearer_auth(key);
        }

        let resp = http
            .send()
            .await
            .map_err(|e| ViewerError::Parse(format!("BYOK request failed: {e}")))?;

        let status = resp.status();
        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| ViewerError::Parse(format!("Invalid BYOK JSON response: {e}")))?;

        if !status.is_success() {
            let msg = json
                .pointer("/error/message")
                .and_then(|v| v.as_str())
                .unwrap_or("Provider returned error status");
            return Err(ViewerError::Parse(format!("{status}: {msg}")));
        }

        let text = json
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        Ok(ByokResponse {
            text,
            model: req.model,
            context_chars: req.context.len(),
        })
    }
    #[cfg(not(feature = "byok"))]
    {
        let _ = req;
        Err(ViewerError::UnsupportedFormat(
            "BYOK is disabled in this offline MAS build".into(),
        ))
    }
}
