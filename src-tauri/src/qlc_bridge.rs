//! Stateful Q Light Controller Plus (QLC+) OSC over UDP bridge.
//!
//! Uses only `std::net::{UdpSocket, TcpStream}` (zero new external dependencies)
//! to emit RFC-compliant OSC 1.0 packets with 4-byte null-padded address, type
//! tag (`,f\0\0` or `,i\0\0`), and big-endian 32-bit payload.
//!
//! All network I/O and the 5-second auto-connect monitor run strictly outside
//! the real-time audio callback (`mix_block_f32`).
//! Maintains `last_sent_address` to prevent duplicate toggle-killing packets
//! during Loops, Vamps, or redundant timeline evaluations.

use std::net::{SocketAddr, TcpStream, ToSocketAddrs, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use parking_lot::{Mutex, RwLock};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::storage;

const WRITE_TIMEOUT_MS: u64 = 300;
const WEB_API_PROBE_TIMEOUT_MS: u64 = 180;
const QLC_WEB_API_PORT: u16 = 9999;
const MONITOR_INTERVAL_SECS: u64 = 5;

pub const DEFAULT_QLC_HOST: &str = "127.0.0.1";
pub const DEFAULT_QLC_PORT: u16 = 7700;
pub const DEFAULT_QLC_BLACKOUT_ADDRESS: &str = "/pulso/blackout";
pub const QLC_STATUS_EVENT: &str = "qlc-status-changed";

/// Runtime configuration and live connection state synced with the frontend.
#[derive(Debug, Clone)]
pub struct QlcRuntimeConfig {
    pub enabled: bool,
    pub auto_connect: bool,
    pub is_connected: bool,
    pub host: String,
    pub port: u16,
    pub blackout_address: String,
    pub last_error: Option<String>,
    pub web_api_reachable: bool,
}

impl Default for QlcRuntimeConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            auto_connect: true,
            is_connected: false,
            host: DEFAULT_QLC_HOST.to_string(),
            port: DEFAULT_QLC_PORT,
            blackout_address: DEFAULT_QLC_BLACKOUT_ADDRESS.to_string(),
            last_error: None,
            web_api_reachable: false,
        }
    }
}

/// Serializable status emitted via `qlc-status-changed` and returned by Tauri commands.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QlcStatusPayload {
    pub enabled: bool,
    pub auto_connect: bool,
    pub is_connected: bool,
    pub host: String,
    pub port: u16,
    pub blackout_address: String,
    pub last_error: Option<String>,
    pub web_api_reachable: bool,
}

impl From<&QlcRuntimeConfig> for QlcStatusPayload {
    fn from(cfg: &QlcRuntimeConfig) -> Self {
        Self {
            enabled: cfg.enabled,
            auto_connect: cfg.auto_connect,
            is_connected: cfg.is_connected,
            host: cfg.host.clone(),
            port: cfg.port,
            blackout_address: cfg.blackout_address.clone(),
            last_error: cfg.last_error.clone(),
            web_api_reachable: cfg.web_api_reachable,
        }
    }
}

struct QlcInner {
    config: RwLock<QlcRuntimeConfig>,
    last_sent_address: Mutex<Option<String>>,
    /// Prevents the 5s auto-connect loop from overriding an explicit user Disconnect.
    manually_disconnected: AtomicBool,
    monitor_started: AtomicBool,
    stop_monitor: AtomicBool,
}

/// Thread-safe, zero-audio-thread-impact QLC+ OSC bridge held in `AppState`.
#[derive(Clone)]
pub struct NativeQlcBridge {
    inner: Arc<QlcInner>,
}

impl Default for NativeQlcBridge {
    fn default() -> Self {
        Self::new()
    }
}

