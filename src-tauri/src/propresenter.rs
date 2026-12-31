//! Native ProPresenter 7 Bridge (HTTP REST + UDP OSC).
//!
//! Runs directly in Rust to eliminate browser CORS blocks and keep stage cue latency under 2ms.
//! Supports:
//! - HTTP API v1 (`/v1/version`, `/v1/status/slide`, `/v1/trigger/next`,
//!   `/v1/presentation/active/{idx}/trigger`, `/v1/playlist/{p}/{s}/trigger`, `/v1/clear/layer/slide`)
//! - Minimal RFC-compliant OSC UDP packets (`/cue/{index}`, `/clear/slide`, `/next`)

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs, UdpSocket};
use std::time::Duration;

use serde::{Deserialize, Serialize};

const CONNECT_TIMEOUT_MS: u64 = 350;
const IO_TIMEOUT_MS: u64 = 450;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProPresenterTestResult {
    pub ok: bool,
    pub version: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProPresenterCueCommand {
    pub host: String,
    pub port: u16,
    /// 'slide' | 'next' | 'clear'
    pub action: String,
    pub slide_index: u32,
    pub playlist_index: Option<u32>,
    /// Optional UDP OSC port (when > 0 and `use_osc` is true, sends OSC instead of / alongside HTTP)
    pub osc_port: Option<u16>,
    pub use_osc: Option<bool>,
}

fn resolve_addr(host: &str, port: u16) -> Result<SocketAddr, String> {
    let trimmed = host.trim();
    if trimmed.is_empty() {
        return Err("Host de ProPresenter vacío".to_string());
    }
    let target = format!("{trimmed}:{port}");
    target
        .to_socket_addrs()
        .map_err(|e| format!("Dirección inválida ({target}): {e}"))?
        .next()
        .ok_or_else(|| format!("No se pudo resolver {target}"))
}

/// Minimal zero-dependency HTTP/1.1 GET request with strict live timeouts.
fn http_get_local(host: &str, port: u16, path: &str) -> Result<(u16, String), String> {
    let addr = resolve_addr(host, port)?;
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(CONNECT_TIMEOUT_MS))
        .map_err(|e| format!("Sin respuesta de ProPresenter en {host}:{port} ({e})"))?;
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(IO_TIMEOUT_MS)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(IO_TIMEOUT_MS)));

    let clean_path = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{path}")
    };
    let req = format!(
        "GET {clean_path} HTTP/1.1\r\nHost: {host}:{port}\r\nConnection: close\r\nUser-Agent: PulsoLive/1.0\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .map_err(|e| format!("Error escribiendo solicitud HTTP: {e}"))?;
    let _ = stream.flush();

    let mut raw = String::new();
    let _ = stream.read_to_string(&mut raw);
    let first_line = raw.lines().next().unwrap_or("");
    let status: u16 = first_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(0);
    let body = raw
        .split_once("\r\n\r\n")
        .map(|(_, b)| b.to_string())
        .unwrap_or_default();

    Ok((status, body))
}

/// Pads an OSC string to a 4-byte boundary with null bytes.
fn push_osc_string(buf: &mut Vec<u8>, s: &str) {
    buf.extend_from_slice(s.as_bytes());
    buf.push(0);
    while buf.len() % 4 != 0 {
        buf.push(0);
    }
}

/// Builds a minimal OSC UDP packet with optional single int32 argument.
pub fn build_osc_packet(address: &str, int_arg: Option<i32>) -> Vec<u8> {
    let mut packet = Vec::with_capacity(64);
    push_osc_string(&mut packet, address);
    if let Some(val) = int_arg {
        push_osc_string(&mut packet, ",i");
        packet.extend_from_slice(&val.to_be_bytes());
    } else {
        push_osc_string(&mut packet, ",");
    }
    packet
}

