//! Die Konsole. Die Oberfläche könnte den WebSocket nicht selbst öffnen: Sie kennt weder das Ticket
//! noch das gemerkte Zertifikat. Deshalb reicht der Rust-Teil die Bytes in beide Richtungen durch.

use std::{sync::Mutex, time::Duration};

use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{
    ipc::{Channel, InvokeResponseBody},
    State,
};
use tokio::{net::TcpStream, sync::mpsc};
use tokio_tungstenite::{
    tungstenite::{client::IntoClientRequest, http::HeaderValue, Message},
    Connector, MaybeTlsStream, WebSocketStream,
};

use crate::{
    address,
    pve::{Server, Session},
};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// Höchstens eine Konsole. Wird der Sender verworfen, endet ihre Verbindung.
#[derive(Default)]
pub struct Console(Mutex<Option<mpsc::UnboundedSender<Vec<u8>>>>);

#[derive(Deserialize)]
pub struct Target {
    node: String,
    /// "qemu", "lxc" oder "node" für die Shell des Knotens.
    kind: String,
    #[serde(default)]
    vmid: u32,
}

impl Target {
    fn path(&self, last: &str) -> Result<Vec<String>, String> {
        let mut path = vec!["nodes".to_string(), self.node.clone()];
        match self.kind.as_str() {
            "qemu" | "lxc" => path.extend([self.kind.clone(), self.vmid.to_string()]),
            "node" => {}
            _ => return Err("Ungültige Anfrage".into()),
        }
        path.push(last.into());
        Ok(path)
    }
}

/// Der einmalige Zugang, den Proxmox für eine Konsole ausstellt.
#[derive(Serialize)]
pub struct Access {
    user: String,
    /// Bei VMs ist das zugleich das VNC-Passwort.
    ticket: String,
    #[serde(skip)]
    port: String,
}

async fn access(server: &Server, target: &Target) -> Result<Access, String> {
    // VMs zeigen ihren Bildschirm, Container und Knoten ein Textterminal.
    let (call, form): (&str, &[(&str, &str)]) = if target.kind == "qemu" { ("vncproxy", &[("websocket", "1")]) } else { ("termproxy", &[]) };
    let path = target.path(call)?;
    let data = server.post(&path.iter().map(String::as_str).collect::<Vec<_>>(), form).await?;
    let text = |value: &Value| value.as_str().map(String::from).or_else(|| value.as_u64().map(|n| n.to_string()));
    match (text(&data["port"]), text(&data["ticket"])) {
        (Some(port), Some(ticket)) => Ok(Access { user: text(&data["user"]).unwrap_or_default(), ticket, port }),
        _ => Err("Proxmox hat keine Konsole bereitgestellt.".into()),
    }
}

async fn connect(server: &Server, target: &Target, access: &Access) -> Result<Socket, String> {
    let path = target.path("vncwebsocket")?;
    let mut url = address::api(server.address(), &path.iter().map(String::as_str).collect::<Vec<_>>())?;
    url.query_pairs_mut().append_pair("port", &access.port).append_pair("vncticket", &access.ticket);
    let mut request = url.as_str().replacen("https://", "wss://", 1).into_client_request().map_err(|e| e.to_string())?;
    let cookie = HeaderValue::from_str(&server.cookie()).map_err(|_| "Ungültige Anmeldung")?;
    request.headers_mut().insert("Cookie", cookie);
    request.headers_mut().insert("Sec-WebSocket-Protocol", HeaderValue::from_static("binary"));
    let tls = Connector::Rustls(server.tls().into());
    let opening = tokio_tungstenite::connect_async_tls_with_config(request, None, true, Some(tls));
    let (mut socket, _) = tokio::time::timeout(Duration::from_secs(20), opening)
        .await
        .map_err(|_| "Die Konsole antwortet nicht.")?
        .map_err(|e| format!("Die Konsole ließ sich nicht öffnen: {e}"))?;
    // Das Terminal meldet sich zuerst an und bestätigt mit "OK".
    if target.kind != "qemu" {
        let line = format!("{}:{}\n", access.user, access.ticket);
        socket.send(Message::binary(line.into_bytes())).await.map_err(|e| e.to_string())?;
    }
    Ok(socket)
}

/// Reicht Bytes durch, bis eine Seite aufhört. Eine leere Nachricht an die Oberfläche heißt: Ende.
async fn relay(mut socket: Socket, mut input: mpsc::UnboundedReceiver<Vec<u8>>, output: impl Fn(Vec<u8>) -> bool, mut skip_ok: bool) {
    loop {
        tokio::select! {
            typed = input.recv() => match typed {
                Some(bytes) => if socket.send(Message::binary(bytes)).await.is_err() { break },
                None => break,
            },
            seen = socket.next() => {
                let mut bytes = match seen {
                    Some(Ok(Message::Binary(bytes))) => bytes.to_vec(),
                    Some(Ok(Message::Text(text))) => text.as_bytes().to_vec(),
                    Some(Ok(Message::Ping(_) | Message::Pong(_) | Message::Frame(_))) => continue,
                    _ => break,
                };
                if skip_ok {
                    skip_ok = false;
                    if bytes.starts_with(b"OK") { bytes.drain(..2); }
                }
                if !bytes.is_empty() && !output(bytes) { break }
            }
        }
    }
    let _ = socket.close(None).await;
    output(Vec::new());
}

