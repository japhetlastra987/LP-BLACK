//! FreeStyler DMX TCP/IP (FSOC Protocol, default port 3332).
//!
//! Sends exact 9-byte Big-Endian packets:
//! `['F', 'S', 'O', 'C', code_hi, code_lo, arg_hi, arg_lo, 0x00]`
//! Uses a strict ~250ms connection timeout so the audio/UI threads never block
//! if FreeStyler is closed or unreachable on the local network.

use std::io::Write;
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

const CONNECT_TIMEOUT_MS: u64 = 250;
const WRITE_TIMEOUT_MS: u64 = 250;

/// Builds the exact 9-byte FreeStyler FSOC TCP packet (Big-Endian).
pub fn build_fsoc_packet(code: u16, arg: u16) -> [u8; 9] {
    [
        b'F',
        b'S',
        b'O',
        b'C',
        ((code >> 8) & 0xFF) as u8,
        (code & 0xFF) as u8,
        ((arg >> 8) & 0xFF) as u8,
        (arg & 0xFF) as u8,
        0x00,
    ]
}

fn resolve_addr(host: &str, port: u16) -> Result<SocketAddr, String> {
    let trimmed = host.trim();
    if trimmed.is_empty() {
        return Err("Host de FreeStyler vacío".to_string());
    }
    let addr_str = format!("{trimmed}:{port}");
    addr_str
        .to_socket_addrs()
        .map_err(|e| format!("Dirección inválida ({addr_str}): {e}"))?
        .next()
        .ok_or_else(|| format!("No se pudo resolver {addr_str}"))
}

/// Opens a short-lived TCP connection with 250ms timeout and writes one FSOC packet.
pub fn send_freestyler_packet(host: &str, port: u16, code: u16, arg: u16) -> Result<(), String> {
    let addr = resolve_addr(host, port)?;
    let timeout = Duration::from_millis(CONNECT_TIMEOUT_MS);
    let mut stream = TcpStream::connect_timeout(&addr, timeout)
        .map_err(|e| format!("FreeStyler sin respuesta en {host}:{port} ({e})"))?;
    let _ = stream.set_nodelay(true);
    let _ = stream.set_write_timeout(Some(Duration::from_millis(WRITE_TIMEOUT_MS)));

    let packet = build_fsoc_packet(code, arg);
    stream
        .write_all(&packet)
        .map_err(|e| format!("Error enviando paquete FSOC: {e}"))?;
    let _ = stream.flush();
    Ok(())
}

/// Tests TCP reachability of FreeStyler's FSOC server (default 127.0.0.1:3332).
pub fn test_freestyler_connection(host: &str, port: u16) -> Result<bool, String> {
    let addr = resolve_addr(host, port)?;
    let timeout = Duration::from_millis(CONNECT_TIMEOUT_MS);
    match TcpStream::connect_timeout(&addr, timeout) {
        Ok(_stream) => Ok(true),
        Err(e) => Err(format!("No se pudo conectar a FreeStyler en {host}:{port} ({e})")),
    }
}
