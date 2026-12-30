//! Spricht mit der Schnittstelle von Proxmox. Die Oberfläche kann nur die Befehle in dieser Datei auslösen.

use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use reqwest::{
    header::COOKIE,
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

/// Ticket und Schutz gegen fremde Anfragen, beide von Proxmox ausgestellt.
struct Auth {
    ticket: String,
    csrf: String,
    /// Leer nach einem Neustart: Dann wird das gespeicherte Ticket zuerst erneuert.
    renewed: Option<Instant>,
}

#[derive(Clone)]
pub struct Server {
    http: reqwest::Client,
    trust: Arc<Trust>,
    auth: Arc<Mutex<Auth>>,
    login: Login,
}

/// Ein Container fährt oft erst nach einer Minute herunter, eine VM nach bis zu drei.
const TASK_SECONDS: u32 = 240;
/// Proxmox-Tickets gelten zwei Stunden.
const RENEW_AFTER: Duration = Duration::from_secs(3600);
pub const EXPIRED: &str = "Die Sitzung ist abgelaufen. Bitte neu anmelden.";

impl Server {
    pub fn new(login: Login) -> Result<Self, String> {
        let trust = Trust::new(login.fingerprint.clone());
        // Weiterleitungen folgt die App nicht, sonst könnte das Passwort bei einem anderen Server landen.
        let http = reqwest::Client::builder()
            .use_preconfigured_tls(trust.config())
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(20))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| e.to_string())?;
        let auth = Auth { ticket: login.ticket.clone(), csrf: String::new(), renewed: None };
        Ok(Self { http, trust, auth: Arc::new(Mutex::new(auth)), login })
    }

    async fn call(&self, method: Method, parts: &[&str], form: Option<&[(&str, &str)]>) -> Result<Value, String> {
        let mut url = address::api(&self.login.server, parts)?;
        // Bei der Anmeldung selbst darf kein altes Ticket mitgehen.
        let signing_in = parts == ["access", "ticket"];
        // Lesen und Löschen tragen ihre Angaben in der Adresse, alles andere als Formular.
        let in_url = method == Method::GET || method == Method::DELETE;
        if let Some(form) = form.filter(|_| in_url) {
            url.query_pairs_mut().extend_pairs(form);
        }
        let mut request = self.http.request(method.clone(), url);
        {
            let auth = self.auth.lock().unwrap();
            if !auth.ticket.is_empty() && !signing_in {
                request = request.header(COOKIE, format!("PVEAuthCookie={}", auth.ticket));
                if method != Method::GET {
                    request = request.header("CSRFPreventionToken", &auth.csrf);
                }
            }
        }
        if let Some(form) = form.filter(|_| !in_url) {
            request = request.form(form);
        }
        let reply = request.send().await.map_err(|e| {
            if self.trust.refused().is_some() {
                "Das Zertifikat des Servers hat sich geändert. Melde dich ab und verbinde dich neu, wenn du das erwartest.".into()
            } else if e.is_timeout() {
                "Der Server antwortet nicht. Ist er eingeschaltet und von diesem Gerät aus erreichbar?".to_string()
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
            StatusCode::UNAUTHORIZED if signing_in => Err("Anmeldung fehlgeschlagen. Prüfe Benutzername, Passwort und Realm.".into()),
            StatusCode::UNAUTHORIZED => Err(EXPIRED.into()),
            // Proxmox nennt den Pfad und das fehlende Recht, etwa "Permission check failed (/access, User.Modify)".
            StatusCode::FORBIDDEN => Err(match data["message"].as_str().and_then(|m| m.get(m.find('(')? + 1..m.rfind(')')?)) {
                Some(missing) => format!("Deinem Benutzer fehlt dafür die Berechtigung in Proxmox: {missing}"),
                None => "Deinem Benutzer fehlt dafür die Berechtigung in Proxmox.".into(),
            }),
            // Cloudflare meldet so, dass dahinter niemand antwortet.
            _ if (520..=524).contains(&status.as_u16()) => Err(format!("Cloudflare erreicht den Server nicht (Fehler {}). Ist er eingeschaltet?", status.as_u16())),
            _ => Err(match data["message"].as_str() {
                Some(message) => {
                    // Bei falschen Angaben steht erst in "errors", welches Feld gemeint ist.
                    let fields: String = data["errors"].as_object().into_iter().flatten().map(|(field, why)| format!(" {field}: {}", why.as_str().unwrap_or_default().trim())).collect();
                    format!("Proxmox meldet: {}{fields}", message.trim())
                }
                None => format!("Proxmox meldet Fehler {}.", status.as_u16()),
            }),
        }
    }

    pub fn address(&self) -> &str {
        &self.login.server
    }

    pub fn cookie(&self) -> String {
        format!("PVEAuthCookie={}", self.auth.lock().unwrap().ticket)
    }

    pub fn tls(&self) -> rustls::ClientConfig {
        self.trust.config()
    }

    pub async fn post(&self, parts: &[&str], form: &[(&str, &str)]) -> Result<Value, String> {
        self.call(Method::POST, parts, (!form.is_empty()).then_some(form)).await
    }

    async fn get(&self, parts: &[&str]) -> Result<Value, String> {
        self.call(Method::GET, parts, None).await
    }

    /// Holt ein Ticket. Gibt bei Zwei-Faktor-Anmeldung die Aufgabe zurück, die noch zu lösen ist.
    async fn ticket(&self, password: &str, challenge: Option<&str>) -> Result<Option<String>, String> {
        let mut form = vec![("username", self.login.user.as_str()), ("password", password)];
        if let Some(challenge) = challenge {
            form.push(("tfa-challenge", challenge));
        }
        let data = self.call(Method::POST, &["access", "ticket"], Some(&form)).await?;
        let ticket = data["ticket"].as_str().ok_or("Proxmox hat kein Ticket ausgestellt.")?;
        if ticket.starts_with("PVE:!tfa!") {
            return Ok(Some(ticket.into()));
        }
        let csrf = data["CSRFPreventionToken"].as_str().unwrap_or_default().into();
        *self.auth.lock().unwrap() = Auth { ticket: ticket.into(), csrf, renewed: Some(Instant::now()) };
        Ok(None)
    }

    /// Das alte Ticket dient als Passwort für das neue. Gibt true zurück, wenn es eins gab.
    async fn renew(&self) -> Result<bool, String> {
        let old = {
            let auth = self.auth.lock().unwrap();
            if auth.renewed.is_some_and(|at| at.elapsed() < RENEW_AFTER) {
                return Ok(false);
            }
            auth.ticket.clone()
        };
        match self.ticket(&old, None).await {
            Ok(None) => Ok(true),
            Ok(Some(_)) => Err(EXPIRED.into()),
            Err(e) if e.starts_with("Anmeldung fehlgeschlagen") => Err(EXPIRED.into()),
            Err(e) => Err(e),
        }
    }

    /// Die Anmeldung, wie sie gespeichert wird.
    fn saved(&self) -> Login {
        Login { ticket: self.auth.lock().unwrap().ticket.clone(), ..self.login.clone() }
    }

    async fn power(&self, order: &Order) -> Result<(), String> {
        let task = self.call(Method::POST, &["nodes", &order.node, order.kind.path(), &order.vmid.to_string(), "status", order.action.path()], None).await?;
        let task = task.as_str().ok_or("Proxmox hat den Auftrag nicht bestätigt.")?;
        self.wait(&order.node, task).await
    }

    async fn wait(&self, node: &str, task: &str) -> Result<(), String> {
        for _ in 0..TASK_SECONDS {
            let state = self.get(&["nodes", node, "tasks", task, "status"]).await?;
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
        Self(Mutex::new(settings.load().filter(|login| !login.ticket.is_empty()).and_then(|login| Server::new(login).ok())))
    }

    pub fn server(&self) -> Result<Server, String> {
        self.0.lock().unwrap().clone().ok_or_else(|| EXPIRED.into())
    }

    /// Abgemeldet: Das Ticket wird gelöscht, Adresse, Benutzer und Zertifikat bleiben.
    fn end(&self, settings: &Settings) -> Result<(), String> {
        let server = self.0.lock().unwrap().take();
        match server.map(|server| server.login).or_else(|| settings.load()) {
            Some(login) => settings.save(&Login { ticket: String::new(), ..login }),
            None => Ok(()),
        }
    }

    /// Ein abgelaufenes Ticket meldet die App ab.
    fn check<T>(&self, settings: &Settings, result: Result<T, String>) -> Result<T, String> {
        if matches!(&result, Err(e) if e == EXPIRED) {
            self.end(settings)?;
        }
        result
    }
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase", tag = "state")]
pub enum Probe {
    Ready { server: String, realms: Value },
    /// Das Zertifikat ist unbekannt. Es wurde noch nichts Geheimes gesendet.
    Untrusted { fingerprint: String },
}

async fn look(server: String, fingerprint: Option<String>) -> Result<Probe, String> {
    let connection = Server::new(Login { server: server.clone(), user: String::new(), ticket: String::new(), fingerprint })?;
    match connection.get(&["access", "domains"]).await {
        Ok(realms) => Ok(Probe::Ready { server, realms }),
        Err(error) => connection.trust.refused().map(|fingerprint| Probe::Untrusted { fingerprint }).ok_or(error),
    }
}

/// Prüft die Adresse und holt die Liste der Realms, noch ohne Anmeldung.
#[tauri::command]
pub async fn probe(address: String, fingerprint: Option<String>) -> Result<Probe, String> {
    look(address::server(&address)?, fingerprint).await
}

#[derive(Deserialize)]
pub struct Credentials {
    address: String,
    fingerprint: Option<String>,
    username: String,
    realm: String,
    /// Das Passwort, oder bei der zweiten Stufe der Code aus der Authenticator-App.
    password: String,
    challenge: Option<String>,
}

async fn open(given: Credentials) -> Result<(Option<String>, Server), String> {
    let username = given.username.trim();
    if username.is_empty() || username.contains('@') || given.realm.is_empty() {
        return Err("Gib den Benutzernamen ohne Realm ein und wähle den Realm aus.".into());
    }
    let server = Server::new(Login { server: address::server(&given.address)?, user: format!("{username}@{}", given.realm), ticket: String::new(), fingerprint: given.fingerprint })?;
    let password = match given.challenge {
        Some(_) => format!("totp:{}", given.password.trim()),
        None => given.password,
    };
    let next = server.ticket(&password, given.challenge.as_deref()).await?;
    Ok((next, server))
}

/// Gibt die Aufgabe für den zweiten Faktor zurück, oder nichts, wenn die Anmeldung fertig ist.
#[tauri::command]
pub async fn login(session: State<'_, Session>, settings: State<'_, Settings>, credentials: Credentials) -> Result<Option<String>, String> {
    let (challenge, server) = open(credentials).await?;
    if challenge.is_none() {
        settings.save(&server.saved())?;
        *session.0.lock().unwrap() = Some(server);
    }
    Ok(challenge)
}

#[derive(Serialize)]
pub struct Saved {
    server: String,
    user: String,
    fingerprint: Option<String>,
    connected: bool,
}

#[tauri::command]
pub fn saved(session: State<'_, Session>, settings: State<'_, Settings>) -> Option<Saved> {
    let connected = session.server().is_ok();
    settings.load().map(|login| Saved { server: login.server, user: login.user, fingerprint: login.fingerprint, connected })
}

#[tauri::command]
pub fn logout(session: State<'_, Session>, settings: State<'_, Settings>) -> Result<(), String> {
    session.end(&settings)
}

#[derive(Serialize)]
pub struct Overview {
    resources: Value,
    tasks: Value,
}

#[tauri::command]
pub async fn overview(session: State<'_, Session>, settings: State<'_, Settings>) -> Result<Overview, String> {
    let server = session.server()?;
    if session.check(&settings, server.renew().await)? {
        settings.save(&server.saved())?;
    }
    let resources = session.check(&settings, server.get(&["cluster", "resources"]).await)?;
    // Ohne Protokoll ist die Übersicht immer noch brauchbar.
    let tasks = server.get(&["cluster", "tasks"]).await.unwrap_or_default();
    Ok(Overview { resources, tasks })
}

#[derive(Deserialize)]
pub struct Request {
    method: String,
    /// Die Teile des Pfads einzeln, jeder wird für sich maskiert.
    path: Vec<String>,
    #[serde(default)]
    params: Vec<(String, String)>,
    /// Auf die Aufgabe warten, die Proxmox dafür startet.
    #[serde(default)]
    wait: bool,
}

impl Request {
    async fn send(&self, server: &Server) -> Result<Value, String> {
        let method = match self.method.as_str() {
            "GET" => Method::GET,
            "POST" => Method::POST,
            "PUT" => Method::PUT,
            "DELETE" => Method::DELETE,
            _ => return Err("Ungültige Anfrage".into()),
        };
        let parts: Vec<&str> = self.path.iter().map(String::as_str).collect();
        // Tickets und der zweite Faktor bleiben dem Rust-Teil vorbehalten.
        if !matches!(parts[..], ["nodes" | "cluster" | "storage", ..] | ["access", "users" | "groups" | "roles" | "acl" | "domains" | "password", ..]) {
            return Err("Ungültige Anfrage".into());
        }
        let form: Vec<(&str, &str)> = self.params.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
        let data = server.call(method, &parts, (!form.is_empty()).then_some(&form[..])).await?;
        if let (true, Some(task)) = (self.wait, data.as_str().filter(|d| d.starts_with("UPID:"))) {
            let node = task.split(':').nth(1).unwrap_or_default();
            server.wait(node, task).await?;
        }
        Ok(data)
    }
}

#[tauri::command]
pub async fn api(session: State<'_, Session>, settings: State<'_, Settings>, request: Request) -> Result<Value, String> {
    let server = session.server()?;
    session.check(&settings, request.send(&server).await)
}

/// Kehrt erst zurück, wenn Proxmox den Auftrag beendet hat.
#[tauri::command]
pub async fn power(session: State<'_, Session>, settings: State<'_, Settings>, order: Order) -> Result<(), String> {
    let server = session.server()?;
    session.check(&settings, server.power(&order).await)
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

    /// Ein nachgestelltes Proxmox mit selbst ausgestelltem Zertifikat. Benutzer "zwei" braucht einen Code.
    async fn fake(exit: &'static str) -> (String, String, Log) {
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
                let mut raw = Vec::new();
                let mut buffer = [0; 4096];
                // Kopf und Formular können in zwei Stücken ankommen.
                while let Ok(size @ 1..) = stream.read(&mut buffer).await {
                    raw.extend_from_slice(&buffer[..size]);
                    let text = String::from_utf8_lossy(&raw).to_lowercase();
                    let Some(end) = text.find("\r\n\r\n") else { continue };
                    let length = text.lines().find_map(|l| l.strip_prefix("content-length:")).and_then(|v| v.trim().parse::<usize>().ok()).unwrap_or(0);
                    if raw.len() >= end + 4 + length { break; }
                }
                let request = String::from_utf8_lossy(&raw).into_owned();
                let line = request.lines().next().unwrap_or_default().to_string();
                let body = request.split("\r\n\r\n").nth(1).unwrap_or_default();
                let cookie = request.to_lowercase().contains("cookie: pveauthcookie=pve:ticket");
                let ok = |data: &str| ("200 OK", format!(r#"{{"data":{data}}}"#));
                let ticket = || ok(r#"{"ticket":"PVE:ticket","CSRFPreventionToken":"csrf1"}"#);
                let no = || ("401 Unauthorized", String::new());
                let (status, reply) = if line.contains("/access/domains") {
                    ok(r#"[{"realm":"pam"}]"#)
                } else if line.contains("/access/ticket") {
                    if body.contains("username=zwei%40pam") {
                        if body.contains("password=totp%3A123456") && body.contains("tfa-challenge=") { ticket() }
                        else if body.contains("password=richtig") { ok(r#"{"ticket":"PVE:!tfa!abc","NeedTFA":1}"#) }
                        else { no() }
                    } else if body.contains("password=richtig") || body.contains("password=PVE%3Aticket") { ticket() } else { no() }
                } else if !cookie {
                    no()
                } else if line.starts_with("POST") {
                    if request.to_lowercase().contains("csrfpreventiontoken: csrf1") { ok(r#""UPID:pve:1:qmstart:100:a@pam:""#) } else { no() }
                } else if line.contains("/verboten") {
                    ("403 Forbidden", r#"{"data":null,"message":"Permission check failed (/access, Sys.Audit)\n"}"#.into())
                } else if line.contains("/falsch") {
                    ("400 Bad Request", r#"{"data":null,"message":"Parameter verification failed.\n","errors":{"roleid":"too short\n"}}"#.into())
                } else if line.contains("/tasks/") {
                    ok(&format!(r#"{{"status":"stopped","exitstatus":"{exit}"}}"#))
                } else {
                    ok("[]")
                };
                written.lock().unwrap().push(line);
                let _ = stream.write_all(format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len()).as_bytes()).await;
                let _ = stream.shutdown().await;
            }
        });
        (address, print, log)
    }

    fn given(address: &str, print: &str, username: &str, password: &str) -> Credentials {
        Credentials { address: address.into(), fingerprint: Some(print.into()), username: username.into(), realm: "pam".into(), password: password.into(), challenge: None }
    }

    fn order() -> Order {
        Order { node: "pve".into(), kind: Kind::Qemu, vmid: 100, action: Action::Start }
    }

    #[tokio::test]
    async fn unknown_certificate_is_shown_before_anything_is_sent() {
        let (address, print, log) = fake("OK").await;
        for pinned in [None, Some("AA:BB".to_string())] {
            assert_eq!(look(address.clone(), pinned).await.unwrap(), Probe::Untrusted { fingerprint: print.clone() });
        }
        assert!(open(given(&address, "AA:BB", "root", "richtig")).await.is_err());
        assert!(log.lock().unwrap().is_empty(), "Ohne passendes Zertifikat darf keine Anfrage ankommen");
        assert!(matches!(look(address, Some(print)).await.unwrap(), Probe::Ready { .. }));
    }

    #[tokio::test]
    async fn password_login_wrong_password_and_second_factor() {
        let (address, print, _) = fake("OK").await;
        assert!(open(given(&address, &print, "root", "falsch")).await.err().unwrap().contains("fehlgeschlagen"));
        assert!(open(given(&address, &print, "root@pam", "richtig")).await.is_err());
        let (next, server) = open(given(&address, &print, "root", "richtig")).await.unwrap();
        assert_eq!(next, None);
        assert_eq!(server.saved().ticket, "PVE:ticket");

        let (next, server) = open(given(&address, &print, "zwei", "richtig")).await.unwrap();
        assert_eq!(next.as_deref(), Some("PVE:!tfa!abc"));
        assert_eq!(server.saved().ticket, "", "Ohne zweiten Faktor wird nichts gemerkt");
        let code = Credentials { challenge: next, ..given(&address, &print, "zwei", " 123456 ") };
        assert_eq!(open(code).await.unwrap().0, None);
    }

    #[tokio::test]
    async fn stored_ticket_is_renewed_once_and_an_old_one_ends_the_session() {
        let (address, print, log) = fake("OK").await;
        let stored = |ticket: &str| Server::new(Login { server: address.clone(), user: "root@pam".into(), ticket: ticket.into(), fingerprint: Some(print.clone()) }).unwrap();
        let server = stored("PVE:ticket");
        assert!(server.renew().await.unwrap());
        assert!(!server.renew().await.unwrap());
        assert_eq!(log.lock().unwrap().len(), 1);
        assert_eq!(stored("PVE:alt").renew().await.unwrap_err(), EXPIRED);
    }

    #[tokio::test]
    async fn general_requests_cannot_reach_tickets() {
        let (address, print, log) = fake("OK").await;
        let (_, server) = open(given(&address, &print, "root", "richtig")).await.unwrap();
        let ask = |method: &str, path: &[&str]| Request { method: method.into(), path: path.iter().map(|p| p.to_string()).collect(), params: vec![("a".into(), "b c".into())], wait: false };
        for (method, path) in [("POST", vec!["access", "ticket"]), ("GET", vec!["access"]), ("GET", vec!["access", "tfa"]), ("POST", vec!["access", "openid", "login"]), ("GET", vec!["access", "users", "..", "ticket"]), ("GET", vec!["nodes", ".."]), ("PATCH", vec!["nodes"]), ("GET", vec![])] {
            assert!(ask(method, &path).send(&server).await.is_err(), "{method} {path:?}");
        }
        assert_eq!(log.lock().unwrap().len(), 1, "Nur die Anmeldung darf angekommen sein");
        ask("GET", &["nodes", "pve", "syslog"]).send(&server).await.unwrap();
        assert!(log.lock().unwrap()[1].starts_with("GET /api2/json/nodes/pve/syslog?a=b+c "));
        ask("GET", &["access", "users", "a/b@pve"]).send(&server).await.unwrap();
        assert!(log.lock().unwrap()[2].starts_with("GET /api2/json/access/users/a%2Fb@pve?"));
        let denied = ask("GET", &["access", "roles", "verboten"]).send(&server).await.unwrap_err();
        assert_eq!(denied, "Deinem Benutzer fehlt dafür die Berechtigung in Proxmox: /access, Sys.Audit");
        let wrong = ask("GET", &["access", "roles", "falsch"]).send(&server).await.unwrap_err();
        assert_eq!(wrong, "Proxmox meldet: Parameter verification failed. roleid: too short");
    }

    #[tokio::test]
    async fn power_sends_the_csrf_token_and_reports_task_failures() {
        let (address, print, log) = fake("OK").await;
        let (_, server) = open(given(&address, &print, "root", "richtig")).await.unwrap();
        server.power(&order()).await.unwrap();
        assert!(log.lock().unwrap()[1].starts_with("POST /api2/json/nodes/pve/qemu/100/status/start "));

        let (address, print, _) = fake("start failed").await;
        let (_, server) = open(given(&address, &print, "root", "richtig")).await.unwrap();
        assert_eq!(server.power(&order()).await.unwrap_err(), "Proxmox meldet: start failed");
    }
}
