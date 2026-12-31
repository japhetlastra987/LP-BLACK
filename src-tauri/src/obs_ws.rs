//! Native OBS Studio WebSocket v5 Client (RFC 6455 + SHA-256 auth).
//!
//! Uses only crates already bundled in `Cargo.toml` (`tokio`, `sha2`, `base64`, `rand`,
//! `serde_json`, `parking_lot`) so zero extra dependencies are required.
//! Keeps a persistent LAN socket in Rust to switch scenes (`SetCurrentProgramScene`)
//! with sub-millisecond dispatch and no browser CORS/mixed-content blocks.

use std::sync::Arc;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use parking_lot::Mutex;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::tcp::OwnedWriteHalf;
use tokio::net::TcpStream;
use tokio::time::timeout;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ObsConnectResult {
    pub ok: bool,
    pub scenes: Vec<String>,
    pub message: String,
}

struct ObsConnectionState {
    connected: bool,
    scenes: Vec<String>,
    req_counter: u64,
    writer: Option<Arc<tokio::sync::Mutex<OwnedWriteHalf>>>,
}

#[derive(Clone)]
pub struct NativeObsClient {
    inner: Arc<Mutex<ObsConnectionState>>,
}

impl Default for NativeObsClient {
    fn default() -> Self {
        Self::new()
    }
}

