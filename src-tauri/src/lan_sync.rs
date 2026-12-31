//! Offline LAN Master/Slave Sync Engine (Native RFC 6455 WebSocket + UDP Discovery).
//!
//! Runs exclusively on background Tokio tasks — NEVER touches the real-time `mix_block_f32`
//! audio callback, uses zero audio-thread mutexes, and adds zero extra Cargo crates
//! (uses built-in FIPS 180-4 SHA-1 + bundled `base64`, `rand`, `tokio`, `serde_json`).
//!
//! Default ports:
//! - WebSocket LAN Hub (Master): `8787` (configurable, accepts up to 3 Receivers = 4 PCs total)
//! - UDP Discovery Beacon: `47832` (Master announces itself every 1.5s)

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket as StdUdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use parking_lot::Mutex;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::tcp::OwnedReadHalf;
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::{broadcast, watch};

pub const LAN_SYNC_WS_PORT: u16 = 8787;
pub const LAN_DISCOVERY_UDP_PORT: u16 = 47832;
pub const MAX_SLAVE_PEERS: usize = 3; // 1 Master + 3 Receptoras = 4 PCs simultáneas

const WS_MAGIC_GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_WS_PAYLOAD_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSyncMessage {
    /// 'heartbeat' | 'hello' | 'pong' | 'play' | 'pause' | 'stop' | 'seek'
    /// | 'load_song' | 'song_change' | 'trigger_section' | 'section_jump'
    /// | 'loop_vamp' | 'master_cue' | 'md_command'
    pub kind: String,
    #[serde(default)]
    pub room_code: String,
    #[serde(default)]
    pub sender_name: String,
    #[serde(default)]
    pub timestamp_ms: u64,
    #[serde(default)]
    pub position_sec: Option<f64>,
    #[serde(default)]
    pub bar: Option<f64>,
    #[serde(default)]
    pub bpm: Option<f64>,
    #[serde(default)]
    pub song_id: Option<String>,
    #[serde(default)]
    pub section_id: Option<String>,
    #[serde(default)]
    pub payload_json: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSyncPeer {
    pub id: String,
    pub name: String,
    pub ip: String,
    pub role: String, // 'master' | 'slave'
    pub connected_at_ms: u64,
    pub last_seen_ms: u64,
    pub latency_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSyncStatus {
    pub role: String, // 'off' | 'master' | 'slave'
    pub room_code: String,
    pub local_ip: String,
    pub ws_port: u16,
    pub tcp_port: u16, // kept for backwards compatibility with older callers
    pub ws_url: String,
    pub connected: bool,
    pub connected_peers: usize,
    pub peers: Vec<LanSyncPeer>,
    pub master_addr: Option<String>,
    pub last_error: Option<String>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Discovers the primary offline LAN IPv4 address without sending any network packets.
pub fn detect_local_ipv4() -> String {
    if let Ok(socket) = StdUdpSocket::bind("0.0.0.0:0") {
        // RFC 5737 TEST-NET-1 — resolves OS routing interface without sending traffic
        if socket.connect("192.0.2.1:80").is_ok() {
            if let Ok(addr) = socket.local_addr() {
                if let IpAddr::V4(ip) = addr.ip() {
                    if !ip.is_loopback() && !ip.is_unspecified() {
                        return ip.to_string();
                    }
                }
            }
        }
        if socket.connect("192.168.1.1:80").is_ok() {
            if let Ok(addr) = socket.local_addr() {
                if let IpAddr::V4(ip) = addr.ip() {
                    if !ip.is_loopback() && !ip.is_unspecified() {
                        return ip.to_string();
                    }
                }
            }
        }
        if socket.connect("10.0.0.1:80").is_ok() {
            if let Ok(addr) = socket.local_addr() {
                if let IpAddr::V4(ip) = addr.ip() {
                    if !ip.is_loopback() && !ip.is_unspecified() {
                        return ip.to_string();
                    }
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

/// Minimal FIPS 180-4 SHA-1 implementation for RFC 6455 WebSocket upgrade handshake.
/// Zero external crate dependency required.
fn sha1_digest(input: &[u8]) -> [u8; 20] {
    let mut h0: u32 = 0x6745_2301;
    let mut h1: u32 = 0xEFCD_AB89;
    let mut h2: u32 = 0x98BA_DCFE;
    let mut h3: u32 = 0x1032_5476;
    let mut h4: u32 = 0xC3D2_E1F0;

    let bit_len = (input.len() as u64).wrapping_mul(8);
    let mut data = Vec::with_capacity(input.len() + 72);
    data.extend_from_slice(input);
    data.push(0x80);
    while (data.len() % 64) != 56 {
        data.push(0x00);
    }
    data.extend_from_slice(&bit_len.to_be_bytes());

    let mut w = [0u32; 80];
    for chunk in data.chunks_exact(64) {
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let mut a = h0;
        let mut b = h1;
        let mut c = h2;
        let mut d = h3;
        let mut e = h4;

        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A82_7999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9_EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDCu32),
                _ => (b ^ c ^ d, 0xCA62_C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }

        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let mut out = [0u8; 20];
    out[0..4].copy_from_slice(&h0.to_be_bytes());
    out[4..8].copy_from_slice(&h1.to_be_bytes());
    out[8..12].copy_from_slice(&h2.to_be_bytes());
    out[12..16].copy_from_slice(&h3.to_be_bytes());
    out[16..20].copy_from_slice(&h4.to_be_bytes());
    out
}

fn ws_accept_key(client_key: &str) -> String {
    let combined = format!("{}{WS_MAGIC_GUID}", client_key.trim());
    BASE64.encode(sha1_digest(combined.as_bytes()))
}

fn encode_ws_frame(opcode: u8, payload: &[u8], masked: bool) -> Vec<u8> {
    let len = payload.len();
    let mut frame = Vec::with_capacity(len + 14);
    frame.push(0x80 | (opcode & 0x0F));
    let mask_bit = if masked { 0x80u8 } else { 0x00u8 };
    if len <= 125 {
        frame.push(mask_bit | (len as u8));
    } else if len <= 65_535 {
        frame.push(mask_bit | 126);
        frame.extend_from_slice(&(len as u16).to_be_bytes());
    } else {
        frame.push(mask_bit | 127);
        frame.extend_from_slice(&(len as u64).to_be_bytes());
    }
    if masked {
        let mut mask = [0u8; 4];
        rand::thread_rng().fill_bytes(&mut mask);
        frame.extend_from_slice(&mask);
        for (i, &b) in payload.iter().enumerate() {
            frame.push(b ^ mask[i % 4]);
        }
    } else {
        frame.extend_from_slice(payload);
    }
    frame
}

enum WsIncoming {
    Text(String),
    Ping(Vec<u8>),
    Pong,
    Close,
}

async fn read_ws_frame(reader: &mut OwnedReadHalf) -> Result<WsIncoming, String> {
    let mut head = [0u8; 2];
    reader
        .read_exact(&mut head)
        .await
        .map_err(|e| format!("WS read header: {e}"))?;
    let opcode = head[0] & 0x0F;
    let masked = (head[1] & 0x80) != 0;
    let mut payload_len = (head[1] & 0x7F) as usize;

    if payload_len == 126 {
        let mut ext = [0u8; 2];
        reader
            .read_exact(&mut ext)
            .await
            .map_err(|e| format!("WS read len16: {e}"))?;
        payload_len = u16::from_be_bytes(ext) as usize;
    } else if payload_len == 127 {
        let mut ext = [0u8; 8];
        reader
            .read_exact(&mut ext)
            .await
            .map_err(|e| format!("WS read len64: {e}"))?;
        payload_len = u64::from_be_bytes(ext) as usize;
    }

    if payload_len > MAX_WS_PAYLOAD_BYTES {
        return Err("WS payload excede el límite seguro (256 KB)".to_string());
    }

    let mut mask = [0u8; 4];
    if masked {
        reader
            .read_exact(&mut mask)
            .await
            .map_err(|e| format!("WS read mask: {e}"))?;
    }

    let mut payload = vec![0u8; payload_len];
    if payload_len > 0 {
        reader
            .read_exact(&mut payload)
            .await
            .map_err(|e| format!("WS read body: {e}"))?;
    }
    if masked {
        for (i, b) in payload.iter_mut().enumerate() {
            *b ^= mask[i % 4];
        }
    }

    match opcode {
        0x08 => Ok(WsIncoming::Close),
        0x09 => Ok(WsIncoming::Ping(payload)),
        0x0A => Ok(WsIncoming::Pong),
        0x01 => {
            let txt = String::from_utf8(payload)
                .map_err(|e| format!("WS UTF-8 inválido: {e}"))?;
            Ok(WsIncoming::Text(txt))
        }
        _ => Ok(WsIncoming::Pong),
    }
}

async fn read_http_headers(stream: &mut TcpStream) -> Result<String, String> {
    let mut buf = Vec::with_capacity(1024);
    let mut byte = [0u8; 1];
    while buf.len() < 4096 {
        match tokio::time::timeout(Duration::from_millis(2500), stream.read_exact(&mut byte)).await {
            Ok(Ok(_)) => {
                buf.push(byte[0]);
                if buf.ends_with(b"\r\n\r\n") {
                    return Ok(String::from_utf8_lossy(&buf).into_owned());
                }
            }
            _ => return Err("Timeout leyendo cabeceras HTTP Upgrade".to_string()),
        }
    }
    Err("Cabeceras HTTP Upgrade demasiado grandes".to_string())
}

fn extract_ws_key(headers: &str) -> Option<String> {
    for line in headers.lines() {
        if let Some((name, val)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("sec-websocket-key") {
                return Some(val.trim().to_string());
            }
        }
    }
    None
}

#[derive(Clone)]
pub struct NativeLanSync {
    running: Arc<AtomicBool>,
    connected: Arc<AtomicBool>,
    ws_port: Arc<AtomicU16>,
    peer_seq: Arc<AtomicU64>,
    role: Arc<Mutex<String>>,
    room_code: Arc<Mutex<String>>,
    peers: Arc<Mutex<HashMap<String, LanSyncPeer>>>,
    master_addr: Arc<Mutex<Option<String>>>,
    last_error: Arc<Mutex<Option<String>>>,
    shutdown_tx: Arc<Mutex<Option<watch::Sender<bool>>>>,
    tx: broadcast::Sender<String>,
    /// Last known transport snapshot echoed in the 1s heartbeat from Master
    last_transport: Arc<Mutex<LanSyncMessage>>,
}

impl Default for NativeLanSync {
    fn default() -> Self {
        Self::new()
    }
}

impl NativeLanSync {
    pub fn new() -> Self {
        let (tx, _rx) = broadcast::channel(256);
        let default_msg = LanSyncMessage {
            kind: "heartbeat".to_string(),
            room_code: "PULSO".to_string(),
            sender_name: "Master".to_string(),
            timestamp_ms: now_ms(),
            position_sec: Some(0.0),
            bar: Some(1.0),
            bpm: Some(120.0),
            song_id: None,
            section_id: None,
            payload_json: None,
        };
        Self {
            running: Arc::new(AtomicBool::new(false)),
            connected: Arc::new(AtomicBool::new(false)),
            ws_port: Arc::new(AtomicU16::new(LAN_SYNC_WS_PORT)),
            peer_seq: Arc::new(AtomicU64::new(1)),
            role: Arc::new(Mutex::new("off".to_string())),
            room_code: Arc::new(Mutex::new("PULSO".to_string())),
            peers: Arc::new(Mutex::new(HashMap::new())),
            master_addr: Arc::new(Mutex::new(None)),
            last_error: Arc::new(Mutex::new(None)),
            shutdown_tx: Arc::new(Mutex::new(None)),
            tx,
            last_transport: Arc::new(Mutex::new(default_msg)),
        }
    }

    pub fn status(&self) -> LanSyncStatus {
        let role = self.role.lock().clone();
        let room_code = self.room_code.lock().clone();
        let ws_port = self.ws_port.load(Ordering::Acquire);
        let local_ip = detect_local_ipv4();
        let mut peers: Vec<LanSyncPeer> = self.peers.lock().values().cloned().collect();
        peers.sort_by_key(|p| p.connected_at_ms);
        let connected_peers = peers.len();
        let master_addr = self.master_addr.lock().clone();
        let ws_url = if role == "slave" {
            if let Some(ref addr) = master_addr {
                format!("ws://{addr}")
            } else {
                format!("ws://{local_ip}:{ws_port}")
            }
        } else {
            format!("ws://{local_ip}:{ws_port}")
        };

        LanSyncStatus {
            role,
            room_code,
            local_ip,
            ws_port,
            tcp_port: ws_port,
            ws_url,
            connected: self.connected.load(Ordering::Acquire),
            connected_peers,
            peers,
            master_addr,
            last_error: self.last_error.lock().clone(),
        }
    }

    fn emit_status(&self, app: &AppHandle) {
        let st = self.status();
        let _ = app.emit("pulso://lan-sync-peers", st.connected_peers);
        let _ = app.emit("pulso://lan-sync-status", st);
    }

    pub fn stop(&self) {
        self.running.store(false, Ordering::Release);
        self.connected.store(false, Ordering::Release);
        if let Some(tx) = self.shutdown_tx.lock().take() {
            let _ = tx.send(true);
        }
        *self.role.lock() = "off".to_string();
        self.peers.lock().clear();
        *self.master_addr.lock() = None;
        *self.last_error.lock() = None;
    }

    /// Broadcasts a real-time sync message from Master to all connected WebSocket Slaves.
    pub fn broadcast(&self, mut msg: LanSyncMessage) {
        if msg.room_code.is_empty() {
            msg.room_code = self.room_code.lock().clone();
        }
        if msg.timestamp_ms == 0 {
            msg.timestamp_ms = now_ms();
        }
        if matches!(
            msg.kind.as_str(),
            "play" | "pause" | "stop" | "seek" | "load_song" | "song_change" | "trigger_section" | "section_jump" | "loop_vamp"
        ) {
            let mut last = self.last_transport.lock();
            if msg.position_sec.is_some() {
                last.position_sec = msg.position_sec;
            }
            if msg.bar.is_some() {
                last.bar = msg.bar;
            }
            if msg.bpm.is_some() {
                last.bpm = msg.bpm;
            }
            if msg.song_id.is_some() {
                last.song_id = msg.song_id.clone();
            }
            if msg.section_id.is_some() {
                last.section_id = msg.section_id.clone();
            }
        }
        if self.running.load(Ordering::Acquire) && self.role.lock().as_str() == "master" {
            if let Ok(json) = serde_json::to_string(&msg) {
                let _ = self.tx.send(json);
            }
        }
    }

    /// Starts the native RFC 6455 WebSocket Master Server (default port 8787)
    /// + 1s heartbeat loop + UDP auto-discovery beacon (port 47832).
    pub async fn start_master(
        &self,
        app: AppHandle,
        room_code: String,
        device_name: String,
        port: Option<u16>,
    ) -> Result<LanSyncStatus, String> {
        self.stop();
        tokio::time::sleep(Duration::from_millis(50)).await;

        let safe_port = match port.unwrap_or(LAN_SYNC_WS_PORT) {
            p if p >= 1024 => p,
            _ => LAN_SYNC_WS_PORT,
        };

        let bind_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), safe_port);
        let listener = TcpListener::bind(bind_addr).await.map_err(|e| {
            let err = format!("No se pudo abrir servidor WebSocket LAN en puerto {safe_port}: {e}");
            *self.last_error.lock() = Some(err.clone());
            err
        })?;

        let (shutdown_tx, shutdown_rx) = watch::channel(false);
        *self.shutdown_tx.lock() = Some(shutdown_tx);
        self.ws_port.store(safe_port, Ordering::Release);
        self.running.store(true, Ordering::Release);
        self.connected.store(true, Ordering::Release);
        *self.role.lock() = "master".to_string();
        *self.room_code.lock() = room_code.clone();
        self.peers.lock().clear();
        let local_ip = detect_local_ipv4();
        *self.master_addr.lock() = Some(format!("{local_ip}:{safe_port}"));
        *self.last_error.lock() = None;
        {
            let mut last = self.last_transport.lock();
            last.room_code = room_code.clone();
            last.sender_name = device_name.clone();
        }

        self.emit_status(&app);

        // 1) WebSocket accept loop (max 3 Receivers = 4 PCs total)
        let this_accept = self.clone();
        let app_accept = app.clone();
        let mut shutdown_accept = shutdown_rx.clone();
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    changed = shutdown_accept.changed() => {
                        if changed.is_err() || *shutdown_accept.borrow() {
                            break;
                        }
                    }
                    accept_res = listener.accept() => {
                        let Ok((mut stream, peer_addr)) = accept_res else {
                            tokio::time::sleep(Duration::from_millis(60)).await;
                            continue;
                        };
                        let _ = stream.set_nodelay(true);

                        let peer_count = this_accept.peers.lock().len();
                        if peer_count >= MAX_SLAVE_PEERS {
                            let resp = "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 4\r\nConnection: close\r\n\r\nFULL";
                            let _ = stream.write_all(resp.as_bytes()).await;
                            continue;
                        }

                        let headers = match read_http_headers(&mut stream).await {
                            Ok(h) => h,
                            Err(_) => continue,
                        };
                        let Some(ws_key) = extract_ws_key(&headers) else {
                            let resp = "HTTP/1.1 400 Bad Request\r\nContent-Length: 11\r\nConnection: close\r\n\r\nBad Upgrade";
                            let _ = stream.write_all(resp.as_bytes()).await;
                            continue;
                        };
                        let accept = ws_accept_key(&ws_key);
                        let upgrade_resp = format!(
                            "HTTP/1.1 101 Switching Protocols\r\n\
                             Upgrade: websocket\r\n\
                             Connection: Upgrade\r\n\
                             Sec-WebSocket-Accept: {accept}\r\n\r\n"
                        );
                        if stream.write_all(upgrade_resp.as_bytes()).await.is_err() {
                            continue;
                        }
                        let _ = stream.flush().await;

                        let peer_seq = this_accept.peer_seq.fetch_add(1, Ordering::Relaxed);
                        let peer_id = format!("slave-{peer_seq}");
                        let peer_ip = peer_addr.ip().to_string();
                        let now = now_ms();
                        {
                            this_accept.peers.lock().insert(
                                peer_id.clone(),
                                LanSyncPeer {
                                    id: peer_id.clone(),
                                    name: format!("Receptora {peer_seq}"),
                                    ip: peer_ip.clone(),
                                    role: "slave".to_string(),
                                    connected_at_ms: now,
                                    last_seen_ms: now,
                                    latency_ms: 1,
                                },
                            );
                        }
                        this_accept.emit_status(&app_accept);

                        let (mut reader, writer) = stream.into_split();
                        let writer = Arc::new(tokio::sync::Mutex::new(writer));
                        let mut rx = this_accept.tx.subscribe();
                        let this_w = this_accept.clone();
                        let this_r = this_accept.clone();
                        let app_r = app_accept.clone();
                        let peer_id_r = peer_id.clone();
                        let mut shutdown_w = shutdown_accept.clone();
                        let mut shutdown_r = shutdown_accept.clone();
                        let writer_r = Arc::clone(&writer);

                        // Send initial state snapshot immediately upon connect
                        let init_json = {
                            let mut snap = this_accept.last_transport.lock().clone();
                            snap.kind = "heartbeat".to_string();
                            snap.timestamp_ms = now_ms();
                            serde_json::to_string(&snap).ok()
                        };
                        if let Some(json) = init_json {
                            let frame = encode_ws_frame(0x01, json.as_bytes(), false);
                            let mut w = writer.lock().await;
                            let _ = w.write_all(&frame).await;
                        }

                        // Writer task: forward Master broadcasts as unmasked WS text frames
                        tokio::spawn(async move {
                            loop {
                                tokio::select! {
                                    changed = shutdown_w.changed() => {
                                        if changed.is_err() || *shutdown_w.borrow() {
                                            break;
                                        }
                                    }
                                    recv = rx.recv() => {
                                        match recv {
                                            Ok(json) => {
                                                let frame = encode_ws_frame(0x01, json.as_bytes(), false);
                                                let mut w = writer.lock().await;
                                                if w.write_all(&frame).await.is_err() {
                                                    break;
                                                }
                                            }
                                            Err(broadcast::error::RecvError::Lagged(_)) => continue,
                                            Err(_) => break,
                                        }
                                    }
                                }
                                if !this_w.running.load(Ordering::Acquire) {
                                    break;
                                }
                            }
                        });

                        // Reader task: process hello/pong/md_command and track disconnects
                        tokio::spawn(async move {
                            loop {
                                tokio::select! {
                                    changed = shutdown_r.changed() => {
                                        if changed.is_err() || *shutdown_r.borrow() {
                                            break;
                                        }
                                    }
                                    frame_res = tokio::time::timeout(Duration::from_secs(6), read_ws_frame(&mut reader)) => {
                                        match frame_res {
                                            Ok(Ok(WsIncoming::Text(txt))) => {
                                                let seen_now = now_ms();
                                                if let Ok(msg) = serde_json::from_str::<LanSyncMessage>(&txt) {
                                                    let mut should_emit = false;
                                                    {
                                                        let mut peers = this_r.peers.lock();
                                                        if let Some(p) = peers.get_mut(&peer_id_r) {
                                                            p.last_seen_ms = seen_now;
                                                            if !msg.sender_name.trim().is_empty() && p.name != msg.sender_name {
                                                                p.name = msg.sender_name.trim().to_string();
                                                                should_emit = true;
                                                            }
                                                            if msg.kind == "pong" && msg.timestamp_ms > 0 {
                                                                p.latency_ms = seen_now.saturating_sub(msg.timestamp_ms).clamp(1, 999);
                                                                should_emit = true;
                                                            }
                                                        }
                                                    }
                                                    if msg.kind == "md_command" {
                                                        let _ = app_r.emit("pulso://lan-md-command", msg);
                                                    }
                                                    if should_emit {
                                                        this_r.emit_status(&app_r);
                                                    }
                                                }
                                            }
                                            Ok(Ok(WsIncoming::Ping(payload))) => {
                                                let pong = encode_ws_frame(0x0A, &payload, false);
                                                let mut w = writer_r.lock().await;
                                                let _ = w.write_all(&pong).await;
                                            }
                                            Ok(Ok(WsIncoming::Pong)) => {
                                                let mut peers = this_r.peers.lock();
                                                if let Some(p) = peers.get_mut(&peer_id_r) {
                                                    p.last_seen_ms = now_ms();
                                                }
                                            }
                                            Ok(Ok(WsIncoming::Close)) | Ok(Err(_)) => break,
                                            Err(_) => {
                                                // Watchdog timeout: peer stopped sending heartbeats/pongs
                                                let expired = this_r
                                                    .peers
                                                    .lock()
                                                    .get(&peer_id_r)
                                                    .map(|p| now_ms().saturating_sub(p.last_seen_ms) > 10_000)
                                                    .unwrap_or(true);
                                                if expired {
                                                    break;
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            this_r.peers.lock().remove(&peer_id_r);
                            this_r.emit_status(&app_r);
                        });
                    }
                }
            }
        });

        // 2) Master 1-second heartbeat broadcaster
        let this_hb = self.clone();
        let mut shutdown_hb = shutdown_rx.clone();
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(Duration::from_secs(1));
            loop {
                tokio::select! {
                    changed = shutdown_hb.changed() => {
                        if changed.is_err() || *shutdown_hb.borrow() {
                            break;
                        }
                    }
                    _ = ticker.tick() => {
                        if !this_hb.running.load(Ordering::Acquire) {
                            break;
                        }
                        let mut hb = this_hb.last_transport.lock().clone();
                        hb.kind = "heartbeat".to_string();
                        hb.timestamp_ms = now_ms();
                        if let Ok(json) = serde_json::to_string(&hb) {
                            let _ = this_hb.tx.send(json);
                        }
                    }
                }
            }
        });

        // 3) UDP Broadcast beacon so Slaves auto-discover Master without typing an IP
        let running_beacon = Arc::clone(&self.running);
        let beacon_room = room_code;
        let beacon_name = device_name;
        let mut shutdown_beacon = shutdown_rx;
        tokio::spawn(async move {
            let Ok(sock) = UdpSocket::bind("0.0.0.0:0").await else {
                return;
            };
            let _ = sock.set_broadcast(true);
            let target = format!("255.255.255.255:{LAN_DISCOVERY_UDP_PORT}");
            while running_beacon.load(Ordering::Acquire) {
                let msg = serde_json::json!({
                    "service": "pulso-lan-master",
                    "roomCode": beacon_room,
                    "name": beacon_name,
                    "wsPort": safe_port,
                    "tcpPort": safe_port,
                    "timestampMs": now_ms()
                })
                .to_string();
                let _ = sock.send_to(msg.as_bytes(), &target).await;
                tokio::select! {
                    changed = shutdown_beacon.changed() => {
                        if changed.is_err() || *shutdown_beacon.borrow() {
                            break;
                        }
                    }
                    _ = tokio::time::sleep(Duration::from_millis(1500)) => {}
                }
            }
        });

        Ok(self.status())
    }

    /// Starts Slave (Receptora) mode: connects over RFC 6455 WebSocket to Master IP (or auto-discovers
    /// via UDP beacon) with automatic watchdog reconnection.
    pub async fn start_slave(
        &self,
        app: AppHandle,
        room_code: String,
        master_ip: Option<String>,
        device_name: Option<String>,
        port: Option<u16>,
    ) -> Result<LanSyncStatus, String> {
        self.stop();
        tokio::time::sleep(Duration::from_millis(50)).await;

        let safe_port = match port.unwrap_or(LAN_SYNC_WS_PORT) {
            p if p >= 1024 => p,
            _ => LAN_SYNC_WS_PORT,
        };
        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
        *self.shutdown_tx.lock() = Some(shutdown_tx);
        self.ws_port.store(safe_port, Ordering::Release);
        self.running.store(true, Ordering::Release);
        self.connected.store(false, Ordering::Release);
        *self.role.lock() = "slave".to_string();
        *self.room_code.lock() = room_code.clone();
        self.peers.lock().clear();
        *self.last_error.lock() = None;

        let slave_name = device_name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Receptora".to_string());

        let this_slave = self.clone();
        let app_slave = app.clone();
        this_slave.emit_status(&app_slave);

        tokio::spawn(async move {
            let mut backoff_ms = 1000u64;
            while this_slave.running.load(Ordering::Acquire) {
                if *shutdown_rx.borrow() {
                    break;
                }

                // Resolve Master WebSocket host:port (explicit IP/ws:// URL or UDP auto-discovery)
                let resolved_addr = if let Some(ref raw_ip) = master_ip.as_ref().filter(|s| !s.trim().is_empty()) {
                    let cleaned = raw_ip
                        .trim()
                        .trim_start_matches("ws://")
                        .trim_start_matches("wss://")
                        .split('/')
                        .next()
                        .unwrap_or("")
                        .trim();
                    if cleaned.is_empty() {
                        None
                    } else if cleaned.contains(':') {
                        Some(cleaned.to_string())
                    } else {
                        Some(format!("{cleaned}:{safe_port}"))
                    }
                } else {
                    discover_master_udp(&room_code, Duration::from_millis(1800)).await
                };

                let Some(addr) = resolved_addr else {
                    *this_slave.last_error.lock() = Some("Buscando Master en red local…".to_string());
                    this_slave.emit_status(&app_slave);
                    tokio::select! {
                        changed = shutdown_rx.changed() => {
                            if changed.is_err() || *shutdown_rx.borrow() { break; }
                        }
                        _ = tokio::time::sleep(Duration::from_millis(900)) => {}
                    }
                    continue;
                };

                *this_slave.master_addr.lock() = Some(addr.clone());

                let connect_res = tokio::time::timeout(
                    Duration::from_millis(2200),
                    TcpStream::connect(&addr),
                )
                .await;
                let mut stream = match connect_res {
                    Ok(Ok(s)) => s,
                    _ => {
                        *this_slave.last_error.lock() = Some(format!("Sin respuesta en ws://{addr} — reintentando…"));
                        this_slave.connected.store(false, Ordering::Release);
                        this_slave.emit_status(&app_slave);
                        tokio::select! {
                            changed = shutdown_rx.changed() => {
                                if changed.is_err() || *shutdown_rx.borrow() { break; }
                            }
                            _ = tokio::time::sleep(Duration::from_millis(backoff_ms)) => {}
                        }
                        backoff_ms = (backoff_ms + 800).min(5000);
                        continue;
                    }
                };
                let _ = stream.set_nodelay(true);

                // RFC 6455 Client Upgrade Handshake
                let mut key_bytes = [0u8; 16];
                rand::thread_rng().fill_bytes(&mut key_bytes);
                let ws_key = BASE64.encode(key_bytes);
                let req = format!(
                    "GET / HTTP/1.1\r\n\
                     Host: {addr}\r\n\
                     Upgrade: websocket\r\n\
                     Connection: Upgrade\r\n\
                     Sec-WebSocket-Key: {ws_key}\r\n\
                     Sec-WebSocket-Version: 13\r\n\r\n"
                );
                if stream.write_all(req.as_bytes()).await.is_err() {
                    continue;
                }
                let ok_upgrade = read_http_headers(&mut stream)
                    .await
                    .map(|h| h.contains("101"))
                    .unwrap_or(false);
                if !ok_upgrade {
                    *this_slave.last_error.lock() = Some(format!("Servidor en {addr} rechazó WebSocket"));
                    this_slave.emit_status(&app_slave);
                    tokio::time::sleep(Duration::from_millis(1500)).await;
                    continue;
                }

                // Connected!
                backoff_ms = 1000;
                let (mut reader, mut writer) = stream.into_split();
                let hello = serde_json::to_string(&LanSyncMessage {
                    kind: "hello".to_string(),
                    room_code: room_code.clone(),
                    sender_name: slave_name.clone(),
                    timestamp_ms: now_ms(),
                    position_sec: None,
                    bar: None,
                    bpm: None,
                    song_id: None,
                    section_id: None,
                    payload_json: None,
                })
                .unwrap_or_default();
                let _ = writer.write_all(&encode_ws_frame(0x01, hello.as_bytes(), true)).await;

                this_slave.connected.store(true, Ordering::Release);
                *this_slave.last_error.lock() = None;
                {
                    let now = now_ms();
                    let ip_only = addr.split(':').next().unwrap_or(&addr).to_string();
                    let mut peers = this_slave.peers.lock();
                    peers.clear();
                    peers.insert(
                        "master".to_string(),
                        LanSyncPeer {
                            id: "master".to_string(),
                            name: "PC Master".to_string(),
                            ip: ip_only,
                            role: "master".to_string(),
                            connected_at_ms: now,
                            last_seen_ms: now,
                            latency_ms: 1,
                        },
                    );
                }
                this_slave.emit_status(&app_slave);

                loop {
                    tokio::select! {
                        changed = shutdown_rx.changed() => {
                            if changed.is_err() || *shutdown_rx.borrow() {
                                break;
                            }
                        }
                        frame_res = tokio::time::timeout(Duration::from_secs(4), read_ws_frame(&mut reader)) => {
                            match frame_res {
                                Ok(Ok(WsIncoming::Text(txt))) => {
                                    if let Ok(msg) = serde_json::from_str::<LanSyncMessage>(&txt) {
                                        let now = now_ms();
                                        {
                                            let mut peers = this_slave.peers.lock();
                                            if let Some(p) = peers.get_mut("master") {
                                                p.last_seen_ms = now;
                                                if !msg.sender_name.trim().is_empty() {
                                                    p.name = msg.sender_name.trim().to_string();
                                                }
                                            }
                                        }
                                        if msg.kind == "heartbeat" {
                                            // Reply pong so Master calculates real RTT latency
                                            let pong = serde_json::to_string(&LanSyncMessage {
                                                kind: "pong".to_string(),
                                                room_code: room_code.clone(),
                                                sender_name: slave_name.clone(),
                                                timestamp_ms: msg.timestamp_ms,
                                                position_sec: None,
                                                bar: None,
                                                bpm: None,
                                                song_id: None,
                                                section_id: None,
                                                payload_json: None,
                                            })
                                            .unwrap_or_default();
                                            let _ = writer.write_all(&encode_ws_frame(0x01, pong.as_bytes(), true)).await;
                                        }
                                        let _ = app_slave.emit("pulso://lan-sync-event", msg);
                                    }
                                }
                                Ok(Ok(WsIncoming::Ping(payload))) => {
                                    let _ = writer.write_all(&encode_ws_frame(0x0A, &payload, true)).await;
                                }
                                Ok(Ok(WsIncoming::Pong)) => {}
                                Ok(Ok(WsIncoming::Close)) | Ok(Err(_)) => break,
                                Err(_) => {
                                    // Watchdog: if Master silent for >6s, force reconnect
                                    let silent = this_slave
                                        .peers
                                        .lock()
                                        .get("master")
                                        .map(|p| now_ms().saturating_sub(p.last_seen_ms) > 6_000)
                                        .unwrap_or(true);
                                    if silent {
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }

                this_slave.connected.store(false, Ordering::Release);
                this_slave.peers.lock().clear();
                *this_slave.last_error.lock() = Some("Conexión perdida con Master — reconectando…".to_string());
                this_slave.emit_status(&app_slave);
                if this_slave.running.load(Ordering::Acquire) {
                    tokio::time::sleep(Duration::from_millis(800)).await;
                }
            }
        });

        Ok(self.status())
    }
}

async fn discover_master_udp(expected_room: &str, max_wait: Duration) -> Option<String> {
    let sock = UdpSocket::bind(("0.0.0.0", LAN_DISCOVERY_UDP_PORT)).await.ok()?;
    let mut buf = [0u8; 1024];
    match tokio::time::timeout(max_wait, sock.recv_from(&mut buf)).await {
        Ok(Ok((len, src))) => {
            let txt = std::str::from_utf8(&buf[..len]).ok()?;
            let v: serde_json::Value = serde_json::from_str(txt).ok()?;
            if v.get("service").and_then(|s| s.as_str()) != Some("pulso-lan-master") {
                return None;
            }
            let room = v.get("roomCode").and_then(|s| s.as_str()).unwrap_or("");
            if !expected_room.is_empty()
                && !room.is_empty()
                && !room.eq_ignore_ascii_case(expected_room)
            {
                return None;
            }
            let port = v
                .get("wsPort")
                .or_else(|| v.get("tcpPort"))
                .and_then(|p| p.as_u64())
                .unwrap_or(LAN_SYNC_WS_PORT as u64) as u16;
            Some(format!("{}:{port}", src.ip()))
        }
        _ => None,
    }
}
