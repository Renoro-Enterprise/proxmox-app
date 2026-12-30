//! Spricht mit der Schnittstelle von Proxmox. Die Oberfläche kann nur die Befehle in dieser Datei auslösen.

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use reqwest::{
    header::{HeaderValue, AUTHORIZATION},
    Method, StatusCode,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

use crate::{
    address,
    settings::{Login, Settings},
    trust::Trust,
};

#[derive(Clone)]
pub struct Server {
    http: reqwest::Client,
    trust: Arc<Trust>,
    auth: HeaderValue,
    login: Login,
}

/// Ein Container fährt oft erst nach einer Minute herunter, eine VM nach bis zu drei.
const TASK_SECONDS: u32 = 240;

impl Server {
    pub fn new(login: Login) -> Result<Self, String> {
        let valid = login.token_id.split_once('!').is_some_and(|(user, name)| user.contains('@') && !name.is_empty());
        if !valid {
            return Err("Die Token-ID sieht so aus: benutzer@pam!name".into());
        }
        let mut auth = HeaderValue::from_str(&format!("PVEAPIToken={}={}", login.token_id, login.secret)).map_err(|_| "Token-ID oder Secret enthält ungültige Zeichen.")?;
        auth.set_sensitive(true);
        let trust = Trust::new(login.fingerprint.clone());
        // Weiterleitungen folgt die App nicht, sonst könnte das Token bei einem anderen Server landen.
        let http = reqwest::Client::builder()
            .use_preconfigured_tls(trust.config())
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(20))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self { http, trust, auth, login })
    }

    async fn call(&self, method: Method, parts: &[&str]) -> Result<Value, String> {
        let url = address::api(&self.login.server, parts)?;
        let reply = self.http.request(method, url).header(AUTHORIZATION, self.auth.clone()).send().await.map_err(|e| {
            if self.trust.refused().is_some() {
                "Das Zertifikat des Servers hat sich geändert. Trenne die Verbindung und verbinde dich neu, wenn du das erwartest.".into()
            } else if e.is_timeout() {
                "Der Server antwortet nicht.".to_string()
            } else {
                "Der Server ist nicht erreichbar.".into()
            }
        })?;
        let status = reply.status();
        let text = reply.text().await.map_err(|_| "Die Antwort des Servers brach ab.")?;
        let mut data: Value = serde_json::from_str(&text).unwrap_or_default();
        match status {
            StatusCode::OK if data.get("data").is_some() => Ok(data["data"].take()),
            StatusCode::OK => Err("Unter dieser Adresse antwortet kein Proxmox.".into()),
            StatusCode::UNAUTHORIZED => Err("Proxmox lehnt das Token ab. Prüfe Token-ID und Secret.".into()),
            StatusCode::FORBIDDEN => Err("Dem Token fehlt dafür die Berechtigung in Proxmox.".into()),
            _ => Err(match data["message"].as_str() {
                Some(message) => format!("Proxmox meldet: {}", message.trim()),
                None => format!("Proxmox meldet Fehler {}.", status.as_u16()),
            }),
        }
    }

    async fn power(&self, order: &Order) -> Result<(), String> {
        let task = self.call(Method::POST, &["nodes", &order.node, order.kind.path(), &order.vmid.to_string(), "status", order.action.path()]).await?;
        let task = task.as_str().ok_or("Proxmox hat den Auftrag nicht bestätigt.")?;
        for _ in 0..TASK_SECONDS {
            let state = self.call(Method::GET, &["nodes", &order.node, "tasks", task, "status"]).await?;
            if state["status"] == "stopped" {
                let result = state["exitstatus"].as_str().unwrap_or("unbekannt");
                // Warnungen heißen: Es hat geklappt, im Protokoll steht aber etwas.
                return if result == "OK" || result.starts_with("WARNINGS") { Ok(()) } else { Err(format!("Proxmox meldet: {result}")) };
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
        Err("Der Auftrag läuft in Proxmox noch. Sieh dort im Protokoll nach.".into())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind { Qemu, Lxc }

impl Kind {
    fn path(&self) -> &'static str {
        match self { Kind::Qemu => "qemu", Kind::Lxc => "lxc" }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action { Start, Shutdown, Reboot, Stop }

impl Action {
    fn path(&self) -> &'static str {
        match self { Action::Start => "start", Action::Shutdown => "shutdown", Action::Reboot => "reboot", Action::Stop => "stop" }
    }
}

#[derive(Deserialize)]
pub struct Order {
    node: String,
    kind: Kind,
    vmid: u32,
    action: Action,
}

/// Die aktive Verbindung, höchstens eine.
pub struct Session(Mutex<Option<Server>>);

impl Session {
    pub fn restore(settings: &Settings) -> Self {
        Self(Mutex::new(settings.load().and_then(|login| Server::new(login).ok())))
    }

    fn server(&self) -> Result<Server, String> {
        self.0.lock().unwrap().clone().ok_or_else(|| "Es ist kein Server verbunden.".into())
    }
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase", tag = "state")]
pub enum Outcome {
    Connected { server: String },
    /// Das Zertifikat ist unbekannt. Es wurde noch kein Token gesendet.
    Untrusted { fingerprint: String },
}

async fn open(login: Login) -> Result<(Outcome, Option<Server>), String> {
    let server = Server::new(login)?;
    match server.call(Method::GET, &["version"]).await {
        Ok(_) => Ok((Outcome::Connected { server: server.login.server.clone() }, Some(server))),
        Err(error) => match server.trust.refused() {
            Some(fingerprint) => Ok((Outcome::Untrusted { fingerprint }, None)),
            None => Err(error),
        },
    }
}

/// Speichert die Anmeldung erst, wenn Proxmox sie angenommen hat.
#[tauri::command]
pub async fn connect(session: State<'_, Session>, settings: State<'_, Settings>, address: String, token_id: String, secret: String, fingerprint: Option<String>) -> Result<Outcome, String> {
    let login = Login { server: address::server(&address)?, token_id: token_id.trim().into(), secret: secret.trim().into(), fingerprint };
    let (outcome, server) = open(login).await?;
    if let Some(server) = server {
        settings.save(&server.login)?;
        *session.0.lock().unwrap() = Some(server);
    }
    Ok(outcome)
}

#[tauri::command]
pub fn connected(session: State<'_, Session>) -> Option<String> {
    session.server().ok().map(|server| server.login.server)
}

#[tauri::command]
pub fn disconnect(session: State<'_, Session>, settings: State<'_, Settings>) -> Result<(), String> {
    settings.clear()?;
    *session.0.lock().unwrap() = None;
    Ok(())
}

#[tauri::command]
pub async fn resources(session: State<'_, Session>) -> Result<Value, String> {
    session.server()?.call(Method::GET, &["cluster", "resources"]).await
}

/// Kehrt erst zurück, wenn Proxmox den Auftrag beendet hat.
#[tauri::command]
pub async fn power(session: State<'_, Session>, order: Order) -> Result<(), String> {
    session.server()?.power(&order).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::trust::{fingerprint, provider};
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpListener,
    };
    use tokio_rustls::{rustls, TlsAcceptor};

    type Log = Arc<Mutex<Vec<String>>>;

    /// Ein nachgestelltes Proxmox mit selbst ausgestelltem Zertifikat.
    async fn fake(exit: &'static str) -> (Login, String, Log) {
        let made = rcgen::generate_simple_self_signed(vec!["localhost".into()]).unwrap();
        let cert = made.cert.der().clone();
        let print = fingerprint(&cert);
        let key = rustls::pki_types::PrivatePkcs8KeyDer::from(made.signing_key.serialize_der());
        let config = rustls::ServerConfig::builder_with_provider(provider())
            .with_safe_default_protocol_versions().unwrap()
            .with_no_client_auth()
            .with_single_cert(vec![cert], key.into()).unwrap();
        let acceptor = TlsAcceptor::from(Arc::new(config));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("https://localhost:{}", listener.local_addr().unwrap().port());
        let log = Log::default();
        let written = log.clone();
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let Ok(mut stream) = acceptor.accept(stream).await else { continue };
                let mut buffer = vec![0; 8192];
                let Ok(size) = stream.read(&mut buffer).await else { continue };
                let request = String::from_utf8_lossy(&buffer[..size]).into_owned();
                let line = request.lines().next().unwrap_or_default().to_string();
                let (status, body) = if !request.contains("PVEAPIToken=a@pam!app=richtig") {
                    ("401 Unauthorized", String::new())
                } else if line.contains("/tasks/") {
                    ("200 OK", format!(r#"{{"data":{{"status":"stopped","exitstatus":"{exit}"}}}}"#))
                } else if line.starts_with("POST") {
                    ("200 OK", r#"{"data":"UPID:pve:0001:qmstart:100:a@pam!app:"}"#.into())
                } else {
                    ("200 OK", r#"{"data":{"version":"9.1"}}"#.into())
                };
                written.lock().unwrap().push(line);
                let _ = stream.write_all(format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes()).await;
                let _ = stream.shutdown().await;
            }
        });
        (Login { server: address, token_id: "a@pam!app".into(), secret: "richtig".into(), fingerprint: None }, print, log)
    }

    fn order(action: Action) -> Order {
        Order { node: "pve".into(), kind: Kind::Qemu, vmid: 100, action }
    }

    #[tokio::test]
    async fn unknown_certificate_is_shown_before_the_token_is_sent() {
        let (login, print, log) = fake("OK").await;
        assert_eq!(open(login.clone()).await.unwrap().0, Outcome::Untrusted { fingerprint: print.clone() });
        assert!(log.lock().unwrap().is_empty(), "Vor der Zustimmung darf keine Anfrage ankommen");

        let wrong = Login { fingerprint: Some("AA:BB".into()), ..login.clone() };
        assert_eq!(open(wrong).await.unwrap().0, Outcome::Untrusted { fingerprint: print.clone() });
        assert!(log.lock().unwrap().is_empty());

        let trusted = Login { fingerprint: Some(print), ..login };
        assert!(matches!(open(trusted).await.unwrap().0, Outcome::Connected { .. }));
        assert_eq!(log.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn wrong_secret_is_refused() {
        let (login, print, _) = fake("OK").await;
        let error = open(Login { secret: "falsch".into(), fingerprint: Some(print), ..login }).await.err().unwrap();
        assert!(error.contains("lehnt das Token ab"), "{error}");
    }

    #[tokio::test]
    async fn power_waits_for_the_task_and_reports_its_failure() {
        let (login, print, log) = fake("OK").await;
        Server::new(Login { fingerprint: Some(print), ..login }).unwrap().power(&order(Action::Start)).await.unwrap();
        assert!(log.lock().unwrap()[0].starts_with("POST /api2/json/nodes/pve/qemu/100/status/start "));
        assert!(log.lock().unwrap()[1].starts_with("GET /api2/json/nodes/pve/tasks/UPID:pve:0001:qmstart:100:a@pam!app:/status "));

        let (login, print, _) = fake("start failed").await;
        let error = Server::new(Login { fingerprint: Some(print), ..login }).unwrap().power(&order(Action::Stop)).await.unwrap_err();
        assert_eq!(error, "Proxmox meldet: start failed");
    }

    #[test]
    fn token_id_needs_user_realm_and_name() {
        let login = |id: &str| Login { server: "https://pve:8006".into(), token_id: id.into(), secret: "x".into(), fingerprint: None };
        assert!(Server::new(login("root@pam!app")).is_ok());
        for bad in ["root", "root@pam", "root!app", "root@pam!", "root@pam!a\nb"] {
            assert!(Server::new(login(bad)).is_err(), "{bad}");
        }
    }
}
