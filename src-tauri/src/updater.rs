use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    /// One of: "available", "up_to_date", "offline", "error", "unavailable".
    pub status: String,
    pub current_version: String,
    pub available_version: Option<String>,
    pub body: Option<String>,
    pub date: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallResult {
    pub status: String,
    pub version: Option<String>,
    pub message: String,
}

#[cfg(feature = "oss")]
fn parse_semver_tuple(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim().trim_start_matches('v');
    let core = trimmed.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

#[cfg(feature = "oss")]
fn is_strictly_newer(current: &str, candidate: &str) -> bool {
    match (parse_semver_tuple(current), parse_semver_tuple(candidate)) {
        (Some(cur), Some(cand)) => cand > cur,
        _ => false,
    }
}

#[cfg(feature = "oss")]
fn classify_updater_error(err: &str) -> (&'static str, String) {
    let lower = err.to_ascii_lowercase();
    if lower.contains("dns")
        || lower.contains("offline")
        || lower.contains("connect")
        || lower.contains("timed out")
        || lower.contains("timeout")
        || lower.contains("network")
        || lower.contains("failed to lookup")
        || lower.contains("could not resolve")
        || lower.contains("status: 404")
        || lower.contains("404 not found")
        || lower.contains("error sending request")
    {
        if lower.contains("404") {
            return (
                "up_to_date",
                "You are up to date. No update feed is published for this build yet.".to_string(),
            );
        }
        return (
            "offline",
            "Could not reach GitHub to check for updates. Check your connection and try again."
                .to_string(),
        );
    }
    if lower.contains("signature") || lower.contains("pubkey") || lower.contains("minisign") {
        return (
            "error",
            "Update rejected because its signature could not be verified.".to_string(),
        );
    }
    if lower.contains("missing") || lower.contains("deserialize") || lower.contains("invalid") {
        return (
            "error",
            "Update feed metadata was incomplete or invalid. Try again later.".to_string(),
        );
    }
    (
        "error",
        "Unable to check for updates right now. Please try again later.".to_string(),
    )
}

#[tauri::command]
pub fn updater_available() -> bool {
    cfg!(feature = "oss")
}

#[tauri::command]
pub async fn check_for_updates(app: tauri::AppHandle) -> UpdateCheckResult {
    let current_version = app.package_info().version.to_string();

    #[cfg(not(feature = "oss"))]
    {
        let _ = app;
        return UpdateCheckResult {
            status: "unavailable".to_string(),
            current_version,
            available_version: None,
            body: None,
            date: None,
            message: "Updates are managed by the Mac App Store.".to_string(),
        };
    }

    #[cfg(feature = "oss")]
    {
        use tauri_plugin_updater::UpdaterExt;

        let updater = match app.updater() {
            Ok(u) => u,
            Err(err) => {
                let (status, message) = classify_updater_error(&err.to_string());
                return UpdateCheckResult {
                    status: status.to_string(),
                    current_version,
                    available_version: None,
                    body: None,
                    date: None,
                    message,
                };
            }
        };

        match updater.check().await {
            Ok(Some(update)) => {
                if !is_strictly_newer(&current_version, &update.version) {
                    return UpdateCheckResult {
                        status: "up_to_date".to_string(),
                        current_version: current_version.clone(),
                        available_version: None,
                        body: None,
                        date: None,
                        message: format!("Folio v{current_version} is up to date."),
                    };
                }
                let date = update.date.map(|d| d.to_string());
                let available_version = update.version.clone();
                UpdateCheckResult {
                    status: "available".to_string(),
                    current_version,
                    available_version: Some(available_version.clone()),
                    body: update.body,
                    date,
                    message: format!("Folio v{available_version} is available."),
                }
            }
            Ok(None) => UpdateCheckResult {
                status: "up_to_date".to_string(),
                current_version: current_version.clone(),
                available_version: None,
                body: None,
                date: None,
                message: format!("Folio v{current_version} is up to date."),
            },
            Err(err) => {
                let (status, message) = classify_updater_error(&err.to_string());
                UpdateCheckResult {
                    status: status.to_string(),
                    current_version,
                    available_version: None,
                    body: None,
                    date: None,
                    message,
                }
            }
        }
    }
}

#[tauri::command]
pub async fn install_update(app: tauri::AppHandle) -> UpdateInstallResult {
    #[cfg(not(feature = "oss"))]
    {
        let _ = app;
        return UpdateInstallResult {
            status: "unavailable".to_string(),
            version: None,
            message: "Updates are managed by the Mac App Store.".to_string(),
        };
    }

    #[cfg(feature = "oss")]
    {
        use tauri_plugin_updater::UpdaterExt;

        let current_version = app.package_info().version.to_string();
        let updater = match app.updater() {
            Ok(u) => u,
            Err(err) => {
                let (status, message) = classify_updater_error(&err.to_string());
                return UpdateInstallResult {
                    status: status.to_string(),
                    version: None,
                    message,
                };
            }
        };

        let update = match updater.check().await {
            Ok(Some(u)) => u,
            Ok(None) => {
                return UpdateInstallResult {
                    status: "up_to_date".to_string(),
                    version: None,
                    message: format!("Folio v{current_version} is up to date."),
                };
            }
            Err(err) => {
                let (status, message) = classify_updater_error(&err.to_string());
                return UpdateInstallResult {
                    status: status.to_string(),
                    version: None,
                    message,
                };
            }
        };

        if !is_strictly_newer(&current_version, &update.version) {
            return UpdateInstallResult {
                status: "error".to_string(),
                version: None,
                message: "Refused to install an older or equal version.".to_string(),
            };
        }

        let target_version = update.version.clone();
        match update.download_and_install(|_, _| {}, || {}).await {
            Ok(()) => {
                app.restart();
            }
            Err(err) => {
                let (status, message) = classify_updater_error(&err.to_string());
                UpdateInstallResult {
                    status: status.to_string(),
                    version: Some(target_version),
                    message,
                }
            }
        }
    }
}

#[cfg(all(test, feature = "oss"))]
mod tests {
    use super::*;

    #[test]
    fn rejects_downgrades_and_equal_versions() {
        assert!(is_strictly_newer("0.3.2", "0.3.3"));
        assert!(is_strictly_newer("0.3.3", "v0.4.0"));
        assert!(!is_strictly_newer("0.3.3", "0.3.3"));
        assert!(!is_strictly_newer("0.3.3", "0.3.2"));
        assert!(!is_strictly_newer("0.3.3", "invalid"));
    }

    #[test]
    fn classifies_offline_and_signature_errors_calmly() {
        let (s1, m1) = classify_updater_error("error sending request: failed to lookup address");
        assert_eq!(s1, "offline");
        assert!(!m1.contains('\u{2014}'));

        let (s2, m2) = classify_updater_error("Invalid minisign signature");
        assert_eq!(s2, "error");
        assert!(m2.to_ascii_lowercase().contains("signature"));

        let (s3, _) = classify_updater_error("HTTP status: 404 Not Found");
        assert_eq!(s3, "up_to_date");
    }
}