impl NativeQlcBridge {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(QlcInner {
                config: RwLock::new(QlcRuntimeConfig::default()),
                last_sent_address: Mutex::new(None),
                manually_disconnected: AtomicBool::new(false),
                monitor_started: AtomicBool::new(false),
                stop_monitor: AtomicBool::new(false),
            }),
        }
    }

    /// Updates target IP/port/enabled/blackout/auto_connect without blocking audio.
    pub fn update_config(
        &self,
        enabled: bool,
        host: String,
        port: u16,
        blackout_address: String,
        auto_connect: Option<bool>,
    ) {
        let clean_host = {
            let trimmed = host.trim();
            if trimmed.is_empty() {
                DEFAULT_QLC_HOST.to_string()
            } else {
                trimmed.to_string()
            }
        };
        let clean_port = if port == 0 { DEFAULT_QLC_PORT } else { port };
        let clean_blackout = blackout_address.trim().to_string();

        let target_changed;
        {
            let mut cfg = self.inner.config.write();
            target_changed = cfg.host != clean_host || cfg.port != clean_port;
            cfg.enabled = enabled;
            cfg.host = clean_host;
            cfg.port = clean_port;
            cfg.blackout_address = clean_blackout;
            if let Some(auto) = auto_connect {
                cfg.auto_connect = auto;
            }
            if target_changed {
                cfg.last_error = None;
                cfg.web_api_reachable = false;
            }
        }
        if target_changed {
            self.reset_last_sent();
        }
    }

    /// Returns a snapshot of the current QLC+ runtime configuration.
    pub fn config(&self) -> QlcRuntimeConfig {
        self.inner.config.read().clone()
    }

    /// Returns the serializable status snapshot for the UI.
    pub fn status(&self) -> QlcStatusPayload {
        QlcStatusPayload::from(&*self.inner.config.read())
    }

    fn emit_status(&self, app: &AppHandle, status: &QlcStatusPayload) {
        let _ = app.emit(QLC_STATUS_EVENT, status.clone());
    }

    /// Clears the deduplication memory (used on Stop, Disconnect, or target change).
    pub fn reset_last_sent(&self) {
        *self.inner.last_sent_address.lock() = None;
    }

    /// Enables or disables automatic background reconnection.
    pub fn set_auto_connect(&self, app: &AppHandle, enabled: bool) -> QlcStatusPayload {
        let status = {
            let mut cfg = self.inner.config.write();
            cfg.auto_connect = enabled;
            if enabled {
                self.inner
                    .manually_disconnected
                    .store(false, Ordering::Release);
            }
            QlcStatusPayload::from(&*cfg)
        };
        self.emit_status(app, &status);
        status
    }

    /// Manually (or via background monitor) validates UDP `host:port`, probes optional
    /// QLC+ Web API on port `9999`, sends `/pulso/ping` (`1.0`), updates `is_connected`,
    /// and emits `qlc-status-changed`.
    pub fn connect(&self, app: &AppHandle) -> QlcStatusPayload {
        self.inner
            .manually_disconnected
            .store(false, Ordering::Release);

        let (host, port) = {
            let cfg = self.inner.config.read();
            (cfg.host.clone(), cfg.port)
        };

        let probe_result = probe_and_ping_qlc(&host, port);
        let status = match probe_result {
            Ok(web_api_reachable) => {
                let mut cfg = self.inner.config.write();
                cfg.is_connected = true;
                cfg.enabled = true;
                cfg.last_error = None;
                cfg.web_api_reachable = web_api_reachable;
                QlcStatusPayload::from(&*cfg)
            }
            Err(err) => {
                let _ = storage::append_diagnostic_log(app, "ERROR", "QLC_OSC", &err);
                let mut cfg = self.inner.config.write();
                cfg.is_connected = false;
                cfg.last_error = Some(err);
                cfg.web_api_reachable = false;
                QlcStatusPayload::from(&*cfg)
            }
        };

        self.emit_status(app, &status);
        status
    }

    /// Manually disconnects OSC dispatch and prevents auto-reconnect from re-enabling immediately.
    pub fn disconnect(&self, app: &AppHandle) -> QlcStatusPayload {
        self.inner
            .manually_disconnected
            .store(true, Ordering::Release);
        self.reset_last_sent();

        let status = {
            let mut cfg = self.inner.config.write();
            cfg.is_connected = false;
            cfg.enabled = false;
            cfg.last_error = None;
            cfg.web_api_reachable = false;
            QlcStatusPayload::from(&*cfg)
        };
        self.emit_status(app, &status);
        status
    }

    /// Stops the background reconnection monitor cleanly on app exit.
    pub fn stop_monitor(&self) {
        self.inner.stop_monitor.store(true, Ordering::Release);
    }

    /// Spawns a single low-priority background monitor thread (every 5 seconds,
    /// completely outside the audio callback) that reconnects when `auto_connect`
    /// is enabled and `is_connected` is `false`.
    pub fn start_monitor(&self, app: AppHandle) {
        if self.inner.monitor_started.swap(true, Ordering::AcqRel) {
            return;
        }
        self.inner.stop_monitor.store(false, Ordering::Release);

        let bridge = self.clone();
        let _ = std::thread::Builder::new()
            .name("pulso-qlc-monitor".to_string())
            .spawn(move || {
                // Brief initial settle so frontend listeners can mount first.
                std::thread::sleep(Duration::from_millis(800));
                loop {
                    if bridge.inner.stop_monitor.load(Ordering::Acquire) {
                        break;
                    }

                    let (should_attempt, prev_status) = {
                        let cfg = bridge.inner.config.read();
                        let manually_off = bridge
                            .inner
                            .manually_disconnected
                            .load(Ordering::Acquire);
                        (
                            cfg.auto_connect && !cfg.is_connected && !manually_off,
                            QlcStatusPayload::from(&*cfg),
                        )
                    };

                    if should_attempt {
                        let host = prev_status.host.clone();
                        let port = prev_status.port;
                        let next_status = match probe_and_ping_qlc(&host, port) {
                            Ok(web_api_reachable) => {
                                let mut cfg = bridge.inner.config.write();
                                // Respect a Disconnect issued while the probe was running.
                                if bridge
                                    .inner
                                    .manually_disconnected
                                    .load(Ordering::Acquire)
                                    || !cfg.auto_connect
                                {
                                    None
                                } else {
                                    cfg.is_connected = true;
                                    cfg.enabled = true;
                                    cfg.last_error = None;
                                    cfg.web_api_reachable = web_api_reachable;
                                    Some(QlcStatusPayload::from(&*cfg))
                                }
                            }
                            Err(err) => {
                                let mut cfg = bridge.inner.config.write();
                                if cfg.last_error.as_deref() != Some(err.as_str()) {
                                    let _ = storage::append_diagnostic_log(
                                        &app,
                                        "WARN",
                                        "QLC_OSC",
                                        &err,
                                    );
                                }
                                cfg.is_connected = false;
                                cfg.last_error = Some(err);
                                cfg.web_api_reachable = false;
                                Some(QlcStatusPayload::from(&*cfg))
                            }
                        };

                        if let Some(st) = next_status {
                            if st != prev_status {
                                bridge.emit_status(&app, &st);
                            }
                        }
                    }

                    std::thread::sleep(Duration::from_secs(MONITOR_INTERVAL_SECS));
                }
            });
    }

    /// Sends a scene trigger (`1.0` float32 by default) asynchronously over UDP.
    ///
    /// When `force` is `false`, identical consecutive addresses are skipped so
    /// QLC+ Virtual Console buttons don't toggle OFF during Loops/Vamps.
    /// Returns `Ok(true)` if dispatched, `Ok(false)` if skipped (disconnected/duplicate).
    pub fn send_scene(
        &self,
        app: &AppHandle,
        address: &str,
        force: bool,
    ) -> Result<bool, String> {
        self.send_scene_with_value(app, address, 1.0, force)
    }

    /// Sends a scene trigger with a custom float32 value asynchronously over UDP.
    pub fn send_scene_with_value(
        &self,
        app: &AppHandle,
        address: &str,
        value: f32,
        force: bool,
    ) -> Result<bool, String> {
        let clean_addr = normalize_osc_address(address)?;
        let cfg = self.inner.config.read().clone();
        if (!cfg.enabled || !cfg.is_connected) && !force {
            return Ok(false);
        }

        {
            let mut last = self.inner.last_sent_address.lock();
            if !force && last.as_deref() == Some(clean_addr.as_str()) {
                return Ok(false);
            }
            *last = Some(clean_addr.clone());
        }

        let host = cfg.host;
        let port = cfg.port;
        let app_for_log = app.clone();
        let addr_for_thread = clean_addr.clone();
        let bridge = self.clone();

        std::thread::spawn(move || {
            if let Err(err) = send_osc_float(&host, port, &addr_for_thread, value) {
                let _ = storage::append_diagnostic_log(&app_for_log, "ERROR", "QLC_OSC", &err);
                let next = {
                    let mut c = bridge.inner.config.write();
                    c.is_connected = false;
                    c.last_error = Some(err);
                    QlcStatusPayload::from(&*c)
                };
                bridge.emit_status(&app_for_log, &next);
            }
        });

        Ok(true)
    }

    /// Clears `last_sent_address` and sends `1.0` to `blackout_address` if configured.
    ///
    /// When `force` is `false`, respects `config.enabled && config.is_connected` (used by `audio_stop`).
    /// When `force` is `true`, fires even if disconnected (used by test buttons).
    pub fn trigger_blackout(&self, app: &AppHandle, force: bool) -> Result<bool, String> {
        self.reset_last_sent();
        let cfg = self.inner.config.read().clone();
        if (!cfg.enabled || !cfg.is_connected) && !force {
            return Ok(false);
        }
        let raw_blackout = cfg.blackout_address.trim();
        if raw_blackout.is_empty() {
            return Ok(false);
        }
        let clean_addr = normalize_osc_address(raw_blackout)?;
        let host = cfg.host;
        let port = cfg.port;
        let app_for_log = app.clone();
        let bridge = self.clone();

        std::thread::spawn(move || {
            if let Err(err) = send_osc_float(&host, port, &clean_addr, 1.0) {
                let _ = storage::append_diagnostic_log(&app_for_log, "ERROR", "QLC_OSC", &err);
                let next = {
                    let mut c = bridge.inner.config.write();
                    c.is_connected = false;
                    c.last_error = Some(err);
                    QlcStatusPayload::from(&*c)
                };
                bridge.emit_status(&app_for_log, &next);
            }
        });

        Ok(true)
    }
}

