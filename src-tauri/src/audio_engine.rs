//! Pulso Native Sample-Accurate Multitrack Audio Engine & Master Brain (Rust + cpal + symphonia)
//!
//! Single authoritative clock and audio engine when running inside Tauri v2:
//! - Sample-accurate playhead, musical grid (`bar`, `beat`, `BPM`, time signature)
//! - Real-time per-stem and Master dBFS RMS / Peak / Peak-Hold / Clip metering (0 to -60 dB)
//! - Lock-free `MasterCue` timeline scheduler that triggers FreeStyler (TCP 3332),
//!   ProPresenter (HTTP/OSC), OBS Studio (WebSocket v5), and LAN Slave PCs simultaneously
//!   without ever blocking the hardware audio callback.
//! - Optimal OS backends: ASIO/WASAPI (Windows), CoreAudio (macOS), JACK/ALSA (Linux), Oboe (Android/HarmonyOS).

use std::collections::HashMap;
use std::fs::File;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use anyhow::{anyhow, Context, Result};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, Host, HostId, SampleFormat, Stream, StreamConfig};
use parking_lot::{Mutex, RwLock};
use serde::{Deserialize, Serialize};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

const DB_FLOOR: f32 = -60.0;
const MIN_LINEAR: f32 = 0.001; // -60 dBFS
const MAX_METER_STEMS: usize = 64;
const DEFAULT_SCRATCH_FRAMES: usize = 4096;

#[inline]
fn contains_ascii_ci(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() || haystack.len() < needle.len() {
        return false;
    }
    haystack.windows(needle.len()).any(|w| w.eq_ignore_ascii_case(needle))
}

#[inline]
fn stem_is_pad(id: &str) -> bool {
    contains_ascii_ci(id.as_bytes(), b"pad")
}

#[inline]
fn stem_keep_during_vamp(id: &str) -> bool {
    let b = id.as_bytes();
    contains_ascii_ci(b, b"click")
        || contains_ascii_ci(b, b"pad")
        || contains_ascii_ci(b, b"metro")
}

#[inline]
fn linear_to_dbfs(linear: f32) -> f32 {
    if linear <= MIN_LINEAR {
        return DB_FLOOR;
    }
    (20.0 * linear.log10()).clamp(DB_FLOOR, 6.0)
}

