//! Lightweight local-network HTTP + SSE Stage View & Role Teleprompter server for musicians.
//!
//! Runs exclusively on Tokio background tasks — NEVER touches the real-time `cpal` audio callback.
//! Serves self-contained dark high-contrast mobile/tablet web views on port `8080`:
//! - `/` or `/stage` (general confidence monitor)
//! - `/stage?role=singer` (large lyrics + active section + key)
//! - `/stage?role=band` (chords + section countdown + guitarist/keys notes + beat dots)
//! - `/stage?role=md` (section flow + countdown + MD notes + next song)
//! Zero external crates required (reuses `tokio` + `serde_json` + `parking_lot`).

use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::Arc;
use std::time::Duration;

use parking_lot::{Mutex, RwLock};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StageLyricLine {
    #[serde(default)]
    pub section_tag: String,
    #[serde(default)]
    pub bar: u32,
    #[serde(default)]
    pub chords: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub note_singer: String,
    #[serde(default)]
    pub note_guitar: String,
    #[serde(default)]
    pub note_keys: String,
    #[serde(default)]
    pub note_md: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageViewSnapshot {
    pub song_title: String,
    pub song_key: String,
    pub bpm: f64,
    pub meter: String,
    pub active_section: String,
    pub active_section_color: String,
    pub next_section: String,
    pub bars_until_next: u32,
    pub current_bar: u32,
    pub total_bars: u32,
    pub display_beat: u32,
    pub is_playing: bool,
    pub vamp_mode: bool,
    pub next_song_title: String,
    pub next_song_key: String,
    #[serde(default)]
    pub lyrics_lines: Vec<StageLyricLine>,
}

impl Default for StageViewSnapshot {
    fn default() -> Self {
        Self {
            song_title: "Pulso en espera".to_string(),
            song_key: "—".to_string(),
            bpm: 120.0,
            meter: "4/4".to_string(),
            active_section: "LISTO".to_string(),
            active_section_color: "#F59E0B".to_string(),
            next_section: "—".to_string(),
            bars_until_next: 0,
            current_bar: 1,
            total_bars: 1,
            display_beat: 1,
            is_playing: false,
            vamp_mode: false,
            next_song_title: "Fin del setlist".to_string(),
            next_song_key: "".to_string(),
            lyrics_lines: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageServerStatus {
    pub running: bool,
    pub port: u16,
    pub local_ip: String,
    pub url: String,
    pub last_error: Option<String>,
}

struct StageServerInner {
    running: AtomicBool,
    port: AtomicU16,
    snapshot: RwLock<StageViewSnapshot>,
    tx: watch::Sender<String>,
    shutdown: Mutex<Option<watch::Sender<bool>>>,
    last_error: RwLock<Option<String>>,
}

#[derive(Clone)]
pub struct NativeStageServer {
    inner: Arc<StageServerInner>,
}

impl Default for NativeStageServer {
    fn default() -> Self {
        Self::new()
    }
}

impl NativeStageServer {
    pub fn new() -> Self {
        let initial = StageViewSnapshot::default();
        let initial_json = serde_json::to_string(&initial).unwrap_or_else(|_| "{}".to_string());
        let (tx, _rx) = watch::channel(initial_json);
        Self {
            inner: Arc::new(StageServerInner {
                running: AtomicBool::new(false),
                port: AtomicU16::new(8080),
                snapshot: RwLock::new(initial),
                tx,
                shutdown: Mutex::new(None),
                last_error: RwLock::new(None),
            }),
        }
    }

    /// Updates the confidence monitor & teleprompter snapshot outside the audio thread and notifies SSE clients.
    pub fn update_state(&self, snapshot: StageViewSnapshot) {
        if let Ok(json) = serde_json::to_string(&snapshot) {
            *self.inner.snapshot.write() = snapshot;
            let _ = self.inner.tx.send(json);
        }
    }

    pub fn status(&self) -> StageServerStatus {
        let running = self.inner.running.load(Ordering::Acquire);
        let port = self.inner.port.load(Ordering::Acquire);
        let local_ip = detect_local_ipv4();
        let url = format!("http://{}:{}", local_ip, port);
        StageServerStatus {
            running,
            port,
            local_ip,
            url,
            last_error: self.inner.last_error.read().clone(),
        }
    }

    pub fn stop(&self) {
        if let Some(shutdown_tx) = self.inner.shutdown.lock().take() {
            let _ = shutdown_tx.send(true);
        }
        self.inner.running.store(false, Ordering::Release);
    }

    /// Starts the lightweight HTTP + SSE server on `0.0.0.0:<port>`.
    pub fn start(&self, port: u16) -> StageServerStatus {
        let safe_port = if port < 1024 { 8080 } else { port };
        if self.inner.running.load(Ordering::Acquire) && self.inner.port.load(Ordering::Acquire) == safe_port {
            return self.status();
        }
        self.stop();

        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
        *self.inner.shutdown.lock() = Some(shutdown_tx);
        self.inner.port.store(safe_port, Ordering::Release);
        *self.inner.last_error.write() = None;

        let inner = Arc::clone(&self.inner);
        tauri::async_runtime::spawn(async move {
            let bind_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), safe_port);
            let listener = match TcpListener::bind(bind_addr).await {
                Ok(l) => l,
                Err(err) => {
                    *inner.last_error.write() = Some(format!("No se pudo abrir el puerto {}: {}", safe_port, err));
                    inner.running.store(false, Ordering::Release);
                    return;
                }
            };
            inner.running.store(true, Ordering::Release);

            loop {
                tokio::select! {
                    changed = shutdown_rx.changed() => {
                        if changed.is_err() || *shutdown_rx.borrow() {
                            break;
                        }
                    }
                    accept_res = listener.accept() => {
                        match accept_res {
                            Ok((stream, _peer)) => {
                                let client_inner = Arc::clone(&inner);
                                let mut client_shutdown = shutdown_rx.clone();
                                tokio::spawn(async move {
                                    let _ = handle_connection(stream, client_inner, &mut client_shutdown).await;
                                });
                            }
                            Err(_) => {
                                tokio::time::sleep(Duration::from_millis(80)).await;
                            }
                        }
                    }
                }
            }
            inner.running.store(false, Ordering::Release);
        });

        self.status()
    }
}

async fn handle_connection(
    mut stream: TcpStream,
    inner: Arc<StageServerInner>,
    shutdown_rx: &mut watch::Receiver<bool>,
) -> std::io::Result<()> {
    let mut buf = [0u8; 2048];
    let n = tokio::time::timeout(Duration::from_secs(5), stream.read(&mut buf))
        .await
        .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "read timeout"))??;
    if n == 0 {
        return Ok(());
    }
    let req = String::from_utf8_lossy(&buf[..n]);
    let first_line = req.lines().next().unwrap_or("");
    let path = first_line.split_whitespace().nth(1).unwrap_or("/");
    let route = path.split('?').next().unwrap_or("/");

    match route {
        "/events" => {
            let headers = concat!(
                "HTTP/1.1 200 OK\r\n",
                "Content-Type: text/event-stream; charset=utf-8\r\n",
                "Cache-Control: no-cache, no-transform\r\n",
                "Connection: keep-alive\r\n",
                "X-Accel-Buffering: no\r\n",
                "\r\n"
            );
            stream.write_all(headers.as_bytes()).await?;
            stream.flush().await?;

            let mut rx = inner.tx.subscribe();
            let current_json = rx.borrow().clone();
            let init_msg = format!("data: {}\n\n", current_json);
            stream.write_all(init_msg.as_bytes()).await?;
            stream.flush().await?;

            let mut keepalive = tokio::time::interval(Duration::from_secs(12));
            loop {
                tokio::select! {
                    changed = shutdown_rx.changed() => {
                        if changed.is_err() || *shutdown_rx.borrow() {
                            break;
                        }
                    }
                    update = rx.changed() => {
                        if update.is_err() {
                            break;
                        }
                        let payload = rx.borrow().clone();
                        let msg = format!("data: {}\n\n", payload);
                        if stream.write_all(msg.as_bytes()).await.is_err() {
                            break;
                        }
                        if stream.flush().await.is_err() {
                            break;
                        }
                    }
                    _ = keepalive.tick() => {
                        if stream.write_all(b": keepalive\n\n").await.is_err() {
                            break;
                        }
                    }
                }
            }
        }
        "/state" => {
            let body = inner.tx.borrow().clone();
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            stream.write_all(response.as_bytes()).await?;
            stream.flush().await?;
        }
        "/" | "/index.html" | "/stage" => {
            let body = STAGE_VIEW_HTML.as_bytes();
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-cache\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            stream.write_all(header.as_bytes()).await?;
            stream.write_all(body).await?;
            stream.flush().await?;
        }
        _ => {
            let body = "Not Found";
            let response = format!(
                "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            stream.write_all(response.as_bytes()).await?;
        }
    }

    Ok(())
}

/// Discovers the primary offline LAN IPv4 address without sending any network packets.
fn detect_local_ipv4() -> String {
    if let Ok(socket) = UdpSocket::bind("0.0.0.0:0") {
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
    }
    "127.0.0.1".to_string()
}

/// Self-contained dark high-contrast Stage View & Role Teleprompter (`/stage?role=singer|band|md`).
/// Uses `textContent` exclusively for all dynamic fields (zero XSS risk).
const STAGE_VIEW_HTML: &str = r#"<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<title>Pulso · Stage View</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { height: 100%; background: #050608; color: #F8FAFC; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; overflow: hidden; }
  .wrap { height: 100%; display: flex; flex-direction: column; justify-content: space-between; padding: 14px; gap: 10px; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 1px solid rgba(255,255,255,.12); padding-bottom: 10px; }
  .song-block { min-width: 0; }
  .eyebrow { font-size: 11px; letter-spacing: .15em; text-transform: uppercase; color: #94A3B8; font-weight: 700; }
  .song-title { font-size: clamp(20px, 4.5vw, 34px); font-weight: 900; color: #FFFFFF; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .role-tabs { display: flex; gap: 6px; margin-top: 6px; }
  .role-tabs a { text-decoration: none; font-size: 10px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; padding: 3px 9px; border-radius: 999px; border: 1px solid rgba(255,255,255,.14); color: #94A3B8; }
  .role-tabs a.active { background: #F59E0B; border-color: #F59E0B; color: #090A0D; }
  .key-badge { flex-shrink: 0; background: #F59E0B; color: #090A0D; border-radius: 14px; padding: 7px 16px; text-align: center; min-width: 76px; box-shadow: 0 0 24px rgba(245,158,11,.35); }
  .key-badge .klabel { font-size: 10px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; opacity: .75; }
  .key-badge .kval { font-size: clamp(24px, 5vw, 38px); font-weight: 900; line-height: 1; font-variant-numeric: tabular-nums; }
  .hero { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; border-radius: 20px; background: #0C0F16; border: 2px solid rgba(255,255,255,.12); padding: 16px; position: relative; transition: border-color .2s ease; overflow: hidden; }
  .status-row { position: absolute; top: 12px; left: 14px; right: 14px; display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }
  .pill { padding: 4px 10px; border-radius: 999px; background: rgba(255,255,255,.08); color: #CBD5E1; }
  .pill.live { background: #10B981; color: #04130D; }
  .pill.vamp { background: #EC4899; color: #FFFFFF; }
  .sec-label { font-size: clamp(38px, 10vw, 96px); font-weight: 950; line-height: .95; letter-spacing: .02em; text-transform: uppercase; word-break: break-word; }
  .countdown { margin-top: 10px; display: flex; align-items: baseline; justify-content: center; gap: 10px; }
  .count-num { font-size: clamp(40px, 10vw, 84px); font-weight: 900; line-height: 1; font-variant-numeric: tabular-nums; color: #38BDF8; }
  .count-txt { font-size: clamp(12px, 2.5vw, 18px); font-weight: 700; color: #94A3B8; text-transform: uppercase; letter-spacing: .08em; text-align: left; }
  .beats { display: flex; gap: 10px; margin-top: 12px; }
  .dot { width: 14px; height: 14px; border-radius: 50%; background: rgba(255,255,255,.14); transition: transform .08s, background .08s; }
  .dot.on { background: #F59E0B; transform: scale(1.25); box-shadow: 0 0 14px rgba(245,158,11,.8); }
  .lyrics-box { width: 100%; max-width: 900px; flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 36px 8px 6px; text-align: center; }
  .lyric-line { padding: 8px 14px; border-radius: 12px; background: rgba(255,255,255,.03); border: 1px solid transparent; transition: all .15s; }
  .lyric-line.active { background: rgba(245,158,11,.13); border-color: rgba(245,158,11,.55); }
  .lyric-chords { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: clamp(15px, 2.8vw, 24px); font-weight: 800; color: #38BDF8; margin-bottom: 3px; }
  .lyric-text { font-size: clamp(20px, 4.4vw, 38px); font-weight: 800; color: #FFFFFF; line-height: 1.2; }
  .lyric-note { font-size: 13px; color: #FBBF24; margin-top: 4px; font-weight: 600; }
  .bottom { display: flex; align-items: center; justify-content: space-between; gap: 12px; background: #0C0F16; border: 1px solid rgba(255,255,255,.1); border-radius: 14px; padding: 10px 14px; }
  .next-song { min-width: 0; }
  .next-title { font-size: clamp(14px, 3.2vw, 22px); font-weight: 800; color: #E2E8F0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .conn { font-size: 11px; font-weight: 700; color: #10B981; white-space: nowrap; }
  .conn.off { color: #F87171; }
  .hidden { display: none !important; }
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <div class="song-block">
      <div class="eyebrow" id="meta">PULSO STAGE VIEW · 120 BPM · 4/4</div>
      <div class="song-title" id="songTitle">Conectando…</div>
      <div class="role-tabs">
        <a href="/stage" id="tab-stage">Stage</a>
        <a href="/stage?role=singer" id="tab-singer">Cantante</a>
        <a href="/stage?role=band" id="tab-band">Banda</a>
        <a href="/stage?role=md" id="tab-md">MD</a>
      </div>
    </div>
    <div class="key-badge">
      <div class="klabel">TONO</div>
      <div class="kval" id="songKey">—</div>
    </div>
  </div>

  <div class="hero" id="hero">
    <div class="status-row">
      <span class="pill" id="playPill">EN ESPERA</span>
      <span class="pill" id="barPill">C. 1 / 1</span>
    </div>

    <div id="monitorCore">
      <div class="sec-label" id="activeSection">LISTO</div>
      <div class="countdown">
        <div class="count-num" id="barsLeft">—</div>
        <div class="count-txt" id="nextSectionTxt">SIGUIENTE CAMBIO</div>
      </div>
    </div>

    <div class="lyrics-box hidden" id="lyricsBox"></div>

    <div class="beats" id="beats">
      <span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="dot"></span>
    </div>
  </div>

  <div class="bottom">
    <div class="next-song">
      <div class="eyebrow">SIGUIENTE CANCIÓN</div>
      <div class="next-title" id="nextSong">—</div>
    </div>
    <div class="conn" id="connStatus">● EN LÍNEA</div>
  </div>
</div>
<script>
(function () {
  var params = new URLSearchParams(window.location.search);
  var role = (params.get('role') || 'stage').toLowerCase();
  var el = function (id) { return document.getElementById(id); };
  var tabId = (role === 'singer' || role === 'band' || role === 'md') ? ('tab-' + role) : 'tab-stage';
  if (el(tabId)) el(tabId).className = 'active';

  var showLyrics = role === 'singer' || role === 'band';
  if (showLyrics) {
    el('lyricsBox').classList.remove('hidden');
  }

  function renderLyrics(lines, curBar) {
    var box = el('lyricsBox');
    while (box.firstChild) box.removeChild(box.firstChild);
    if (!lines || !lines.length) {
      var empty = document.createElement('div');
      empty.className = 'lyric-note';
      empty.textContent = 'Sin letras cargadas para esta canción.';
      box.appendChild(empty);
      return;
    }
    var activeIdx = 0;
    for (var i = 0; i < lines.length; i++) {
      if ((lines[i].bar || 0) <= curBar) activeIdx = i;
    }
    var start = Math.max(0, activeIdx - 1);
    var end = Math.min(lines.length, start + 5);
    for (var j = start; j < end; j++) {
      var item = lines[j];
      var row = document.createElement('div');
      row.className = 'lyric-line' + (j === activeIdx ? ' active' : '');
      if (role === 'band' && item.chords) {
        var ch = document.createElement('div');
        ch.className = 'lyric-chords';
        ch.textContent = item.chords;
        row.appendChild(ch);
      }
      var tx = document.createElement('div');
      tx.className = 'lyric-text';
      tx.textContent = item.text || '';
      row.appendChild(tx);
      var noteTxt = role === 'singer' ? item.noteSinger : (item.noteGuitar || item.noteKeys || item.noteMd);
      if (noteTxt) {
        var nt = document.createElement('div');
        nt.className = 'lyric-note';
        nt.textContent = noteTxt;
        row.appendChild(nt);
      }
      box.appendChild(row);
    }
  }

  function apply(d) {
    if (!d) return;
    el('songTitle').textContent = d.songTitle || 'Sin canción';
    el('songKey').textContent = d.songKey || '—';
    var roleTag = role === 'singer' ? ' · CANTANTE' : role === 'band' ? ' · BANDA' : role === 'md' ? ' · DIRECTOR MD' : '';
    el('meta').textContent = 'PULSO' + roleTag + ' · ' + Math.round(d.bpm || 120) + ' BPM · ' + (d.meter || '4/4');
    el('activeSection').textContent = d.activeSection || 'LISTO';
    var color = /^#[0-9A-Fa-f]{3,8}$/.test(d.activeSectionColor || '') ? d.activeSectionColor : '#F59E0B';
    el('hero').style.borderColor = color;
    el('activeSection').style.color = color;
    var left = typeof d.barsUntilNext === 'number' ? d.barsUntilNext : 0;
    el('barsLeft').textContent = left > 0 ? String(left) : '—';
    el('nextSectionTxt').textContent = d.nextSection ? ('COMP. → ' + d.nextSection) : 'FIN DE CANCIÓN';
    el('barPill').textContent = 'C. ' + (d.currentBar || 1) + ' / ' + (d.totalBars || 1);
    var pp = el('playPill');
    if (d.vampMode) { pp.textContent = 'ESPONTÁNEO'; pp.className = 'pill vamp'; }
    else if (d.isPlaying) { pp.textContent = 'EN VIVO'; pp.className = 'pill live'; }
    else { pp.textContent = 'EN ESPERA'; pp.className = 'pill'; }
    var ns = d.nextSongTitle || 'Fin del setlist';
    if (d.nextSongKey) ns += ' (' + d.nextSongKey + ')';
    el('nextSong').textContent = ns;
    var dots = el('beats').children;
    var beatIdx = Math.max(0, ((d.displayBeat || 1) - 1) % 4);
    for (var i = 0; i < dots.length; i++) {
      dots[i].className = (d.isPlaying && i === beatIdx) ? 'dot on' : 'dot';
    }
    if (showLyrics) {
      el('monitorCore').className = 'hidden';
      renderLyrics(d.lyricsLines || [], d.currentBar || 1);
    } else if (role === 'md') {
      el('monitorCore').className = '';
      el('lyricsBox').classList.add('hidden');
    }
  }

  function setConn(ok) {
    var c = el('connStatus');
    c.textContent = ok ? '● EN LÍNEA' : '○ RECONECTANDO';
    c.className = ok ? 'conn' : 'conn off';
  }
  function connect() {
    if (typeof EventSource !== 'undefined') {
      var es = new EventSource('/events');
      es.onopen = function () { setConn(true); };
      es.onmessage = function (ev) {
        try { apply(JSON.parse(ev.data)); } catch (_) {}
      };
      es.onerror = function () {
        setConn(false);
        es.close();
        setTimeout(connect, 1800);
      };
    } else {
      setInterval(function () {
        fetch('/state').then(function (r) { return r.json(); }).then(function (d) { setConn(true); apply(d); }).catch(function () { setConn(false); });
      }, 400);
    }
  }
  fetch('/state').then(function (r) { return r.json(); }).then(apply).catch(function () {});
  connect();
})();
</script>
</body>
</html>
"#;