/// Validates target resolution, opens an ephemeral UDP socket, optionally checks
/// QLC+ Web API on port `9999`, and sends `/pulso/ping` (`1.0`).
fn probe_and_ping_qlc(host: &str, port: u16) -> Result<bool, String> {
    let target_addr = resolve_target(host, port)?;
    let packet = build_osc_float_packet("/pulso/ping", 1.0)?;

    let bind_addr = if target_addr.is_ipv6() {
        "[::]:0"
    } else {
        "0.0.0.0:0"
    };
    let socket = UdpSocket::bind(bind_addr)
        .map_err(|e| format!("Error abriendo socket UDP local para QLC+: {e}"))?;
    let _ = socket.set_write_timeout(Some(Duration::from_millis(WRITE_TIMEOUT_MS)));
    socket
        .send_to(&packet, target_addr)
        .map_err(|e| format!("No se pudo alcanzar QLC+ en {target_addr}: {e}"))?;

    // Best-effort check for QLC+ Web/WebSocket API on port 9999 (never blocks OSC connection).
    let web_api_reachable = resolve_target(host, QLC_WEB_API_PORT)
        .ok()
        .and_then(|addr| {
            TcpStream::connect_timeout(&addr, Duration::from_millis(WEB_API_PROBE_TIMEOUT_MS)).ok()
        })
        .is_some();

    Ok(web_api_reachable)
}