#[inline]
fn dbfs_to_norm(db: f32) -> f32 {
    ((db.clamp(DB_FLOOR, 0.0) - DB_FLOOR) / -DB_FLOOR).clamp(0.0, 1.0)
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioInterfaceInfo {
    pub id: String,
    pub name: String,
    pub driver: String,
    pub channel_count: u16,
    pub sample_rates: Vec<u32>,
    pub connection: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeterSnapshot {
    pub rms: f32,
    pub peak: f32,
    pub peak_hold: f32,
    pub rms_db: f32,
    pub peak_db: f32,
    pub peak_hold_db: f32,
    pub clipped: bool,
}

impl Default for MeterSnapshot {
    fn default() -> Self {
        Self {
            rms: 0.0,
            peak: 0.0,
            peak_hold: 0.0,
            rms_db: DB_FLOOR,
            peak_db: DB_FLOOR,
            peak_hold_db: DB_FLOOR,
            clipped: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FreeStylerCuePayload {
    pub host: String,
    pub port: u16,
    pub code: u16,
    pub arg: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProPresenterCuePayload {
    pub host: String,
    pub port: u16,
    pub action: String,
    pub slide_index: u32,
    pub playlist_index: Option<u32>,
    pub osc_port: Option<u16>,
    pub use_osc: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QlcOscCuePayload {
    pub host: String,
    pub port: u16,
    pub address: String,
    pub value: f32,
}

/// Simultaneous multi-app timeline trigger executed directly by the Rust Master Brain.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MasterCueEvent {
    pub id: String,
    pub label: String,
    pub bar: f64,
    pub trigger_sec: f64,
    pub freestyler: Option<FreeStylerCuePayload>,
    pub propresenter: Option<ProPresenterCuePayload>,
    #[serde(default)]
    pub qlc: Option<QlcOscCuePayload>,
    #[serde(default)]
    pub qlc_scene_address: Option<String>,
    #[serde(default)]
    pub osc_address: Option<String>,
    #[serde(default)]
    pub osc_value: Option<f32>,
    pub obs_scene: Option<String>,
    pub sync_broadcast: Option<bool>,
}

#[derive(Debug, Clone)]
struct RuntimeMasterCue {
    event: MasterCueEvent,
    trigger_frame: u64,
    fired: bool,
    pending_dispatch: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClockMapEntry {
    pub start_sec: f64,
    pub bpm: f64,
    pub meter_numerator: u32,
    pub meter_denominator: u32,
}

#[derive(Debug, Clone)]
struct RuntimeClockPoint {
    start_frame: u64,
    bpm: f64,
    meter_num: u32,
    meter_den: u32,
    applied: bool,
}

fn default_unity_gain() -> f32 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StemPlaybackState {
    pub id: String,
    pub file_path: String,
    pub volume: f32,
    #[serde(default = "default_unity_gain")]
    pub bus_volume: f32,
    pub pan: f32,
    pub muted: bool,
    pub solo: bool,
    pub output_channels: Vec<usize>,
    pub sample_rate: u32,
    pub channels: usize,
    #[serde(skip)]
    pub pcm: Arc<Vec<f32>>,
    #[serde(skip)]
    pub meter: MeterSnapshot,
    #[serde(skip)]
    pub peak_hold_timestamp_ms: u64,
    #[serde(skip)]
    pub is_pad: bool,
    #[serde(skip)]
    pub keep_during_vamp: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineTelemetry {
    pub is_playing: bool,
    pub position_frames: u64,
    pub elapsed_seconds: f64,
    pub sample_rate: u32,
    pub active_channels: u16,
    pub backend_driver: String,
    pub bpm: f64,
    pub meter_numerator: u32,
    pub meter_denominator: u32,
    pub current_bar: f64,
    pub display_bar: u32,
    pub display_beat: u32,
    pub beat_progress: f64,
    pub loop_enabled: bool,
    pub loop_start_frame: u64,
    pub loop_end_frame: u64,
    pub master_meter: MeterSnapshot,
    pub master_peak_l: f32,
    pub master_peak_r: f32,
    pub active_deck_song_id: Option<String>,
    pub next_deck_song_id: Option<String>,
    pub next_deck_loading: bool,
    pub next_deck_ready: bool,
    pub stem_meters: HashMap<String, MeterSnapshot>,
}

/// Pre-decoded song deck stored in RAM for instant 0 ms gapless switching.
#[derive(Debug, Clone)]
pub struct AudioDeck {
    pub song_id: String,
    /// Pre-cloned copy moved into `deck_swapped_song_id` during RT auto-swap (zero allocation).
    pub song_id_notify: Option<String>,
    pub stems: Vec<StemPlaybackState>,
    pub total_frames: u64,
}

/// Shared lock-free / wait-free friendly runtime state for the audio callback.
struct SharedAudioState {
    is_playing: AtomicBool,
    playhead_frame: AtomicU64,
    sample_rate: AtomicU64,
    master_volume_bits: AtomicU32,
    master_gain_smooth_bits: AtomicU32,
    bpm_bits: AtomicU64,
    meter_num: AtomicU32,
    meter_den: AtomicU32,
    peak_hold_ms: AtomicU64,
    loop_enabled: AtomicBool,
    loop_start_frame: AtomicU64,
    loop_end_frame: AtomicU64,
    stems: RwLock<Vec<StemPlaybackState>>,
    master_meter: Mutex<MeterSnapshot>,
    master_hold_ts: AtomicU64,
    master_cues: RwLock<Vec<RuntimeMasterCue>>,
    has_pending_cues: AtomicBool,
    clock_map: RwLock<Vec<RuntimeClockPoint>>,
    last_frame_checked: AtomicU64,
    talkback_duck_bits: AtomicU32,
    vamp_enabled: AtomicBool,
    vamp_gain_smooth_bits: AtomicU32,
    master_peak_l_bits: AtomicU32,
    master_peak_r_bits: AtomicU32,
    fade_out_active: AtomicBool,
    fade_out_step_bits: AtomicU32,
    fade_out_gain_bits: AtomicU32,
    active_deck_song_id: RwLock<Option<String>>,
    active_deck_total_frames: AtomicU64,
    next_deck: RwLock<Option<AudioDeck>>,
    next_deck_song_id: RwLock<Option<String>>,
    next_deck_loading: AtomicBool,
    next_deck_ready: AtomicBool,
    next_deck_generation: AtomicU64,
    deck_swapped_song_id: Mutex<Option<String>>,
    stream_needs_reconnect: AtomicBool,
}

impl SharedAudioState {
    fn new(sample_rate: u32) -> Self {
        Self {
            is_playing: AtomicBool::new(false),
            playhead_frame: AtomicU64::new(0),
            sample_rate: AtomicU64::new(sample_rate as u64),
            master_volume_bits: AtomicU32::new(1.0_f32.to_bits()),
            master_gain_smooth_bits: AtomicU32::new(1.0_f32.to_bits()),
            bpm_bits: AtomicU64::new(120.0_f64.to_bits()),
            meter_num: AtomicU32::new(4),
            meter_den: AtomicU32::new(4),
            peak_hold_ms: AtomicU64::new(1500),
            loop_enabled: AtomicBool::new(false),
            loop_start_frame: AtomicU64::new(0),
            loop_end_frame: AtomicU64::new(0),
            stems: RwLock::new(Vec::new()),
            master_meter: Mutex::new(MeterSnapshot::default()),
            master_hold_ts: AtomicU64::new(0),
            master_cues: RwLock::new(Vec::new()),
            has_pending_cues: AtomicBool::new(false),
            clock_map: RwLock::new(Vec::new()),
            last_frame_checked: AtomicU64::new(0),
            talkback_duck_bits: AtomicU32::new(1.0_f32.to_bits()),
            vamp_enabled: AtomicBool::new(false),
            vamp_gain_smooth_bits: AtomicU32::new(1.0_f32.to_bits()),
            master_peak_l_bits: AtomicU32::new(0.0_f32.to_bits()),
            master_peak_r_bits: AtomicU32::new(0.0_f32.to_bits()),
            fade_out_active: AtomicBool::new(false),
            fade_out_step_bits: AtomicU32::new(0.0_f32.to_bits()),
            fade_out_gain_bits: AtomicU32::new(1.0_f32.to_bits()),
            active_deck_song_id: RwLock::new(None),
            active_deck_total_frames: AtomicU64::new(0),
            next_deck: RwLock::new(None),
            next_deck_song_id: RwLock::new(None),
            next_deck_loading: AtomicBool::new(false),
            next_deck_ready: AtomicBool::new(false),
            next_deck_generation: AtomicU64::new(0),
            deck_swapped_song_id: Mutex::new(None),
            stream_needs_reconnect: AtomicBool::new(false),
        }
    }

    #[inline]
    fn master_volume(&self) -> f32 {
        let v = f32::from_bits(self.master_volume_bits.load(Ordering::Relaxed));
        if v.is_finite() { v.clamp(0.0, 2.0) } else { 1.0 }
    }

    fn set_master_volume(&self, vol: f32) {
        if !vol.is_finite() {
            return;
        }
        let clamped = vol.clamp(0.0, 2.0);
        self.master_volume_bits
            .store(clamped.to_bits(), Ordering::Relaxed);
    }

    #[inline]
    fn bpm(&self) -> f64 {
        f64::from_bits(self.bpm_bits.load(Ordering::Relaxed)).clamp(30.0, 300.0)
    }

    fn set_clock_config(&self, bpm: f64, meter_num: u32, meter_den: u32, peak_hold_ms: Option<u64>) {
        self.bpm_bits
            .store(bpm.clamp(30.0, 300.0).to_bits(), Ordering::Relaxed);
        self.meter_num.store(meter_num.clamp(1, 16), Ordering::Relaxed);
        self.meter_den.store(meter_den.clamp(2, 16), Ordering::Relaxed);
        if let Some(ms) = peak_hold_ms {
            self.peak_hold_ms.store(ms, Ordering::Relaxed);
        }
    }
}

pub struct NativeAudioEngine {
    shared: Arc<SharedAudioState>,
    stream: Mutex<Option<Stream>>,
    active_driver: RwLock<String>,
    active_channels: RwLock<u16>,
    active_interface_id: RwLock<String>,
    active_buffer_size: AtomicU32,
    cached_devices: RwLock<HashMap<String, String>>,
    preloaded_songs: RwLock<HashMap<String, Vec<StemPlaybackState>>>,
    wake_lock_child: Mutex<Option<std::process::Child>>,
}

unsafe impl Send for NativeAudioEngine {}
unsafe impl Sync for NativeAudioEngine {}

impl Default for NativeAudioEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl NativeAudioEngine {
    pub fn new() -> Self {
        let driver = default_backend_label().to_string();
        Self {
            shared: Arc::new(SharedAudioState::new(48_000)),
            stream: Mutex::new(None),
            active_driver: RwLock::new(driver),
            active_channels: RwLock::new(2),
            active_interface_id: RwLock::new(String::new()),
            active_buffer_size: AtomicU32::new(256),
            cached_devices: RwLock::new(HashMap::new()),
            preloaded_songs: RwLock::new(HashMap::new()),
            wake_lock_child: Mutex::new(None),
        }
    }

    /// Sets MD Talkback monitor ducking factor (linear multiplier; 1.0 = off, ~0.398 = -8 dB).
    pub fn set_talkback_duck(&self, active: bool, duck_db: f32) {
        let linear = if active {
            let db = duck_db.clamp(-24.0, -1.0);
            10.0_f32.powf(db / 20.0).clamp(0.05, 1.0)
        } else {
            1.0
        };
        self.shared
            .talkback_duck_bits
            .store(linear.to_bits(), Ordering::Relaxed);
    }

    /// Prevents screen sleep / system suspend during live service using OS-native keep-awake.
    pub fn set_wake_lock(&self, enabled: bool) {
        let mut guard = self.wake_lock_child.lock();
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        if !enabled {
            return;
        }
        #[cfg(target_os = "macos")]
        {
            if let Ok(child) = std::process::Command::new("caffeinate")
                .args(["-di", "-w", &std::process::id().to_string()])
                .spawn()
            {
                *guard = Some(child);
            }
        }
        #[cfg(target_os = "linux")]
        {
            if let Ok(child) = std::process::Command::new("systemd-inhibit")
                .args(["--what=sleep:idle", "--who=Pulso", "--why=Servicio en vivo", "sleep", "86400"])
                .spawn()
            {
                *guard = Some(child);
            }
        }
        #[cfg(target_os = "windows")]
        {
            // Keep Windows awake safely without extra crates via hidden PowerShell ES_CONTINUOUS loop
            let script = "[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint esFlags);";
            let ps = format!(
                "$t=Add-Type -MemberDefinition '{}' -Name SleepGuard -PassThru; $t::SetThreadExecutionState(0x80000003); Start-Sleep 86400",
                script
            );
            if let Ok(child) = std::process::Command::new("powershell")
                .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
                .spawn()
            {
                *guard = Some(child);
            }
        }
    }

    /// Attempts to recover a disconnected USB audio interface stream automatically.
    /// Runs solely from the background supervisor thread (never on the real-time audio callback).
    pub fn check_and_reconnect_stream(&self) -> Option<Result<String, String>> {
        if !self.shared.stream_needs_reconnect.load(Ordering::Acquire) {
            return None;
        }
        let iface_id = self.active_interface_id.read().clone();
        let sr = self.shared.sample_rate.load(Ordering::Relaxed).max(44_100) as u32;
        let buf = self.active_buffer_size.load(Ordering::Relaxed).clamp(64, 2048);
        match self.configure_device(&iface_id, sr, buf) {
            Ok(_) => {
                self.shared.stream_needs_reconnect.store(false, Ordering::Release);
                log::info!("Interfaz USB de audio reconectada automáticamente.");
                Some(Ok(format!(
                    "Interfaz USB de audio reconectada ({}, {} Hz / {} samples).",
                    iface_id, sr, buf
                )))
            }
            Err(err) => {
                // Retry on next supervisor tick until USB interface comes back
                Some(Err(format!(
                    "Interfaz USB desconectada o error de stream ({}): {}",
                    iface_id, err
                )))
            }
        }
    }

    /// Drains `MasterCue` events flagged by the sample-accurate audio callback (zero RT allocations or dropped cues).
    pub fn drain_pending_master_cues(&self) -> Vec<MasterCueEvent> {
        if !self.shared.has_pending_cues.swap(false, Ordering::AcqRel) {
            return Vec::new();
        }
        let mut cues = self.shared.master_cues.write();
        let mut out = Vec::new();
        for c in cues.iter_mut() {
            if c.pending_dispatch {
                c.pending_dispatch = false;
                out.push(c.event.clone());
            }
        }
        out
    }

    /// Returns the song ID if a gapless `next_deck` → `active_deck` swap occurred since last poll.
    pub fn drain_deck_swapped_song_id(&self) -> Option<String> {
        self.shared.deck_swapped_song_id.lock().take()
    }

    /// Configures the authoritative musical clock (BPM, meter, Peak Hold duration).
    pub fn set_clock_config(
        &self,
        bpm: f64,
        meter_numerator: u32,
        meter_denominator: u32,
        peak_hold_ms: Option<u64>,
    ) {
        self.shared
            .set_clock_config(bpm, meter_numerator, meter_denominator, peak_hold_ms);
    }

    /// Loads per-segment BPM & time-signature changes (Medleys / Tempo Maps) aligned to exact hardware sample frames.
    pub fn set_clock_map(&self, entries: Vec<ClockMapEntry>) {
        let sr = self.shared.sample_rate.load(Ordering::Relaxed).max(1) as f64;
        let current_frame = self.shared.playhead_frame.load(Ordering::Relaxed);
        let mut runtime: Vec<RuntimeClockPoint> = entries
            .into_iter()
            .map(|e| RuntimeClockPoint {
                start_frame: (e.start_sec.max(0.0) * sr).round() as u64,
                bpm: e.bpm.clamp(30.0, 300.0),
                meter_num: e.meter_numerator.clamp(1, 16),
                meter_den: e.meter_denominator.clamp(2, 16),
                applied: false,
            })
            .collect();
        runtime.sort_by_key(|pt| pt.start_frame);

        // Immediately snap active clock to the latest point at or before the current playhead
        let mut active_pt: Option<(f64, u32, u32)> = None;
        for pt in runtime.iter_mut() {
            if pt.start_frame <= current_frame {
                pt.applied = true;
                active_pt = Some((pt.bpm, pt.meter_num, pt.meter_den));
            }
        }
        if let Some((bpm, num, den)) = active_pt {
            self.shared.set_clock_config(bpm, num, den, None);
        }
        *self.shared.clock_map.write() = runtime;
    }

    /// Loads the timeline's simultaneous `MasterCue` triggers aligned to exact hardware sample frames.
    pub fn set_master_cues(&self, cues: Vec<MasterCueEvent>) {
        let sr = self.shared.sample_rate.load(Ordering::Relaxed) as f64;
        let current_frame = self.shared.playhead_frame.load(Ordering::Relaxed);
        let runtime: Vec<RuntimeMasterCue> = cues
            .into_iter()
            .map(|event| {
                let trigger_frame = (event.trigger_sec.max(0.0) * sr).round() as u64;
                RuntimeMasterCue {
                    fired: trigger_frame < current_frame,
                    pending_dispatch: false,
                    trigger_frame,
                    event,
                }
            })
            .collect();
        self.shared.has_pending_cues.store(false, Ordering::Release);
        *self.shared.master_cues.write() = runtime;
    }

    /// Non-RT helper: returns the active QLC+ OSC scene address (and float value)
    /// for the latest `MasterCueEvent` at or before `frame`. Never called inside `mix_block_f32`.
    pub fn active_qlc_address_at_frame(&self, frame: u64) -> Option<(String, f32)> {
        let cues = self.shared.master_cues.read();
        let mut best: Option<(u64, String, f32)> = None;
        for cue in cues.iter() {
            if cue.trigger_frame <= frame {
                let candidate_addr = cue
                    .event
                    .qlc_scene_address
                    .as_deref()
                    .or(cue.event.osc_address.as_deref())
                    .or_else(|| cue.event.qlc.as_ref().map(|q| q.address.as_str()))
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                if let Some(addr) = candidate_addr {
                    let val = cue
                        .event
                        .osc_value
                        .or_else(|| cue.event.qlc.as_ref().map(|q| q.value))
                        .unwrap_or(1.0);
                    match &best {
                        Some((best_frame, _, _)) if cue.trigger_frame < *best_frame => {}
                        _ => {
                            best = Some((cue.trigger_frame, addr.to_string(), val));
                        }
                    }
                }
            }
        }
        best.map(|(_, addr, val)| (addr, val))
    }

    /// Non-RT helper: evaluates the active QLC+ OSC scene at the current `playhead_frame`.
    pub fn current_active_qlc_address(&self) -> Option<(String, f32)> {
        let frame = self.shared.playhead_frame.load(Ordering::Relaxed);
        self.active_qlc_address_at_frame(frame)
    }

    /// Non-RT helper: evaluates the active QLC+ OSC scene at a target timeline time in seconds.
    pub fn active_qlc_address_at_seconds(&self, target_sec: f64) -> Option<(String, f32)> {
        let sr = self.shared.sample_rate.load(Ordering::Relaxed) as f64;
        let frame = (target_sec.max(0.0) * sr).round() as u64;
        self.active_qlc_address_at_frame(frame)
    }

    /// Resets clip flags and peak-hold markers on Master and every stem.
    pub fn reset_clips(&self) {
        {
            let mut m = self.shared.master_meter.lock();
            m.clipped = false;
            m.peak_hold = 0.0;
            m.peak_hold_db = DB_FLOOR;
        }
        let mut stems = self.shared.stems.write();
        for st in stems.iter_mut() {
            st.meter.clipped = false;
            st.meter.peak_hold = 0.0;
            st.meter.peak_hold_db = DB_FLOOR;
        }
    }

    fn pick_preferred_host() -> Host {
        #[cfg(target_os = "windows")]
        {
            #[cfg(feature = "asio")]
            if let Ok(asio) = cpal::host_from_id(HostId::Asio) {
                if asio.output_devices().map(|mut d| d.next().is_some()).unwrap_or(false) {
                    return asio;
                }
            }
            if let Ok(wasapi) = cpal::host_from_id(HostId::Wasapi) {
                return wasapi;
            }
        }
        #[cfg(target_os = "linux")]
        {
            if let Ok(jack) = cpal::host_from_id(HostId::Jack) {
                if jack.output_devices().map(|mut d| d.next().is_some()).unwrap_or(false) {
                    return jack;
                }
            }
            if let Ok(alsa) = cpal::host_from_id(HostId::Alsa) {
                return alsa;
            }
        }
        #[cfg(target_os = "android")]
        {
            if let Ok(oboe) = cpal::host_from_id(HostId::Oboe) {
                return oboe;
            }
        }
        cpal::default_host()
    }

    fn candidate_hosts() -> Vec<Host> {
        let mut hosts = Vec::new();
        #[cfg(target_os = "windows")]
        {
            #[cfg(feature = "asio")]
            if let Ok(asio) = cpal::host_from_id(HostId::Asio) {
                hosts.push(asio);
            }
            if let Ok(wasapi) = cpal::host_from_id(HostId::Wasapi) {
                hosts.push(wasapi);
            }
        }
        #[cfg(target_os = "linux")]
        {
            if let Ok(jack) = cpal::host_from_id(HostId::Jack) {
                hosts.push(jack);
            }
            if let Ok(alsa) = cpal::host_from_id(HostId::Alsa) {
                hosts.push(alsa);
            }
        }
        #[cfg(target_os = "android")]
        {
            if let Ok(oboe) = cpal::host_from_id(HostId::Oboe) {
                hosts.push(oboe);
            }
        }
        if hosts.is_empty() {
            hosts.push(cpal::default_host());
        }
        hosts
    }

    pub fn detect_interfaces(&self) -> Result<Vec<AudioInterfaceInfo>> {
        let mut results = Vec::new();
        let mut seen_keys = std::collections::HashSet::new();
        let mut dev_map = self.cached_devices.write();
        dev_map.clear();

        for host in Self::candidate_hosts() {
            let driver = host_label(host.id());
            let host_slug = driver
                .to_lowercase()
                .replace(|c: char| !c.is_ascii_alphanumeric(), "-");
            let devices = match host.output_devices() {
                Ok(d) => d,
                Err(_) => continue,
            };

            for (idx, device) in devices.enumerate() {
                let name = device.name().unwrap_or_else(|_| format!("Salida {}", idx + 1));
                let dedup_key = format!("{}::{}", host_slug, name.to_lowercase());
                if !seen_keys.insert(dedup_key) {
                    continue;
                }
                let id = format!("{}-{}", host_slug, idx);
                let max_channels = device
                    .supported_output_configs()
                    .ok()
                    .and_then(|configs| configs.map(|c| c.channels()).max())
                    .unwrap_or(2);

                let sample_rates: Vec<u32> = device
                    .supported_output_configs()
                    .ok()
                    .map(|configs| {
                        let mut rates = Vec::new();
                        for c in configs {
                            let min_r = c.min_sample_rate().0;
                            let max_r = c.max_sample_rate().0;
                            for candidate in [44_100u32, 48_000, 96_000] {
                                if candidate >= min_r && candidate <= max_r && !rates.contains(&candidate) {
                                    rates.push(candidate);
                                }
                            }
                        }
                        if rates.is_empty() {
                            rates.push(48_000);
                        }
                        rates
                    })
                    .unwrap_or_else(|| vec![44_100, 48_000]);

                dev_map.insert(id.clone(), format!("{}|{}", host_slug, name));
                results.push(AudioInterfaceInfo {
                    id,
                    name,
                    driver: driver.to_string(),
                    channel_count: max_channels,
                    sample_rates,
                    connection: infer_connection_label(),
                });
            }
        }

        if results.is_empty() {
            results.push(AudioInterfaceInfo {
                id: "default-stereo".to_string(),
                name: "Salida Integrada".to_string(),
                driver: default_backend_label().to_string(),
                channel_count: 2,
                sample_rates: vec![44_100, 48_000],
                connection: infer_connection_label(),
            });
        }

        Ok(results)
    }

    pub fn configure_device(
        &self,
        interface_id: &str,
        sample_rate: u32,
        buffer_size: u32,
    ) -> Result<EngineTelemetry> {
        let cached = self.cached_devices.read().get(interface_id).cloned();
        let (wanted_host_slug, wanted_name) = match cached.as_deref().and_then(|s| s.split_once('|')) {
            Some((h, n)) => (Some(h.to_string()), Some(n.to_string())),
            None => (None, cached),
        };

        let host = if let Some(ref slug) = wanted_host_slug {
            Self::candidate_hosts()
                .into_iter()
                .find(|h| {
                    host_label(h.id())
                        .to_lowercase()
                        .replace(|c: char| !c.is_ascii_alphanumeric(), "-")
                        == *slug
                })
                .unwrap_or_else(Self::pick_preferred_host)
        } else {
            Self::pick_preferred_host()
        };

        let device: Device = if let Some(ref wanted) = wanted_name {
            host.output_devices()?
                .find(|d| d.name().ok().as_deref() == Some(wanted.as_str()))
                .or_else(|| host.default_output_device())
                .ok_or_else(|| anyhow!("No se encontró el dispositivo de audio seleccionado"))?
        } else {
            host.default_output_device()
                .ok_or_else(|| anyhow!("No hay dispositivo de audio predeterminado"))?
        };

        let supported = device
            .default_output_config()
            .context("Error leyendo configuración de salida de hardware")?;
        let out_channels = supported.channels();
        let actual_rate = if supported.sample_rate().0 == sample_rate {
            sample_rate
        } else {
            supported.sample_rate().0
        };

        let build_with_cfg = |cfg: &StreamConfig| -> Result<Stream> {
            let ch_count = out_channels as usize;
            let s = match supported.sample_format() {
                SampleFormat::F32 => {
                    let shared_cb = Arc::clone(&self.shared);
                    let shared_err = Arc::clone(&self.shared);
                    device.build_output_stream(
                        cfg,
                        move |out: &mut [f32], _| mix_block_f32(out, ch_count, &shared_cb),
                        move |err| {
                            log::error!("Error de stream de audio (marcando reconexión USB): {}", err);
                            shared_err.stream_needs_reconnect.store(true, Ordering::Release);
                        },
                        None,
                    )?
                }
                SampleFormat::I16 => {
                    let shared_cb = Arc::clone(&self.shared);
                    let shared_err = Arc::clone(&self.shared);
                    let safe_ch = ch_count.max(1);
                    let mut scratch = vec![0.0f32; DEFAULT_SCRATCH_FRAMES * safe_ch];
                    device.build_output_stream(
                        cfg,
                        move |out: &mut [i16], _| {
                            let step = (scratch.len() / safe_ch).max(1) * safe_ch;
                            let mut offset = 0;
                            while offset < out.len() {
                                let chunk_len = (out.len() - offset).min(step);
                                let tmp = &mut scratch[..chunk_len];
                                mix_block_f32(tmp, safe_ch, &shared_cb);
                                for (dst, src) in out[offset..offset + chunk_len].iter_mut().zip(tmp.iter()) {
                                    *dst = (src.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
                                }
                                offset += chunk_len;
                            }
                        },
                        move |err| {
                            log::error!("Error de stream de audio (marcando reconexión USB): {}", err);
                            shared_err.stream_needs_reconnect.store(true, Ordering::Release);
                        },
                        None,
                    )?
                }
                SampleFormat::U16 => {
                    let shared_cb = Arc::clone(&self.shared);
                    let shared_err = Arc::clone(&self.shared);
                    let safe_ch = ch_count.max(1);
                    let mut scratch = vec![0.0f32; DEFAULT_SCRATCH_FRAMES * safe_ch];
                    device.build_output_stream(
                        cfg,
                        move |out: &mut [u16], _| {
                            let step = (scratch.len() / safe_ch).max(1) * safe_ch;
                            let mut offset = 0;
                            while offset < out.len() {
                                let chunk_len = (out.len() - offset).min(step);
                                let tmp = &mut scratch[..chunk_len];
                                mix_block_f32(tmp, safe_ch, &shared_cb);
                                for (dst, src) in out[offset..offset + chunk_len].iter_mut().zip(tmp.iter()) {
                                    let s = (src.clamp(-1.0, 1.0) * 0.5 + 0.5) * u16::MAX as f32;
                                    *dst = s.clamp(0.0, u16::MAX as f32) as u16;
                                }
                                offset += chunk_len;
                            }
                        },
                        move |err| {
                            log::error!("Error de stream de audio (marcando reconexión USB): {}", err);
                            shared_err.stream_needs_reconnect.store(true, Ordering::Release);
                        },
                        None,
                    )?
                }
                other => return Err(anyhow!("Formato de audio no soportado aún: {:?}", other)),
            };
            Ok(s)
        };

        let stream_cfg = StreamConfig {
            channels: out_channels,
            sample_rate: cpal::SampleRate(actual_rate),
            buffer_size: cpal::BufferSize::Fixed(buffer_size.clamp(64, 2048)),
        };

        self.shared.sample_rate.store(actual_rate as u64, Ordering::Relaxed);
        *self.active_driver.write() = host_label(host.id()).to_string();
        *self.active_channels.write() = out_channels;
        *self.active_interface_id.write() = interface_id.to_string();
        self.active_buffer_size.store(buffer_size.clamp(64, 2048), Ordering::Relaxed);
        self.shared.stream_needs_reconnect.store(false, Ordering::Release);

        let stream = match build_with_cfg(&stream_cfg) {
            Ok(s) => s,
            Err(first_err) => {
                log::warn!(
                    "BufferSize::Fixed({}) falló ({}); reintentando con BufferSize::Default",
                    buffer_size,
                    first_err
                );
                let fallback_cfg = StreamConfig {
                    channels: out_channels,
                    sample_rate: cpal::SampleRate(actual_rate),
                    buffer_size: cpal::BufferSize::Default,
                };
                build_with_cfg(&fallback_cfg)?
            }
        };

        stream.play().context("No se pudo iniciar el stream de hardware")?;
        *self.stream.lock() = Some(stream);

        Ok(self.telemetry())
    }

    /// Ensures a live cpal output stream is active on the default hardware device.
    /// Prevents silent playback when Play is invoked before manual device selection.
    pub fn ensure_output_stream(&self) {
        if self.stream.lock().is_some() {
            return;
        }
        let sr = self.shared.sample_rate.load(Ordering::Relaxed).max(44_100) as u32;
        if let Err(err) = self.configure_device("", sr, 256) {
            log::error!("No se pudo abrir stream de audio por defecto: {}", err);
        }
    }

    pub fn load_stem_file(
        &self,
        stem_id: String,
        file_path: String,
        output_channels: Vec<usize>,
    ) -> Result<(u32, usize, f64)> {
        let (pcm, sample_rate, channels) = decode_audio_to_f32(Path::new(&file_path))?;
        let total_frames = pcm.len() / channels.max(1);
        let duration_sec = total_frames as f64 / sample_rate.max(1) as f64;

        let mut stems = self.shared.stems.write();
        if let Some(existing) = stems.iter_mut().find(|s| s.id == stem_id) {
            existing.file_path = file_path;
            existing.output_channels = output_channels;
            existing.sample_rate = sample_rate;
            existing.channels = channels;
            existing.pcm = Arc::new(pcm);
            existing.meter = MeterSnapshot::default();
        } else {
            let is_pad = stem_is_pad(&stem_id);
            let keep_during_vamp = stem_keep_during_vamp(&stem_id);
            stems.push(StemPlaybackState {
                id: stem_id,
                file_path,
                volume: 0.85,
                bus_volume: 1.0,
                pan: 0.0,
                muted: false,
                solo: false,
                output_channels,
                sample_rate,
                channels,
                pcm: Arc::new(pcm),
                meter: MeterSnapshot::default(),
                peak_hold_timestamp_ms: 0,
                is_pad,
                keep_during_vamp,
            });
        }

        let mut max_frames = 0u64;
        for s in stems.iter() {
            let f = (s.pcm.len() / s.channels.max(1)) as u64;
            if f > max_frames {
                max_frames = f;
            }
        }
        self.shared.active_deck_total_frames.store(max_frames, Ordering::Release);

        Ok((sample_rate, channels, duration_sec))
    }

    /// Asynchronous background RAM preload into `next_deck` (dedicated thread — zero audio thread jitter).
    /// Protected by an atomic generation token (`next_deck_generation`) so stale loader threads can
    /// never overwrite a newer queued song or clear its readiness flags.
    pub fn preload_next_deck_async(
        &self,
        song_id: String,
        entries: Vec<(String, String, Vec<usize>)>,
    ) {
        if entries.is_empty() {
            return;
        }
        if self.shared.next_deck_ready.load(Ordering::Acquire)
            && self.shared.next_deck_song_id.read().as_deref() == Some(song_id.as_str())
        {
            return;
        }
        let generation = self
            .shared
            .next_deck_generation
            .fetch_add(1, Ordering::AcqRel)
            .wrapping_add(1);
        self.shared.next_deck_ready.store(false, Ordering::Release);
        self.shared.next_deck_loading.store(true, Ordering::Release);
        *self.shared.next_deck.write() = None;
        *self.shared.next_deck_song_id.write() = Some(song_id.clone());

        let shared = Arc::clone(&self.shared);
        let target_song_id = song_id.clone();
        let spawn_res = std::thread::Builder::new()
            .name("pulso-next-deck-loader".to_string())
            .spawn(move || {
                // Pre-reserve headroom for preserved Ambient Pad stems so RT auto-swap never reallocates
                let mut loaded = Vec::with_capacity(entries.len() + 4);
                let mut max_frames = 0u64;
                for (stem_id, file_path, output_channels) in entries {
                    // Abort early if superseded by a newer preload or manual swap
                    if shared.next_deck_generation.load(Ordering::Acquire) != generation {
                        return;
                    }
                    if let Ok((pcm, sample_rate, channels)) = decode_audio_to_f32(Path::new(&file_path)) {
                        let f = (pcm.len() / channels.max(1)) as u64;
                        if f > max_frames {
                            max_frames = f;
                        }
                        let is_pad = stem_is_pad(&stem_id);
                        let keep_during_vamp = stem_keep_during_vamp(&stem_id);
                        loaded.push(StemPlaybackState {
                            id: stem_id,
                            file_path,
                            volume: 0.85,
                            bus_volume: 1.0,
                            pan: 0.0,
                            muted: false,
                            solo: false,
                            output_channels,
                            sample_rate,
                            channels,
                            pcm: Arc::new(pcm),
                            meter: MeterSnapshot::default(),
                            peak_hold_timestamp_ms: 0,
                            is_pad,
                            keep_during_vamp,
                        });
                    }
                }
                // Commit atomically only if this loader still owns the current generation token
                if shared.next_deck_generation.load(Ordering::Acquire) != generation {
                    return;
                }
                let mut deck_guard = shared.next_deck.write();
                if shared.next_deck_generation.load(Ordering::Acquire) != generation {
                    return;
                }
                if !loaded.is_empty() {
                    let song_id_notify = Some(target_song_id.clone());
                    let deck = AudioDeck {
                        song_id: target_song_id,
                        song_id_notify,
                        stems: loaded,
                        total_frames: max_frames,
                    };
                    *deck_guard = Some(deck);
                    drop(deck_guard);
                    shared.next_deck_loading.store(false, Ordering::Release);
                    shared.next_deck_ready.store(true, Ordering::Release);
                } else {
                    *deck_guard = None;
                    drop(deck_guard);
                    *shared.next_deck_song_id.write() = None;
                    shared.next_deck_ready.store(false, Ordering::Release);
                    shared.next_deck_loading.store(false, Ordering::Release);
                }
            });

        if spawn_res.is_err() {
            if self.shared.next_deck_generation.load(Ordering::Acquire) == generation {
                self.shared.next_deck_ready.store(false, Ordering::Release);
                self.shared.next_deck_loading.store(false, Ordering::Release);
                *self.shared.next_deck_song_id.write() = None;
            }
        }
    }

    /// Pre-decodes the next setlist song's stems into `next_deck` RAM slot (preserves existing invoke API).
    pub fn preload_song_stems(
        &self,
        song_id: String,
        entries: Vec<(String, String, Vec<usize>)>,
    ) -> Result<usize> {
        let count = entries.len();
        self.preload_next_deck_async(song_id, entries);
        Ok(count)
    }

    /// Performs an atomic 0 ms swap from `next_deck` → `active_deck` while keeping Ambient Pads uninterrupted.
    /// Safely returns `None` if `next_deck` is still decoding or not yet ready (prevents silence/panics/deadlocks).
    pub fn swap_next_deck_to_active(&self) -> Option<String> {
        if self.shared.next_deck_loading.load(Ordering::Acquire) {
            return None;
        }
        // Claim ownership of the ready deck atomically so RT auto-swap and manual swap can never race
        if self
            .shared
            .next_deck_ready
            .compare_exchange(true, false, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return None;
        }
        // Invalidate any lingering loader thread
        self.shared.next_deck_generation.fetch_add(1, Ordering::AcqRel);

        // Take the deck and immediately release `next_deck` lock (zero nested locks with `stems`)
        let next = self.shared.next_deck.write().take()?;
        let new_song_id = next.song_id;
        let new_total = next.total_frames;

        {
            let mut active = self.shared.stems.write();
            // Keep any active ambient-pad stem alive across song transition (zero cut!)
            let preserved_pads: Vec<StemPlaybackState> = active
                .iter()
                .filter(|s| s.is_pad)
                .cloned()
                .collect();
            let mut next_stems = next.stems;
            for pad in preserved_pads {
                if !next_stems.iter().any(|s| s.id == pad.id) {
                    next_stems.push(pad);
                }
            }
            *active = next_stems;
        }

        *self.shared.active_deck_song_id.write() = Some(new_song_id.clone());
        self.shared.active_deck_total_frames.store(new_total, Ordering::Release);
        self.shared.next_deck_loading.store(false, Ordering::Release);
        *self.shared.next_deck_song_id.write() = None;
        self.shared.playhead_frame.store(0, Ordering::Release);
        self.shared.last_frame_checked.store(0, Ordering::Release);
        self.shared.has_pending_cues.store(false, Ordering::Release);
        for cue in self.shared.master_cues.write().iter_mut() {
            cue.fired = false;
            cue.pending_dispatch = false;
        }
        for pt in self.shared.clock_map.write().iter_mut() {
            pt.applied = false;
        }
        *self.shared.deck_swapped_song_id.lock() = Some(new_song_id.clone());
        Some(new_song_id)
    }

    /// Instantaneously swaps a preloaded song from `next_deck` (or cache) into the active engine (0 ms disk latency).
    pub fn swap_to_preloaded_song(&self, song_id: &str) -> bool {
        if self.shared.next_deck_ready.load(Ordering::Acquire)
            && self.shared.next_deck_song_id.read().as_deref() == Some(song_id)
        {
            return self.swap_next_deck_to_active().is_some();
        }
        let maybe = self.preloaded_songs.write().remove(song_id);
        if let Some(stems) = maybe {
            let mut max_frames = 0u64;
            for s in stems.iter() {
                let f = (s.pcm.len() / s.channels.max(1)) as u64;
                if f > max_frames {
                    max_frames = f;
                }
            }
            {
                let mut active = self.shared.stems.write();
                let preserved_pads: Vec<StemPlaybackState> = active
                    .iter()
                    .filter(|s| s.is_pad)
                    .cloned()
                    .collect();
                let mut next_stems = stems;
                for pad in preserved_pads {
                    if !next_stems.iter().any(|s| s.id == pad.id) {
                        next_stems.push(pad);
                    }
                }
                *active = next_stems;
            }
            *self.shared.active_deck_song_id.write() = Some(song_id.to_string());
            self.shared.active_deck_total_frames.store(max_frames, Ordering::Release);
            self.shared.playhead_frame.store(0, Ordering::Release);
            self.shared.last_frame_checked.store(0, Ordering::Release);
            self.shared.has_pending_cues.store(false, Ordering::Release);
            for cue in self.shared.master_cues.write().iter_mut() {
                cue.fired = false;
                cue.pending_dispatch = false;
            }
            true
        } else {
            false
        }
    }

    pub fn set_stem_routing(&self, stem_id: &str, channel_indices: Vec<usize>) {
        let mut stems = self.shared.stems.write();
        if let Some(st) = stems.iter_mut().find(|s| s.id == stem_id) {
            st.output_channels = channel_indices;
        }
    }

    pub fn set_stem_mix(&self, stem_id: &str, volume: f32, pan: f32, muted: bool, solo: bool) {
        let mut stems = self.shared.stems.write();
        if let Some(st) = stems.iter_mut().find(|s| s.id == stem_id) {
            st.volume = if volume.is_finite() { volume.clamp(0.0, 2.0) } else { 0.0 };
            st.pan = if pan.is_finite() { pan.clamp(-1.0, 1.0) } else { 0.0 };
            st.muted = muted;
            st.solo = solo;
        }
    }

    pub fn set_master_volume(&self, volume: f32) {
        self.shared.set_master_volume(volume);
    }

    pub fn set_vamp_mode(&self, enabled: bool) {
        self.shared.vamp_enabled.store(enabled, Ordering::Release);
    }

    pub fn trigger_fade_out(&self, duration_sec: f32) {
        let sr = self.shared.sample_rate.load(Ordering::Relaxed).max(1) as f32;
        let dur = duration_sec.clamp(0.4, 15.0);
        let step = 1.0 / (dur * sr);
        self.shared.fade_out_gain_bits.store(1.0_f32.to_bits(), Ordering::Release);
        self.shared.fade_out_step_bits.store(step.to_bits(), Ordering::Release);
        self.shared.fade_out_active.store(true, Ordering::Release);
    }

    pub fn play(&self) {
        self.ensure_output_stream();
        self.shared.fade_out_active.store(false, Ordering::Release);
        self.shared.fade_out_gain_bits.store(1.0_f32.to_bits(), Ordering::Release);
        // Snap smooth master gain if previous state became non-finite
        let target = self.shared.master_volume();
        let prev = f32::from_bits(self.shared.master_gain_smooth_bits.load(Ordering::Relaxed));
        if !prev.is_finite() {
            self.shared
                .master_gain_smooth_bits
                .store(target.to_bits(), Ordering::Relaxed);
        }
        self.shared.is_playing.store(true, Ordering::Release);
    }

    pub fn pause(&self) {
        self.shared.is_playing.store(false, Ordering::Release);
    }

    pub fn stop(&self) {
        self.shared.is_playing.store(false, Ordering::Release);
        self.shared.playhead_frame.store(0, Ordering::Release);
        self.shared.last_frame_checked.store(0, Ordering::Release);
        self.shared.has_pending_cues.store(false, Ordering::Release);
        for cue in self.shared.master_cues.write().iter_mut() {
            cue.fired = false;
            cue.pending_dispatch = false;
        }
        let mut active_pt: Option<(f64, u32, u32)> = None;
        for pt in self.shared.clock_map.write().iter_mut() {
            if pt.start_frame == 0 {
                pt.applied = true;
                active_pt = Some((pt.bpm, pt.meter_num, pt.meter_den));
            } else {
                pt.applied = false;
            }
        }
        if let Some((bpm, num, den)) = active_pt {
            self.shared.set_clock_config(bpm, num, den, None);
        }
    }

    pub fn seek_seconds(&self, target_sec: f64) {
        let sr = self.shared.sample_rate.load(Ordering::Relaxed) as f64;
        let frame = (target_sec.max(0.0) * sr).round() as u64;
        self.shared.playhead_frame.store(frame, Ordering::Release);
        self.shared.last_frame_checked.store(frame, Ordering::Release);
        self.shared.has_pending_cues.store(false, Ordering::Release);
        for cue in self.shared.master_cues.write().iter_mut() {
            cue.fired = cue.trigger_frame < frame;
            cue.pending_dispatch = false;
        }
        let mut active_pt: Option<(f64, u32, u32)> = None;
        for pt in self.shared.clock_map.write().iter_mut() {
            if pt.start_frame <= frame {
                pt.applied = true;
                active_pt = Some((pt.bpm, pt.meter_num, pt.meter_den));
            } else {
                pt.applied = false;
            }
        }
        if let Some((bpm, num, den)) = active_pt {
            self.shared.set_clock_config(bpm, num, den, None);
        }
    }

    pub fn set_section_loop(&self, enabled: bool, start_sec: f64, end_sec: f64) {
        let sr = self.shared.sample_rate.load(Ordering::Relaxed) as f64;
        let start_frame = (start_sec.max(0.0) * sr).round() as u64;
        let end_frame = (end_sec.max(start_sec) * sr).round() as u64;
        self.shared.loop_start_frame.store(start_frame, Ordering::Release);
        self.shared.loop_end_frame.store(end_frame, Ordering::Release);
        self.shared
            .loop_enabled
            .store(enabled && end_frame > start_frame, Ordering::Release);
    }

    pub fn clear_stems(&self) {
        self.shared.stems.write().clear();
        self.shared.playhead_frame.store(0, Ordering::Release);
        self.shared.last_frame_checked.store(0, Ordering::Release);
    }

    /// Computes authoritative clock, musical bar/beat position, and real dBFS meters.
    pub fn telemetry(&self) -> EngineTelemetry {
        let sr = self.shared.sample_rate.load(Ordering::Relaxed).max(1);
        let pos_frames = self.shared.playhead_frame.load(Ordering::Relaxed);
        let elapsed_seconds = pos_frames as f64 / sr as f64;

        let bpm = self.shared.bpm();
        let num = self.shared.meter_num.load(Ordering::Relaxed).max(1);
        let den = self.shared.meter_den.load(Ordering::Relaxed).max(2);
        let beats_per_bar = if den == 8 && (num == 6 || num == 9 || num == 12) {
            num as f64 / 3.0
        } else {
            num as f64 * (4.0 / den as f64)
        };
        let sec_per_bar = (60.0 / bpm) * beats_per_bar.max(1.0);
        let bar_zero = elapsed_seconds / sec_per_bar.max(0.001);
        let current_bar = 1.0 + bar_zero;
        let display_bar = current_bar.floor().max(1.0) as u32;
        let bar_frac = bar_zero.fract();
        let beat_float = bar_frac * beats_per_bar.max(1.0);
        let display_beat = (beat_float.floor() as u32) + 1;
        let beat_progress = beat_float.fract();

        let mut stem_meters = HashMap::new();
        if let Some(stems) = self.shared.stems.try_read() {
            for st in stems.iter() {
                stem_meters.insert(st.id.clone(), st.meter.clone());
            }
        }
        let master_meter = self.shared.master_meter.lock().clone();
        let master_peak_l = f32::from_bits(self.shared.master_peak_l_bits.load(Ordering::Relaxed));
        let master_peak_r = f32::from_bits(self.shared.master_peak_r_bits.load(Ordering::Relaxed));

        EngineTelemetry {
            is_playing: self.shared.is_playing.load(Ordering::Relaxed),
            position_frames: pos_frames,
            elapsed_seconds,
            sample_rate: sr as u32,
            active_channels: *self.active_channels.read(),
            backend_driver: self.active_driver.read().clone(),
            bpm,
            meter_numerator: num,
            meter_denominator: den,
            current_bar,
            display_bar,
            display_beat,
            beat_progress,
            loop_enabled: self.shared.loop_enabled.load(Ordering::Relaxed),
            loop_start_frame: self.shared.loop_start_frame.load(Ordering::Relaxed),
            loop_end_frame: self.shared.loop_end_frame.load(Ordering::Relaxed),
            master_meter,
            master_peak_l: if master_peak_l.is_finite() { master_peak_l } else { 0.0 },
            master_peak_r: if master_peak_r.is_finite() { master_peak_r } else { 0.0 },
            active_deck_song_id: self.shared.active_deck_song_id.read().clone(),
            next_deck_song_id: self.shared.next_deck_song_id.read().clone(),
            next_deck_loading: self.shared.next_deck_loading.load(Ordering::Relaxed),
            next_deck_ready: self.shared.next_deck_ready.load(Ordering::Relaxed),
            stem_meters,
        }
    }
}

/// Real-time sample-accurate mixing callback summing every stem into its assigned physical outputs,
/// computing real dBFS RMS/Peak/Peak-Hold meters, and flagging crossed `MasterCue` triggers.
fn mix_block_f32(out: &mut [f32], out_channels: usize, shared: &SharedAudioState) {
    out.fill(0.0);
    if !shared.is_playing.load(Ordering::Acquire) || out_channels == 0 {
        return;
    }

    let mut stems = match shared.stems.try_write() {
        Some(guard) => guard,
        None => return,
    };

    let any_solo = stems.iter().any(|s| s.solo);
    let master_target = shared.master_volume();
    let prev_smooth = f32::from_bits(shared.master_gain_smooth_bits.load(Ordering::Relaxed));
    let mut master_smooth = if prev_smooth.is_finite() {
        prev_smooth.clamp(0.0, 2.0)
    } else {
        master_target
    };
    let sr = shared.sample_rate.load(Ordering::Relaxed).max(1) as f32;
    // ~15 ms one-pole smoothing coefficient matching Web Audio setTargetAtTime(..., 0.015)
    let smooth_coeff = (1.0 - (-1.0 / (0.015 * sr)).exp()).clamp(0.0001, 1.0);
    let loop_on = shared.loop_enabled.load(Ordering::Acquire);
    let loop_start = shared.loop_start_frame.load(Ordering::Acquire);
    let loop_end = shared.loop_end_frame.load(Ordering::Acquire);
    let hold_ms = shared.peak_hold_ms.load(Ordering::Relaxed);
    let now_ms = now_epoch_ms();

    let frames_in_block = out.len() / out_channels;
    let start_frame = shared.playhead_frame.load(Ordering::Acquire);
    let mut frame_cursor = start_frame;

    let mut stem_sum_sq = [0.0f32; MAX_METER_STEMS];
    let mut stem_peak = [0.0f32; MAX_METER_STEMS];
    let mut master_sum_sq = 0.0f32;
    let mut master_peak = 0.0f32;
    let mut master_peak_l = 0.0f32;
    let mut master_peak_r = 0.0f32;

    // Vamp mode: smooth ~2.5s linear fade for non-click / non-pad stems
    let vamp_on = shared.vamp_enabled.load(Ordering::Acquire);
    let vamp_target = if vamp_on { 0.0_f32 } else { 1.0_f32 };
    let prev_vamp = f32::from_bits(shared.vamp_gain_smooth_bits.load(Ordering::Relaxed));
    let mut vamp_smooth = if prev_vamp.is_finite() { prev_vamp.clamp(0.0, 1.0) } else { vamp_target };
    let vamp_coeff = (1.0 - (-1.0 / (0.65 * sr)).exp()).clamp(0.00001, 1.0);

    let mut fade_active = shared.fade_out_active.load(Ordering::Acquire);
    let fade_step = f32::from_bits(shared.fade_out_step_bits.load(Ordering::Relaxed)).max(0.0);
    let mut fade_gain = f32::from_bits(shared.fade_out_gain_bits.load(Ordering::Relaxed)).clamp(0.0, 1.0);
    let tb_raw = f32::from_bits(shared.talkback_duck_bits.load(Ordering::Relaxed));
    let tb_duck = if tb_raw.is_finite() { tb_raw.clamp(0.05, 1.0) } else { 1.0 };

    for f in 0..frames_in_block {
        master_smooth += (master_target - master_smooth) * smooth_coeff;
        vamp_smooth += (vamp_target - vamp_smooth) * vamp_coeff;
        let was_fading = fade_active;
        if fade_active {
            fade_gain = (fade_gain - fade_step).max(0.0);
            if fade_gain <= 0.0001 {
                fade_gain = 0.0;
                fade_active = false;
                shared.fade_out_active.store(false, Ordering::Release);
                shared.is_playing.store(false, Ordering::Release);
            }
        }
        let eff_master = master_smooth * if was_fading { fade_gain } else { 1.0 };

        if loop_on && loop_end > loop_start && frame_cursor >= loop_end {
            frame_cursor = loop_start;
            // Reset cues inside loop region when wrapping seamlessly
            if let Some(mut cues) = shared.master_cues.try_write() {
                for c in cues.iter_mut() {
                    if c.trigger_frame >= loop_start && c.trigger_frame < loop_end {
                        c.fired = false;
                        c.pending_dispatch = false;
                    }
                }
            }
            if let Some(mut cmap) = shared.clock_map.try_write() {
                let mut loop_pt: Option<(f64, u32, u32)> = None;
                for pt in cmap.iter_mut() {
                    if pt.start_frame <= loop_start {
                        loop_pt = Some((pt.bpm, pt.meter_num, pt.meter_den));
                        pt.applied = true;
                    } else if pt.start_frame < loop_end {
                        pt.applied = false;
                    }
                }
                if let Some((bpm, num, den)) = loop_pt {
                    shared.bpm_bits.store(bpm.to_bits(), Ordering::Relaxed);
                    shared.meter_num.store(num, Ordering::Relaxed);
                    shared.meter_den.store(den, Ordering::Relaxed);
                }
            }
        }

        // Apply sample-accurate Medley/TempoMap BPM & meter changes right at transition frame (zero alloc)
        if let Some(mut cmap) = shared.clock_map.try_write() {
            for pt in cmap.iter_mut() {
                if !pt.applied
                    && pt.start_frame <= frame_cursor
                    && pt.start_frame >= start_frame.saturating_sub(4096)
                {
                    pt.applied = true;
                    shared.bpm_bits.store(pt.bpm.to_bits(), Ordering::Relaxed);
                    shared.meter_num.store(pt.meter_num, Ordering::Relaxed);
                    shared.meter_den.store(pt.meter_den, Ordering::Relaxed);
                }
            }
        }

        let dst_base = f * out_channels;
        for (s_idx, stem) in stems.iter().enumerate() {
            let audible = if any_solo { stem.solo } else { !stem.muted };
            if !audible || stem.volume <= 0.0001 || stem.output_channels.is_empty() {
                continue;
            }

            let src_ch = stem.channels.max(1);
            let total_src_frames = stem.pcm.len() / src_ch;
            let src_idx = frame_cursor as usize;
            if src_idx >= total_src_frames {
                continue;
            }

            let sample_l = stem.pcm[src_idx * src_ch];
            let sample_r = if src_ch > 1 {
                stem.pcm[src_idx * src_ch + 1]
            } else {
                sample_l
            };

            let vamp_mult = if stem.keep_during_vamp { 1.0 } else { vamp_smooth };
            let stem_vol = if stem.volume.is_finite() { stem.volume.clamp(0.0, 2.0) } else { 0.0 };
            let bus_vol = if stem.bus_volume.is_finite() { stem.bus_volume.clamp(0.0, 2.0) } else { 1.0 };
            let eff_vol = stem_vol * bus_vol * tb_duck * vamp_mult;
            let pan_angle = (stem.pan.clamp(-1.0, 1.0) + 1.0) * std::f32::consts::FRAC_PI_4;
            let gain_l = pan_angle.cos() * eff_vol;
            let gain_r = pan_angle.sin() * eff_vol;

            let post_l = sample_l * gain_l;
            let post_r = sample_r * gain_r;
            if s_idx < MAX_METER_STEMS {
                let abs_max = post_l.abs().max(post_r.abs());
                if abs_max > stem_peak[s_idx] {
                    stem_peak[s_idx] = abs_max;
                }
                stem_sum_sq[s_idx] += 0.5 * (post_l * post_l + post_r * post_r);
            }

            if stem.output_channels.len() == 1 {
                let ch = stem.output_channels[0] % out_channels;
                out[dst_base + ch] += 0.5 * (sample_l + sample_r) * eff_vol * eff_master;
            } else {
                let ch_l = stem.output_channels[0] % out_channels;
                let ch_r = stem.output_channels[1] % out_channels;
                out[dst_base + ch_l] += post_l * eff_master;
                out[dst_base + ch_r] += post_r * eff_master;
            }
        }

        // Measure pre-limiter master mix peak/RMS accurately for clipping detection (plus L/R)
        let mut frame_max = 0.0f32;
        for ch in 0..out_channels {
            let s = out[dst_base + ch].abs();
            if s > frame_max {
                frame_max = s;
            }
            if ch % 2 == 0 && s > master_peak_l {
                master_peak_l = s;
            } else if ch % 2 == 1 && s > master_peak_r {
                master_peak_r = s;
            }
        }
        if frame_max > master_peak {
            master_peak = frame_max;
        }
        master_sum_sq += frame_max * frame_max;

        frame_cursor += 1;
    }

    shared
        .master_gain_smooth_bits
        .store(master_smooth.to_bits(), Ordering::Relaxed);
    shared
        .vamp_gain_smooth_bits
        .store(vamp_smooth.to_bits(), Ordering::Relaxed);
    shared
        .fade_out_gain_bits
        .store(fade_gain.to_bits(), Ordering::Relaxed);
    shared
        .master_peak_l_bits
        .store(master_peak_l.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    shared
        .master_peak_r_bits
        .store(master_peak_r.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);

    // Soft safety limiter [-0.99, 0.99] so stage PA never clips harshly
    for sample in out.iter_mut() {
        if *sample > 0.99 {
            *sample = 0.99;
        } else if *sample < -0.99 {
            *sample = -0.99;
        }
    }

    let inv_frames = 1.0 / frames_in_block.max(1) as f32;

    // Update per-stem real dBFS meters (zero allocation fixed stack bounds)
    for (s_idx, stem) in stems.iter_mut().enumerate() {
        let (sum_sq, pk_lin) = if s_idx < MAX_METER_STEMS {
            (stem_sum_sq[s_idx], stem_peak[s_idx])
        } else {
            (0.0, 0.0)
        };
        let rms_lin = (sum_sq * inv_frames).sqrt();
        let rms_db = linear_to_dbfs(rms_lin);
        let pk_db = linear_to_dbfs(pk_lin);
        let rms_norm = dbfs_to_norm(rms_db);
        let pk_norm = dbfs_to_norm(pk_db);

        let smooth_rms = if rms_norm > stem.meter.rms {
            rms_norm
        } else {
            stem.meter.rms * 0.85 + rms_norm * 0.15
        };
        let smooth_pk = if pk_norm > stem.meter.peak {
            pk_norm
        } else {
            stem.meter.peak * 0.88 + pk_norm * 0.12
        };

        let mut hold = stem.meter.peak_hold;
        let mut hold_db = stem.meter.peak_hold_db;
        if pk_norm >= hold {
            hold = pk_norm;
            hold_db = pk_db;
            stem.peak_hold_timestamp_ms = now_ms;
        } else if hold_ms > 0 && now_ms.saturating_sub(stem.peak_hold_timestamp_ms) > hold_ms {
            hold = (hold * 0.94).max(pk_norm);
            hold_db = DB_FLOOR + hold * -DB_FLOOR;
        }

        let clipped = stem.meter.clipped || pk_lin >= 0.99;
        stem.meter = MeterSnapshot {
            rms: smooth_rms,
            peak: smooth_pk,
            peak_hold: hold,
            rms_db: linear_to_dbfs(rms_lin),
            peak_db: pk_db,
            peak_hold_db: hold_db,
            clipped,
        };
    }

    // Update Master real dBFS meter
    if let Some(mut m) = shared.master_meter.try_lock() {
        let rms_lin = (master_sum_sq * inv_frames).sqrt();
        let rms_db = linear_to_dbfs(rms_lin);
        let pk_db = linear_to_dbfs(master_peak);
        let rms_norm = dbfs_to_norm(rms_db);
        let pk_norm = dbfs_to_norm(pk_db);

        let smooth_rms = if rms_norm > m.rms {
            rms_norm
        } else {
            m.rms * 0.85 + rms_norm * 0.15
        };
        let smooth_pk = if pk_norm > m.peak {
            pk_norm
        } else {
            m.peak * 0.88 + pk_norm * 0.12
        };

        let mut hold = m.peak_hold;
        let mut hold_db = m.peak_hold_db;
        let last_ts = shared.master_hold_ts.load(Ordering::Relaxed);
        if pk_norm >= hold {
            hold = pk_norm;
            hold_db = pk_db;
            shared.master_hold_ts.store(now_ms, Ordering::Relaxed);
        } else if hold_ms > 0 && now_ms.saturating_sub(last_ts) > hold_ms {
            hold = (hold * 0.94).max(pk_norm);
            hold_db = DB_FLOOR + hold * -DB_FLOOR;
        }

        *m = MeterSnapshot {
            rms: smooth_rms,
            peak: smooth_pk,
            peak_hold: hold,
            rms_db,
            peak_db: pk_db,
            peak_hold_db: hold_db,
            clipped: m.clipped || master_peak >= 0.99,
        };
    }

    // Flag crossed MasterCue events with ZERO allocations, ZERO clones, and ZERO dropped cues
    if let Some(mut cues) = shared.master_cues.try_write() {
        let mut any_fired = false;
        for c in cues.iter_mut() {
            if !c.fired
                && c.trigger_frame <= frame_cursor
                && c.trigger_frame >= start_frame.saturating_sub(4096)
            {
                c.fired = true;
                c.pending_dispatch = true;
                any_fired = true;
            }
        }
        if any_fired {
            shared.has_pending_cues.store(true, Ordering::Release);
        }
    }

    let total_frames = shared.active_deck_total_frames.load(Ordering::Acquire);
    let reached_end = total_frames > 0 && frame_cursor >= total_frames && !loop_on;

    if reached_end
        && !shared.next_deck_loading.load(Ordering::Acquire)
        && shared
            .next_deck_ready
            .compare_exchange(true, false, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    {
        if let Some(mut next_guard) = shared.next_deck.try_write() {
            if let Some(mut next_deck) = next_guard.take() {
                drop(next_guard);
                let new_total = next_deck.total_frames;
                let notify_id = next_deck.song_id_notify.take();
                // Preserve any active ambient-pad stem using precomputed flag & pre-reserved capacity (zero alloc)
                let mut i = 0;
                while i < stems.len() {
                    if stems[i].is_pad {
                        let pad = stems.swap_remove(i);
                        if !next_deck.stems.iter().any(|s| s.id == pad.id)
                            && next_deck.stems.len() < next_deck.stems.capacity()
                        {
                            next_deck.stems.push(pad);
                        }
                    } else {
                        i += 1;
                    }
                }
                // True pointer swap: O(1) instant transition into active_deck
                std::mem::swap(&mut *stems, &mut next_deck.stems);
                if let Some(mut aid) = shared.active_deck_song_id.try_write() {
                    *aid = Some(next_deck.song_id);
                }
                if let Some(mut nid) = shared.next_deck_song_id.try_write() {
                    *nid = None;
                }
                shared.next_deck_generation.fetch_add(1, Ordering::AcqRel);
                shared.active_deck_total_frames.store(new_total, Ordering::Release);
                shared.next_deck_loading.store(false, Ordering::Release);
                shared.last_frame_checked.store(0, Ordering::Release);
                shared.playhead_frame.store(0, Ordering::Release);
                shared.has_pending_cues.store(false, Ordering::Release);
                if let Some(mut cues) = shared.master_cues.try_write() {
                    for c in cues.iter_mut() {
                        c.fired = false;
                        c.pending_dispatch = false;
                    }
                }
                if let Some(mut cmap) = shared.clock_map.try_write() {
                    for pt in cmap.iter_mut() {
                        pt.applied = false;
                    }
                }
                if let Some(mut swapped) = shared.deck_swapped_song_id.try_lock() {
                    *swapped = notify_id;
                }
                return;
            }
        } else {
            // Lock contended: restore ready flag so next callback retries cleanly without silence
            shared.next_deck_ready.store(true, Ordering::Release);
        }
    }

    shared.last_frame_checked.store(frame_cursor, Ordering::Release);
    shared.playhead_frame.store(frame_cursor, Ordering::Release);
}

fn decode_audio_to_f32(path: &Path) -> Result<(Vec<f32>, u32, usize)> {
    let file = File::open(path).with_context(|| format!("No se pudo abrir {:?}", path))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .context("Formato de audio no reconocido")?;

    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| anyhow!("No se encontró pista de audio válida en {:?}", path))?;

    let track_id = track.id;
    let sample_rate = track.codec_params.sample_rate.unwrap_or(48_000);
    let channels = track
        .codec_params
        .channels
        .map(|c| c.count())
        .unwrap_or(2);

    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .context("No se pudo inicializar el decodificador Symphonia")?;

    let mut samples: Vec<f32> = Vec::new();
    while let Ok(packet) = format.next_packet() {
        if packet.track_id() != track_id {
            continue;
        }
        if let Ok(decoded) = decoder.decode(&packet) {
            let mut buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, *decoded.spec());
            buf.copy_interleaved_ref(decoded);
            samples.extend_from_slice(buf.samples());
        }
    }

    Ok((samples, sample_rate, channels))
}

fn default_backend_label() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "ASIO / WASAPI"
    }
    #[cfg(target_os = "macos")]
    {
        "CoreAudio"
    }
    #[cfg(target_os = "linux")]
    {
        "ALSA / JACK"
    }
    #[cfg(target_os = "android")]
    {
        "Oboe (AAudio / OpenSL ES)"
    }
    #[cfg(not(any(
        target_os = "windows",
        target_os = "macos",
        target_os = "linux",
        target_os = "android"
    )))]
    {
        "Default"
    }
}

fn host_label(id: HostId) -> &'static str {
    match id {
        #[cfg(all(target_os = "windows", feature = "asio"))]
        HostId::Asio => "ASIO",
        #[cfg(target_os = "windows")]
        HostId::Wasapi => "WASAPI Exclusivo",
        #[cfg(target_os = "macos")]
        HostId::CoreAudio => "CoreAudio",
        #[cfg(target_os = "linux")]
        HostId::Jack => "JACK",
        #[cfg(target_os = "linux")]
        HostId::Alsa => "ALSA",
        #[cfg(target_os = "android")]
        HostId::Oboe => "Oboe (AAudio/OpenSL ES)",
        _ => default_backend_label(),
    }
}

fn infer_connection_label() -> String {
    #[cfg(target_os = "android")]
    {
        return "USB-C / Audio Móvil".to_string();
    }
    #[cfg(not(target_os = "android"))]
    {
        "USB / Thunderbolt".to_string()
    }
}

/// Spawns the lightweight background supervisor loop that reads pending `MasterCue`
/// triggers from the lock-free audio engine and fires FreeStyler, ProPresenter, OBS,
/// and LAN Slave broadcasts simultaneously outside the real-time audio callback.
pub fn spawn_master_supervisor<F, G, H, D>(
    engine: Arc<NativeAudioEngine>,
    on_telemetry: F,
    on_master_cue: G,
    on_deck_swapped: H,
    on_diagnostic: D,
) where
    F: Fn(EngineTelemetry) + Send + Sync + 'static,
    G: Fn(MasterCueEvent) + Send + Sync + 'static,
    H: Fn(String) + Send + Sync + 'static,
    D: Fn(&'static str, &'static str, String) + Send + Sync + 'static,
{
    std::thread::Builder::new()
        .name("pulso-master-supervisor".to_string())
        .spawn(move || {
            let mut tick: u64 = 0;
            let mut usb_disconnect_logged = false;
            loop {
                let cues = engine.drain_pending_master_cues();
                for cue in cues {
                    on_master_cue(cue);
                }
                if let Some(swapped_song_id) = engine.drain_deck_swapped_song_id() {
                    on_deck_swapped(swapped_song_id);
                }
                // USB hot-swap watchdog checks every ~1.5s when stream dropped
                if tick % 45 == 0 {
                    match engine.check_and_reconnect_stream() {
                        Some(Ok(msg)) => {
                            usb_disconnect_logged = false;
                            on_diagnostic("INFO", "USB_AUDIO", msg);
                        }
                        Some(Err(msg)) => {
                            if !usb_disconnect_logged {
                                usb_disconnect_logged = true;
                                on_diagnostic("ERROR", "USB_AUDIO", msg);
                            }
                        }
                        None => {
                            usb_disconnect_logged = false;
                        }
                    }
                }
                on_telemetry(engine.telemetry());
                tick = tick.wrapping_add(1);
                std::thread::sleep(Duration::from_millis(33)); // ~30 Hz smooth UI telemetry
            }
        })
        .expect("No se pudo iniciar supervisor maestro de Pulso");
}
