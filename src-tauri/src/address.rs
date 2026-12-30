use tauri::Url;

/// Aus dem, was jemand eintippt, wird die Adresse des Servers. Immer verschlüsselt, ohne Portangabe gilt 8006.
pub fn server(text: &str) -> Result<String, String> {
    let bad = || "Das ist keine gültige Adresse. Beispiel: 192.168.178.10".to_string();
    let text = text.trim();
    let rest = match text.split_once("://") {
        Some(("https", rest)) => rest,
        Some(_) => return Err("Die Adresse muss mit https:// beginnen.".into()),
        None => text,
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if host.is_empty() || host.contains('@') {
        return Err(bad());
    }
    // Url lässt :443 weg, deshalb zählt hier, ob ein Port dasteht.
    let has_port = host.rsplit(']').next().unwrap_or_default().contains(':');
    let full = if has_port { format!("https://{host}") } else { format!("https://{host}:8006") };
    let url = Url::parse(&full).map_err(|_| bad())?;
    let origin = url.origin().ascii_serialization();
    // Die Adresse läuft mehrmals hier durch. Ohne das :443 hinge beim nächsten Mal 8006 daran.
    Ok(if url.port().is_none() { format!("{origin}:443") } else { origin })
}

/// Baut die Adresse eines Aufrufs. Jeder Teil wird maskiert und kann den Pfad nicht verlassen.
pub fn api(server: &str, parts: &[&str]) -> Result<Url, String> {
    let bad = || "Ungültige Anfrage".to_string();
    if parts.iter().any(|part| matches!(*part, "" | "." | "..")) {
        return Err(bad());
    }
    let mut url = Url::parse(server).map_err(|_| bad())?;
    url.path_segments_mut().map_err(|_| bad())?.extend(["api2", "json"]).extend(parts);
    Ok(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typed_addresses_become_servers() {
        for (typed, expected) in [
            ("192.168.178.10", "https://192.168.178.10:8006"),
            (" pve.local ", "https://pve.local:8006"),
            ("https://pve.local:8006/#v1:0:18", "https://pve.local:8006"),
            ("https://pve.example.com:443", "https://pve.example.com:443"),
            ("prox.example.com:443", "https://prox.example.com:443"),
            ("[fd00::1]", "https://[fd00::1]:8006"),
            ("[fd00::1]:9000", "https://[fd00::1]:9000"),
        ] {
            assert_eq!(server(typed).unwrap(), expected, "{typed}");
            assert_eq!(server(expected).unwrap(), expected, "zweiter Durchlauf: {typed}");
        }
    }

    #[test]
    fn token_never_travels_unencrypted() {
        for bad in ["http://192.168.178.10:8006", "file:///etc/passwd", "ftp://pve.local", "", "https://", "a@b", "pve local"] {
            assert!(server(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn requests_stay_inside_the_api() {
        let own = "https://pve.local:8006";
        assert_eq!(api(own, &["cluster", "resources"]).unwrap().as_str(), "https://pve.local:8006/api2/json/cluster/resources");
        assert_eq!(api(own, &["nodes", "a/../b?x#y"]).unwrap().path(), "/api2/json/nodes/a%2F..%2Fb%3Fx%23y");
        assert!(api(own, &["nodes", ".."]).is_err());
    }
}