/// Normalizes an OSC address pattern to start with `/` and rejects empty/whitespace-only strings.
pub fn normalize_osc_address(address: &str) -> Result<String, String> {
    let trimmed = address.trim();
    if trimmed.is_empty() {
        return Err("La dirección OSC está vacía.".to_string());
    }
    if trimmed.contains([' ', '\t', '\r', '\n']) {
        return Err(format!("Dirección OSC inválida (contiene espacios): '{trimmed}'"));
    }
    if trimmed.starts_with('/') {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("/{trimmed}"))
    }
}

/// Appends a UTF-8 string terminated by `\0` and padded with `\0` bytes to a 4-byte boundary.
fn push_osc_string(buf: &mut Vec<u8>, value: &str) {
    buf.extend_from_slice(value.as_bytes());
    buf.push(0);
    while buf.len() % 4 != 0 {
        buf.push(0);
    }
}

/// Resolves a host/IP and UDP port into a `SocketAddr`.
fn resolve_target(host: &str, port: u16) -> Result<SocketAddr, String> {
    let trimmed = host.trim();
    if trimmed.is_empty() {
        return Err("La IP/Host de QLC+ está vacía.".to_string());
    }
    if port == 0 {
        return Err("El puerto UDP de QLC+ debe ser mayor que 0.".to_string());
    }
    let target = format!("{trimmed}:{port}");
    target
        .to_socket_addrs()
        .map_err(|e| format!("No se pudo resolver {target}: {e}"))?
        .next()
        .ok_or_else(|| format!("Dirección QLC+ no resoluble: {target}"))
}