/// Sends an OSC message over UDP without blocking the audio engine.
pub fn send_osc_message(
    host: &str,
    port: u16,
    address: &str,
    int_arg: Option<i32>,
) -> Result<(), String> {
    let addr = resolve_addr(host, port)?;
    let socket =
        UdpSocket::bind("0.0.0.0:0").map_err(|e| format!("Error abriendo socket UDP OSC: {e}"))?;
    let _ = socket.set_write_timeout(Some(Duration::from_millis(IO_TIMEOUT_MS)));
    let packet = build_osc_packet(address, int_arg);
    socket
        .send_to(&packet, addr)
        .map_err(|e| format!("Error enviando OSC a {host}:{port}: {e}"))?;
    Ok(())
}

/// Tests connectivity against ProPresenter 7 HTTP API.
pub fn test_connection(host: &str, port: u16) -> ProPresenterTestResult {
    match http_get_local(host, port, "/v1/version") {
        Ok((code, body)) if (200..300).contains(&code) => {
            let version = serde_json::from_str::<serde_json::Value>(&body)
                .ok()
                .and_then(|v| {
                    v.get("name")
                        .or_else(|| v.get("host_description"))
                        .and_then(|x| x.as_str())
                        .map(|s| s.to_string())
                })
                .unwrap_or_else(|| "ProPresenter API v1".to_string());
            ProPresenterTestResult {
                ok: true,
                version: Some(version),
                message: format!("ProPresenter conectado vía Rust en {host}:{port}"),
            }
        }
        Ok((code, _)) if code > 0 => match http_get_local(host, port, "/v1/status/slide") {
            Ok((st, _)) if (200..300).contains(&st) => ProPresenterTestResult {
                ok: true,
                version: Some("v1".to_string()),
                message: format!("ProPresenter conectado vía Rust en {host}:{port}"),
            },
            _ => ProPresenterTestResult {
                ok: false,
                version: None,
                message: format!("Respuesta HTTP {code} desde {host}:{port}"),
            },
        },
        Ok(_) => ProPresenterTestResult {
            ok: false,
            version: None,
            message: format!("Respuesta vacía desde {host}:{port}"),
        },
        Err(err) => ProPresenterTestResult {
            ok: false,
            version: None,
            message: format!("{err} (verifica Network/API en ProPresenter)"),
        },
    }
}

/// Executes a slide cue over native HTTP API (and optional UDP OSC) with zero CORS issues.
pub fn trigger_cue(cmd: &ProPresenterCueCommand) -> Result<bool, String> {
    let action = cmd.action.trim().to_lowercase();
    let http_path = match action.as_str() {
        "clear" => "/v1/clear/layer/slide".to_string(),
        "next" => "/v1/trigger/next".to_string(),
        _ => {
            let s_idx = cmd.slide_index.saturating_sub(1);
            if let Some(p) = cmd.playlist_index.filter(|p| *p > 0) {
                let p_idx = p.saturating_sub(1);
                format!("/v1/playlist/{p_idx}/{s_idx}/trigger")
            } else {
                format!("/v1/presentation/active/{s_idx}/trigger")
            }
        }
    };

    let mut osc_ok = false;
    if cmd.use_osc.unwrap_or(false) {
        if let Some(osc_port) = cmd.osc_port.filter(|p| *p > 0) {
            let (osc_addr, arg) = match action.as_str() {
                "clear" => ("/clear/slide".to_string(), None),
                "next" => ("/next".to_string(), None),
                _ => (
                    format!("/cue/{}", cmd.slide_index.max(1)),
                    Some(cmd.slide_index.max(1) as i32),
                ),
            };
            osc_ok = send_osc_message(&cmd.host, osc_port, &osc_addr, arg).is_ok();
        }
    }

    match http_get_local(&cmd.host, cmd.port, &http_path) {
        Ok((code, _)) if (200..300).contains(&code) => Ok(true),
        Ok((code, _)) => {
            if osc_ok {
                Ok(true)
            } else {
                Err(format!("ProPresenter respondió HTTP {code} en {http_path}"))
            }
        }
        Err(e) => {
            if osc_ok {
                Ok(true)
            } else {
                Err(e)
            }
        }
    }
}