impl NativeObsClient {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(ObsConnectionState {
                connected: false,
                scenes: Vec::new(),
                req_counter: 1,
                writer: None,
            })),
        }
    }

    pub fn is_connected(&self) -> bool {
        self.inner.lock().connected
    }

    pub fn cached_scenes(&self) -> Vec<String> {
        self.inner.lock().scenes.clone()
    }

    pub fn disconnect(&self) {
        let mut st = self.inner.lock();
        st.connected = false;
        st.writer = None;
    }

    /// Connects, performs RFC 6455 handshake, completes OBS v5 SHA-256 auth, and retrieves scenes.
    pub async fn connect(&self, host: &str, port: u16, password: &str) -> ObsConnectResult {
        self.disconnect();
        let clean_host = if host.trim().is_empty() {
            "127.0.0.1"
        } else {
            host.trim()
        };
        let addr = format!("{clean_host}:{port}");

        let stream_res = timeout(Duration::from_millis(2200), TcpStream::connect(&addr)).await;
        let mut stream = match stream_res {
            Ok(Ok(s)) => s,
            Ok(Err(e)) => {
                return ObsConnectResult {
                    ok: false,
                    scenes: Vec::new(),
                    message: format!("No se pudo conectar a OBS en ws://{addr} ({e})"),
                };
            }
            Err(_) => {
                return ObsConnectResult {
                    ok: false,
                    scenes: Vec::new(),
                    message: format!("Tiempo agotado conectando a OBS en ws://{addr}"),
                };
            }
        };
        let _ = stream.set_nodelay(true);

        // RFC 6455 WebSocket HTTP Upgrade handshake
        let mut key_bytes = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut key_bytes);
        let ws_key = BASE64.encode(key_bytes);

        let handshake = format!(
            "GET / HTTP/1.1\r\n\
             Host: {addr}\r\n\
             Upgrade: websocket\r\n\
             Connection: Upgrade\r\n\
             Sec-WebSocket-Key: {ws_key}\r\n\
             Sec-WebSocket-Version: 13\r\n\
             Sec-WebSocket-Protocol: obswebsocket.json\r\n\r\n"
        );
        if let Err(e) = stream.write_all(handshake.as_bytes()).await {
            return ObsConnectResult {
                ok: false,
                scenes: Vec::new(),
                message: format!("Error handshake WebSocket OBS: {e}"),
            };
        }

        // Read HTTP response headers
        let mut header_buf = Vec::with_capacity(512);
        let mut byte = [0u8; 1];
        let mut ok_headers = false;
        while header_buf.len() < 4096 {
            match timeout(Duration::from_millis(1800), stream.read_exact(&mut byte)).await {
                Ok(Ok(_)) => {
                    header_buf.push(byte[0]);
                    if header_buf.ends_with(b"\r\n\r\n") {
                        ok_headers = true;
                        break;
                    }
                }
                _ => break,
            }
        }
        let header_str = String::from_utf8_lossy(&header_buf);
        if !ok_headers || !header_str.contains("101") {
            return ObsConnectResult {
                ok: false,
                scenes: Vec::new(),
                message: format!(
                    "OBS en ws://{addr} rechazó WebSocket (activa Herramientas → WebSocket Server)."
                ),
            };
        }

        let (mut reader, writer) = stream.into_split();
        let writer = Arc::new(tokio::sync::Mutex::new(writer));

        // Wait for op 0: Hello
        let hello_text = match timeout(Duration::from_millis(2000), read_ws_text_frame(&mut reader)).await {
            Ok(Ok(txt)) => txt,
            _ => {
                return ObsConnectResult {
                    ok: false,
                    scenes: Vec::new(),
                    message: "No se recibió Hello (op 0) desde OBS WebSocket v5".to_string(),
                };
            }
        };

        let hello_json: serde_json::Value = match serde_json::from_str(&hello_text) {
            Ok(v) => v,
            Err(_) => {
                return ObsConnectResult {
                    ok: false,
                    scenes: Vec::new(),
                    message: "Trama Hello inválida desde OBS".to_string(),
                };
            }
        };

        let mut identify_d = serde_json::json!({ "rpcVersion": 1 });
        if let Some(auth) = hello_json.get("d").and_then(|d| d.get("authentication")) {
            let salt = auth.get("salt").and_then(|s| s.as_str()).unwrap_or("");
            let challenge = auth.get("challenge").and_then(|s| s.as_str()).unwrap_or("");
            if !salt.is_empty() && !challenge.is_empty() {
                let secret = sha256_base64(&format!("{password}{salt}"));
                let auth_resp = sha256_base64(&format!("{secret}{challenge}"));
                identify_d["authentication"] = serde_json::Value::String(auth_resp);
            }
        }

        let identify_msg = serde_json::json!({ "op": 1, "d": identify_d }).to_string();
        if let Err(e) = send_ws_text_frame(&writer, &identify_msg).await {
            return ObsConnectResult {
                ok: false,
                scenes: Vec::new(),
                message: format!("Error enviando Identify a OBS: {e}"),
            };
        }

        // Wait for op 2: Identified
        let id_text = match timeout(Duration::from_millis(2000), read_ws_text_frame(&mut reader)).await {
            Ok(Ok(txt)) => txt,
            _ => {
                return ObsConnectResult {
                    ok: false,
                    scenes: Vec::new(),
                    message: "Autenticación OBS rechazada (verifica contraseña WebSocket v5)".to_string(),
                };
            }
        };
        let id_json: serde_json::Value = serde_json::from_str(&id_text).unwrap_or_default();
        if id_json.get("op").and_then(|v| v.as_u64()) != Some(2) {
            return ObsConnectResult {
                ok: false,
                scenes: Vec::new(),
                message: "OBS no confirmó Identified (op 2)".to_string(),
            };
        }

        // Request initial scene list
        let scenes_req = serde_json::json!({
            "op": 6,
            "d": {
                "requestType": "GetSceneList",
                "requestId": "pulso-scenes-init"
            }
        })
        .to_string();
        let _ = send_ws_text_frame(&writer, &scenes_req).await;

        let mut scenes: Vec<String> = Vec::new();
        for _ in 0..4 {
            if let Ok(Ok(frame_txt)) =
                timeout(Duration::from_millis(1200), read_ws_text_frame(&mut reader)).await
            {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&frame_txt) {
                    if v.get("op").and_then(|x| x.as_u64()) == Some(7)
                        && v.get("d")
                            .and_then(|d| d.get("requestId"))
                            .and_then(|x| x.as_str())
                            == Some("pulso-scenes-init")
                    {
                        if let Some(arr) = v
                            .get("d")
                            .and_then(|d| d.get("responseData"))
                            .and_then(|rd| rd.get("scenes"))
                            .and_then(|s| s.as_array())
                        {
                            scenes = arr
                                .iter()
                                .filter_map(|item| {
                                    item.get("sceneName")
                                        .and_then(|n| n.as_str())
                                        .map(|s| s.to_string())
                                })
                                .rev()
                                .collect();
                        }
                        break;
                    }
                }
            } else {
                break;
            }
        }

        {
            let mut st = self.inner.lock();
            st.connected = true;
            st.scenes = scenes.clone();
            st.writer = Some(Arc::clone(&writer));
        }

        // Keep reader drained in background so TCP socket stays healthy and detects disconnects
        let inner_clone = Arc::clone(&self.inner);
        tokio::spawn(async move {
            loop {
                match read_ws_text_frame(&mut reader).await {
                    Ok(_) => continue,
                    Err(_) => {
                        let mut st = inner_clone.lock();
                        st.connected = false;
                        st.writer = None;
                        break;
                    }
                }
            }
        });

        ObsConnectResult {
            ok: true,
            message: format!("Conectado a OBS Studio vía Rust ({} escenas)", scenes.len()),
            scenes,
        }
    }

    /// Switches OBS Program scene immediately with zero CORS overhead.
    pub async fn set_program_scene(&self, scene_name: &str) -> Result<bool, String> {
        let trimmed = scene_name.trim();
        if trimmed.is_empty() {
            return Ok(false);
        }
        let (writer, req_id) = {
            let mut st = self.inner.lock();
            if !st.connected {
                return Err("OBS WebSocket no está conectado".to_string());
            }
            let w = st
                .writer
                .as_ref()
                .cloned()
                .ok_or_else(|| "Escritor WebSocket OBS no disponible".to_string())?;
            let id = st.req_counter;
            st.req_counter += 1;
            (w, id)
        };

        let payload = serde_json::json!({
            "op": 6,
            "d": {
                "requestType": "SetCurrentProgramScene",
                "requestId": format!("switch-{req_id}"),
                "requestData": { "sceneName": trimmed }
            }
        })
        .to_string();

        send_ws_text_frame(&writer, &payload).await?;
        Ok(true)
    }
}

