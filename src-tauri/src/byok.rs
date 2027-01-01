use serde::Serialize;

#[tauri::command]
pub fn byok_available() -> bool {
    cfg!(feature = "byok")
}

#[derive(Default, Serialize)]
pub struct OllamaStatus {
    available: bool,
    models: Vec<String>,
}

#[cfg(feature = "byok")]
fn client(timeout: std::time::Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(timeout)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not initialize the model connection.".into())
}

#[cfg(feature = "byok")]
async fn probe_ollama(base: &str) -> Result<OllamaStatus, String> {
    #[derive(serde::Deserialize)]
    struct Model {
        name: String,
    }
    #[derive(serde::Deserialize)]
    struct Tags {
        models: Vec<Model>,
    }

    let request = client(std::time::Duration::from_millis(1500))?.get(format!("{base}/api/tags"));
    if let Ok(response) = request.send().await
        && response.status().is_success()
        && let Ok(tags) = response.json::<Tags>().await
    {
        return Ok(OllamaStatus {
            available: true,
            models: tags.models.into_iter().map(|model| model.name).collect(),
        });
    }
    Ok(OllamaStatus::default())
}

#[tauri::command]
pub async fn detect_ollama() -> Result<OllamaStatus, String> {
    #[cfg(feature = "byok")]
    {
        probe_ollama("http://127.0.0.1:11434").await
    }
    #[cfg(not(feature = "byok"))]
    {
        Ok(OllamaStatus::default())
    }
}

#[cfg(feature = "byok")]
fn validate_endpoint_url(base: &str) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(base.trim()).map_err(|_| "Invalid endpoint URL.")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || (local && url.scheme() == "http"))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Use an HTTPS base URL without credentials or query parameters. HTTP is allowed on loopback only.".into());
    }
    let path = url.path().trim_end_matches('/');
    let target = if path.is_empty() {
        "/v1/chat/completions".to_owned()
    } else if path.ends_with("/chat/completions") {
        path.to_owned()
    } else {
        format!("{path}/chat/completions")
    };
    url.set_path(&target);
    Ok(url)
}

#[tauri::command]
pub async fn chat_with_endpoint(
    endpoint_url: String,
    model: String,
    system_prompt: String,
    user_prompt: String,
    use_keychain: bool,
) -> Result<String, String> {
    #[cfg(not(feature = "byok"))]
    {
        let _ = (
            endpoint_url,
            model,
            system_prompt,
            user_prompt,
            use_keychain,
        );
        Err("Model connections are disabled in this build.".into())
    }
    #[cfg(feature = "byok")]
    {
        let url = validate_endpoint_url(&endpoint_url)?;
        if model.trim().is_empty() || user_prompt.trim().is_empty() {
            return Err("Enter a model name and question.".into());
        }
        if user_prompt.len() + system_prompt.len() > 24_000 {
            return Err("Shorten the question and try again.".into());
        }
        let mut request =
            client(std::time::Duration::from_secs(60))?
                .post(url)
                .json(&serde_json::json!({
                    "model": model.trim(),
                    "stream": false,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt}
                    ]
                }));
        let key = if use_keychain {
            let key = crate::commands::read_chat_key()?.ok_or("No API key stored in Keychain.")?;
            request = request.bearer_auth(&key);
            Some(key)
        } else {
            None
        };
        let response = request
            .send()
            .await
            .map_err(|_| "Could not reach the model. Check the endpoint URL.")?;
        if !response.status().is_success() {
            return Err(format!(
                "Model request failed (HTTP {}).",
                response.status().as_u16()
            ));
        }
        // Never forward arbitrary provider errors or reflected authorization values to the webview.
        let body: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid model response.")?;
        let answer = body
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .ok_or("The model returned no answer.")?;
        if key.is_some_and(|secret| answer.contains(&secret)) {
            return Err("The model returned sensitive data.".into());
        }
        Ok(answer.to_owned())
    }
}

#[cfg(all(test, feature = "byok"))]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    #[test]
    fn endpoint_checks_the_host_and_keeps_compatible_base_paths() {
        for bad in [
            "http://localhost.invalid",
            "http://127.0.0.1.invalid",
            "http://localhost@other.invalid",
            "https://name@other.invalid",
            "file:///tmp",
            "https://example.org/?version=1",
        ] {
            assert!(validate_endpoint_url(bad).is_err());
        }
        for (url, path) in [
            ("http://[::1]:11434", "/v1/chat/completions"),
            ("https://example.org/api/v1/", "/api/v1/chat/completions"),
            (
                "https://example.org/v1/chat/completions",
                "/v1/chat/completions",
            ),
        ] {
            assert_eq!(validate_endpoint_url(url).unwrap().path(), path);
        }
    }

    fn fixture(response: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let worker = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0; 4096];
            let mut request = String::new();
            loop {
                let n = stream.read(&mut buf).unwrap();
                if n == 0 {
                    break;
                }
                request.push_str(std::str::from_utf8(&buf[..n]).unwrap());
                if request.contains("\r\n\r\n")
                    && (request.starts_with("GET") || request.ends_with('}'))
                {
                    break;
                }
            }
            stream.write_all(response.as_bytes()).unwrap();
            request
        });
        (base, worker)
    }

    #[test]
    fn chat_posts_grounded_messages_without_implicit_credentials() {
        let (base, server) = fixture(
            "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{\"choices\":[{\"message\":{\"content\":\"Result [1]\"}}]}",
        );
        let answer = tauri::async_runtime::block_on(chat_with_endpoint(
            base,
            "model".into(),
            "ground".into(),
            "ask".into(),
            false,
        ))
        .unwrap();
        assert_eq!(answer, "Result [1]");
        let request = server.join().unwrap();
        assert!(request.starts_with("POST /v1/chat/completions "));
        assert!(!request.to_lowercase().contains("authorization:"));
        let body: serde_json::Value =
            serde_json::from_str(request.split_once("\r\n\r\n").unwrap().1).unwrap();
        assert_eq!(body["messages"][0]["content"], "ground");
        assert_eq!(body["messages"][1]["content"], "ask");
        assert_eq!(body["model"], "model");
    }

    #[test]
    fn model_probe_parses_names_and_refuses_redirects() {
        let (base, server) = fixture(
            "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{\"models\":[{\"name\":\"local\"}]}",
        );
        let status = tauri::async_runtime::block_on(probe_ollama(&base)).unwrap();
        assert!(status.available);
        assert_eq!(status.models, ["local"]);
        assert!(server.join().unwrap().starts_with("GET /api/tags "));
        let (base, server) = fixture(
            "HTTP/1.1 307 Temporary Redirect\r\nLocation: /other\r\nConnection: close\r\n\r\n",
        );
        let error = tauri::async_runtime::block_on(chat_with_endpoint(
            base,
            "model".into(),
            "system".into(),
            "ask".into(),
            false,
        ))
        .unwrap_err();
        assert!(error.contains("307"));
        server.join().unwrap();
    }
}