/// Builds a valid OSC 1.0 packet containing a single big-endian float32 argument (`,f`).
pub fn build_osc_float_packet(address: &str, value: f32) -> Result<Vec<u8>, String> {
    let clean_addr = normalize_osc_address(address)?;
    let safe_val = if value.is_finite() { value } else { 0.0 };
    let mut packet = Vec::with_capacity(clean_addr.len() + 16);
    push_osc_string(&mut packet, &clean_addr);
    push_osc_string(&mut packet, ",f");
    packet.extend_from_slice(&safe_val.to_be_bytes());
    Ok(packet)
}

/// Builds a valid OSC 1.0 packet containing a single big-endian int32 argument (`,i`).
pub fn build_osc_int_packet(address: &str, value: i32) -> Result<Vec<u8>, String> {
    let clean_addr = normalize_osc_address(address)?;
    let mut packet = Vec::with_capacity(clean_addr.len() + 16);
    push_osc_string(&mut packet, &clean_addr);
    push_osc_string(&mut packet, ",i");
    packet.extend_from_slice(&value.to_be_bytes());
    Ok(packet)
}

fn send_raw_udp(host: &str, port: u16, packet: &[u8]) -> Result<(), String> {
    let addr = resolve_target(host, port)?;
    // Always bind to an ephemeral local port so localhost port 7700 remains free for QLC+.
    let bind_addr = if addr.is_ipv6() { "[::]:0" } else { "0.0.0.0:0" };
    let socket = UdpSocket::bind(bind_addr)
        .map_err(|e| format!("Error abriendo socket UDP local para QLC+: {e}"))?;
    let _ = socket.set_write_timeout(Some(Duration::from_millis(WRITE_TIMEOUT_MS)));
    socket
        .send_to(packet, addr)
        .map_err(|e| format!("Error enviando paquete OSC UDP a {addr}: {e}"))?;
    Ok(())
}

/// Sends a float32 OSC message (`,f`) to QLC+ over UDP.
pub fn send_osc_float(host: &str, port: u16, address: &str, value: f32) -> Result<(), String> {
    let packet = build_osc_float_packet(address, value)?;
    send_raw_udp(host, port, &packet)
}

/// Sends an int32 OSC message (`,i`) to QLC+ over UDP.
pub fn send_osc_int(host: &str, port: u16, address: &str, value: i32) -> Result<(), String> {
    let packet = build_osc_int_packet(address, value)?;
    send_raw_udp(host, port, &packet)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_aligned_float_packet() {
        let pkt = build_osc_float_packet("/pulso/coro", 1.0).expect("valid float packet");
        assert_eq!(pkt.len() % 4, 0);
        assert!(pkt.starts_with(b"/pulso/coro\0"));
        assert!(pkt.windows(4).any(|w| w == b",f\0\0"));
        assert_eq!(&pkt[pkt.len() - 4..], &1.0f32.to_be_bytes());
    }

    #[test]
    fn builds_aligned_int_packet() {
        let pkt = build_osc_int_packet("pulso/verso", 255).expect("valid int packet");
        assert_eq!(pkt.len() % 4, 0);
        assert!(pkt.starts_with(b"/pulso/verso\0\0\0\0"));
        assert!(pkt.windows(4).any(|w| w == b",i\0\0"));
        assert_eq!(&pkt[pkt.len() - 4..], &255i32.to_be_bytes());
    }

    #[test]
    fn builds_aligned_scene_packet() {
        let pkt = build_osc_float_packet("/pulso/scene/1", 1.0).expect("valid scene packet");
        assert_eq!(pkt.len() % 4, 0);
        assert!(pkt.starts_with(b"/pulso/scene/1\0\0"));
        assert_eq!(&pkt[pkt.len() - 8..pkt.len() - 4], b",f\0\0");
        assert_eq!(&pkt[pkt.len() - 4..], &1.0f32.to_be_bytes());
    }
}