#[tauri::command]
pub async fn console_open(session: State<'_, Session>, console: State<'_, Console>, target: Target, data: Channel<InvokeResponseBody>) -> Result<Access, String> {
    let server = session.server()?;
    let access = access(&server, &target).await?;
    let socket = connect(&server, &target, &access).await?;
    let (sender, input) = mpsc::unbounded_channel();
    *console.0.lock().unwrap() = Some(sender);
    let terminal = target.kind != "qemu";
    tauri::async_runtime::spawn(relay(socket, input, move |bytes| data.send(InvokeResponseBody::Raw(bytes)).is_ok(), terminal));
    Ok(access)
}

#[tauri::command]
pub fn console_send(console: State<'_, Console>, bytes: Vec<u8>) {
    if let Some(sender) = console.0.lock().unwrap().as_ref() {
        let _ = sender.send(bytes);
    }
}

#[tauri::command]
pub fn console_close(console: State<'_, Console>) {
    console.0.lock().unwrap().take();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_targets_have_a_path() {
        let target = |kind: &str| Target { node: "pve".into(), kind: kind.into(), vmid: 100 };
        assert_eq!(target("lxc").path("termproxy").unwrap(), ["nodes", "pve", "lxc", "100", "termproxy"]);
        assert_eq!(target("node").path("vncwebsocket").unwrap(), ["nodes", "pve", "vncwebsocket"]);
        assert!(target("access").path("termproxy").is_err());
    }

    #[tokio::test]
    async fn terminal_signs_in_and_passes_bytes_both_ways() {
        use crate::{settings::Login, trust::{fingerprint, provider}};
        use std::sync::Arc;
        use tokio_rustls::{rustls, TlsAcceptor};
        use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};

        let made = rcgen::generate_simple_self_signed(vec!["localhost".into()]).unwrap();
        let cert = made.cert.der().clone();
        let print = fingerprint(&cert);
        let key = rustls::pki_types::PrivatePkcs8KeyDer::from(made.signing_key.serialize_der());
        let config = rustls::ServerConfig::builder_with_provider(provider()).with_safe_default_protocol_versions().unwrap()
            .with_no_client_auth().with_single_cert(vec![cert], key.into()).unwrap();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("https://localhost:{}", listener.local_addr().unwrap().port());

        let fake = tokio::spawn(async move {
            let stream = TlsAcceptor::from(Arc::new(config)).accept(listener.accept().await.unwrap().0).await.unwrap();
            let mut seen = String::new();
            #[allow(clippy::result_large_err)]
            let mut socket = tokio_tungstenite::accept_hdr_async(stream, |request: &Request, mut response: Response| {
                seen = format!("{} {}", request.uri(), request.headers()["cookie"].to_str().unwrap());
                response.headers_mut().insert("Sec-WebSocket-Protocol", HeaderValue::from_static("binary"));
                Ok(response)
            }).await.unwrap();
            let login = socket.next().await.unwrap().unwrap().into_data();
            socket.send(Message::binary(b"OKhallo".to_vec())).await.unwrap();
            let typed = socket.next().await.unwrap().unwrap().into_data();
            socket.close(None).await.unwrap();
            while socket.next().await.is_some() {}
            (seen, login.to_vec(), typed.to_vec())
        });

        let server = Server::new(Login { server: address, user: "root@pam".into(), ticket: "PVE:t".into(), fingerprint: Some(print) }).unwrap();
        let target = Target { node: "pve".into(), kind: "lxc".into(), vmid: 101 };
        let access = Access { user: "root@pam".into(), ticket: "PVEVNC:x+y".into(), port: "5900".into() };
        let socket = connect(&server, &target, &access).await.unwrap();
        let (sender, input) = mpsc::unbounded_channel();
        let (out, mut shown) = mpsc::unbounded_channel();
        let relaying = tokio::spawn(relay(socket, input, move |bytes| out.send(bytes).is_ok(), true));
        assert_eq!(shown.recv().await.unwrap(), b"hallo");
        sender.send(b"0:2:ls".to_vec()).unwrap();
        assert_eq!(shown.recv().await.unwrap(), b"", "Das Ende wird gemeldet");
        relaying.await.unwrap();
        let (seen, login, typed) = fake.await.unwrap();
        assert_eq!(seen, "/api2/json/nodes/pve/lxc/101/vncwebsocket?port=5900&vncticket=PVEVNC%3Ax%2By PVEAuthCookie=PVE:t");
        assert_eq!(login, b"root@pam:PVEVNC:x+y\n");
        assert_eq!(typed, b"0:2:ls");
    }
}
