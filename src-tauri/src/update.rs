//! Fragt den Update-Server nach neuen Versionen. Seine Adresse steht fest in tauri.conf.json
//! und hat nichts mit dem Proxmox-Server zu tun, den der Benutzer einstellt.

use std::{sync::OnceLock, time::Duration};

use serde::Serialize;
use serde_json::Value;
use tauri::AppHandle;

#[derive(Debug, PartialEq, Serialize)]
pub struct Update {
    version: String,
    changes: String,
}

fn newer(offered: &str, installed: &str) -> bool {
    let parts = |version: &str| version.split('.').map(|n| n.parse().unwrap_or(0)).collect::<Vec<u32>>();
    parts(offered) > parts(installed)
}

/// Nur gesetzt, wenn die angebotene Version neuer ist als die installierte.
fn read(feed: &Value, installed: &str) -> Option<Update> {
    let version = feed["version"].as_str().filter(|v| newer(v, installed))?;
    Some(Update { version: version.into(), changes: feed["notes"].as_str().unwrap_or_default().into() })
}

async fn feed(app: &AppHandle) -> Result<Value, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    let client = CLIENT.get_or_init(|| reqwest::Client::builder().timeout(Duration::from_secs(20)).build().expect("TLS ist eingebaut"));
    let url = app.config().plugins.0["updater"]["endpoints"][0].as_str().ok_or("Die Adresse des Update-Servers fehlt.")?;
    let reply = client.get(url).send().await.and_then(|r| r.error_for_status()).map_err(|_| "Der Update-Server ist nicht erreichbar.")?;
    reply.json().await.map_err(|_| "Der Update-Server antwortet mit etwas Unlesbarem.".into())
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<Update>, String> {
    Ok(read(&feed(&app).await?, &app.package_info().version.to_string()))
}

/// Installiert nur Pakete, deren Signatur zum Schlüssel in tauri.conf.json passt.
#[cfg(windows)]
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?.ok_or("Es gibt keine neue Version.")?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| format!("Das Update ist fehlgeschlagen: {e}"))
}

/// Android lädt die APK im Browser und fragt vor der Installation. Die Signatur prüft das System.
#[cfg(not(windows))]
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let feed = feed(&app).await?;
    read(&feed, &app.package_info().version.to_string()).ok_or("Es gibt keine neue Version.")?;
    let url = feed["android"]["url"].as_str().filter(|url| url.starts_with("https://")).ok_or("Die Adresse der neuen Version fehlt.")?;
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn versions_compare_as_numbers() {
        assert!(newer("0.10.0", "0.9.3"));
        assert!(!newer("0.1.0", "0.1.0"));
        assert!(!newer("0.1.9", "0.2.0"));
    }

    #[test]
    fn only_a_newer_version_is_offered() {
        let feed = json!({ "version": "0.2.0", "notes": "- Neu" });
        assert_eq!(read(&feed, "0.1.0"), Some(Update { version: "0.2.0".into(), changes: "- Neu".into() }));
        assert_eq!(read(&feed, "0.2.0"), None);
        assert_eq!(read(&json!({}), "0.1.0"), None);
    }
}