fn sha256_base64(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    BASE64.encode(hasher.finalize())
}

/// Sends a masked RFC 6455 text frame (opcode 0x1) as required for WebSocket clients.
async fn send_ws_text_frame(
    writer: &Arc<tokio::sync::Mutex<OwnedWriteHalf>>,
    text: &str,
) -> Result<(), String> {
    let payload = text.as_bytes();
    let len = payload.len();
    let mut mask = [0u8; 4];
    rand::thread_rng().fill_bytes(&mut mask);

    let mut frame = Vec::with_capacity(len + 14);
    frame.push(0x81); // FIN + text frame
    if len <= 125 {
        frame.push(0x80 | (len as u8));
    } else if len <= 65_535 {
        frame.push(0x80 | 126);
        frame.extend_from_slice(&(len as u16).to_be_bytes());
    } else {
        frame.push(0x80 | 127);
        frame.extend_from_slice(&(len as u64).to_be_bytes());
    }
    frame.extend_from_slice(&mask);
    for (i, b) in payload.iter().enumerate() {
        frame.push(b ^ mask[i % 4]);
    }

    let mut w = writer.lock().await;
    w.write_all(&frame)
        .await
        .map_err(|e| format!("Error enviando trama WebSocket OBS: {e}"))?;
    let _ = w.flush().await;
    Ok(())
}

/// Reads one unmasked RFC 6455 server text frame (skips ping/pong cleanly).
async fn read_ws_text_frame(reader: &mut tokio::net::tcp::OwnedReadHalf) -> Result<String, String> {
    loop {
        let mut head = [0u8; 2];
        reader
            .read_exact(&mut head)
            .await
            .map_err(|e| format!("Error leyendo cabecera WS: {e}"))?;
        let opcode = head[0] & 0x0F;
        let masked = (head[1] & 0x80) != 0;
        let mut payload_len = (head[1] & 0x7F) as usize;

        if payload_len == 126 {
            let mut ext = [0u8; 2];
            reader
                .read_exact(&mut ext)
                .await
                .map_err(|e| format!("Error ext16 WS: {e}"))?;
            payload_len = u16::from_be_bytes(ext) as usize;
        } else if payload_len == 127 {
            let mut ext = [0u8; 8];
            reader
                .read_exact(&mut ext)
                .await
                .map_err(|e| format!("Error ext64 WS: {e}"))?;
            payload_len = u64::from_be_bytes(ext) as usize;
        }

        if payload_len > 2 * 1024 * 1024 {
            return Err("Trama WS excesivamente grande".to_string());
        }

        let mut mask = [0u8; 4];
        if masked {
            reader
                .read_exact(&mut mask)
                .await
                .map_err(|e| format!("Error leyendo máscara WS: {e}"))?;
        }

        let mut payload = vec![0u8; payload_len];
        reader
            .read_exact(&mut payload)
            .await
            .map_err(|e| format!("Error leyendo payload WS: {e}"))?;
        if masked {
            for (i, b) in payload.iter_mut().enumerate() {
                *b ^= mask[i % 4];
            }
        }

        match opcode {
            0x08 => return Err("OBS cerró la conexión WebSocket".to_string()),
            0x09 | 0x0A => continue, // Ping/Pong ignored
            0x01 => {
                return String::from_utf8(payload)
                    .map_err(|e| format!("Payload UTF-8 inválido en WS: {e}"));
            }
            _ => continue,
        }
    }
}
