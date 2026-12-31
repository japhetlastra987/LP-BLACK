//! Pulso — Standard Tauri v2 Library Entry Point & Master Brain Orchestrator
//!
//! Unifies:
//! - Sample-accurate multitrack audio + clock + dBFS metering (`audio_engine.rs`)
//! - FreeStyler DMX TCP/IP 3332 (`freestyler.rs`)
//! - ProPresenter 7 HTTP API / UDP OSC (`propresenter.rs`)
//! - OBS Studio WebSocket v5 (`obs_ws.rs`)
//! - Offline LAN Master/Slave Sync TCP/UDP (`lan_sync.rs`)

pub mod audio_engine;
pub mod freestyler;
pub mod lan_sync;
pub mod midi_engine;
pub mod oauth_drive;
pub mod obs_ws;
pub mod propresenter;
pub mod qlc_bridge;
pub mod stage_server;
pub mod storage;

use std::sync::Arc;

use audio_engine::{
    spawn_master_supervisor, AudioInterfaceInfo, ClockMapEntry, EngineTelemetry, MasterCueEvent,
    NativeAudioEngine,
};
use lan_sync::{LanSyncMessage, LanSyncStatus, NativeLanSync};
use midi_engine::{NativeMidiManager, NativeMidiPortInfo};
use obs_ws::{NativeObsClient, ObsConnectResult};
use propresenter::{ProPresenterCueCommand, ProPresenterTestResult};
use qlc_bridge::{NativeQlcBridge, QlcStatusPayload};
use serde::Serialize;
use stage_server::{NativeStageServer, StageServerStatus, StageViewSnapshot};
use storage::{
    AudioPathStatus, DiscoveredStemFile, PortableShowExportResult, PortableShowImportResult,
    PortableShowStemCopy,
};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_opener::OpenerExt;
use tokio::net::TcpListener;

#[derive(Clone)]
pub struct AppState {
    pub audio: Arc<NativeAudioEngine>,
    pub obs: NativeObsClient,
    pub lan_sync: NativeLanSync,
    pub midi: Arc<NativeMidiManager>,
    pub stage_server: NativeStageServer,
    pub qlc: NativeQlcBridge,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StemLoadResponse {
    sample_rate: u32,
    channels: usize,
    duration_sec: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DriveSyncResponse {
    connected: bool,
    message: String,
    redirect_uri: Option<String>,
}

/// Fires a `MasterCueEvent` simultaneously across FreeStyler, ProPresenter, OBS, and LAN Slaves
/// without blocking the audio callback thread.
fn dispatch_master_cue(
    app: &AppHandle,
    obs: &NativeObsClient,
    lan_sync: &NativeLanSync,
    qlc: &NativeQlcBridge,
    cue: MasterCueEvent,
) {
    // 1) FreeStyler DMX TCP 3332 (non-blocking thread)
    if let Some(fs) = cue.freestyler.clone() {
        std::thread::spawn(move || {
            let _ = freestyler::send_freestyler_packet(&fs.host, fs.port, fs.code, fs.arg);
        });
    }

    // 2) ProPresenter HTTP / UDP OSC (zero CORS, non-blocking thread)
    if let Some(pp) = cue.propresenter.clone() {
        std::thread::spawn(move || {
            let cmd = ProPresenterCueCommand {
                host: pp.host,
                port: pp.port,
                action: pp.action,
                slide_index: pp.slide_index,
                playlist_index: pp.playlist_index,
                osc_port: pp.osc_port,
                use_osc: pp.use_osc,
            };
            let _ = propresenter::trigger_cue(&cmd);
        });
    }

    // 3) OBS Studio WebSocket v5 scene switch
    if let Some(scene_name) = cue.obs_scene.clone().filter(|s| !s.trim().is_empty()) {
        let obs_clone = obs.clone();
        tauri::async_runtime::spawn(async move {
            let _ = obs_clone.set_program_scene(&scene_name).await;
        });
    }

    // 3b) QLC+ Lighting OSC over UDP (zero-latency supervisor dispatch, anti-duplicate)
    let qlc_addr = cue
        .qlc_scene_address
        .as_deref()
        .or(cue.osc_address.as_deref())
        .or_else(|| cue.qlc.as_ref().map(|q| q.address.as_str()))
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(addr) = qlc_addr {
        let val = cue
            .osc_value
            .or_else(|| cue.qlc.as_ref().map(|q| q.value))
            .unwrap_or(1.0);
        if let Err(err) = qlc.send_scene_with_value(app, addr, val, false) {
            let _ = storage::append_diagnostic_log(app, "ERROR", "QLC_OSC", &err);
        }
    }

    // 4) Offline LAN Master -> Slave broadcast
    if cue.sync_broadcast.unwrap_or(true) {
        let payload_json = serde_json::to_string(&cue).ok();
        lan_sync.broadcast(LanSyncMessage {
            kind: "master_cue".to_string(),
            room_code: String::new(),
            sender_name: "Master".to_string(),
            timestamp_ms: 0,
            position_sec: Some(cue.trigger_sec),
            bar: Some(cue.bar),
            bpm: None,
            song_id: None,
            section_id: None,
            payload_json,
        });
    }

    // 5) Notify UI immediately
    let _ = app.emit("pulso://master-cue-fired", cue);
}

#[tauri::command]
fn audio_detect_interfaces(state: State<'_, AppState>) -> Result<Vec<AudioInterfaceInfo>, String> {
    state.audio.detect_interfaces().map_err(|e| e.to_string())
}

#[tauri::command]
fn audio_configure_device(
    state: State<'_, AppState>,
    interface_id: String,
    sample_rate: u32,
    buffer_size: u32,
) -> Result<EngineTelemetry, String> {
    state
        .audio
        .configure_device(&interface_id, sample_rate, buffer_size)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn audio_load_stem(
    state: State<'_, AppState>,
    stem_id: String,
    file_path: String,
    channel_indices: Vec<usize>,
) -> Result<StemLoadResponse, String> {
    let (sample_rate, channels, duration_sec) = state
        .audio
        .load_stem_file(stem_id, file_path, channel_indices)
        .map_err(|e| e.to_string())?;
    Ok(StemLoadResponse {
        sample_rate,
        channels,
        duration_sec,
    })
}

#[tauri::command]
fn audio_set_stem_routing(
    state: State<'_, AppState>,
    stem_id: String,
    channel_indices: Vec<usize>,
) {
    state.audio.set_stem_routing(&stem_id, channel_indices);
}

#[tauri::command]
fn audio_set_stem_mix(
    state: State<'_, AppState>,
    stem_id: String,
    volume: f32,
    pan: f32,
    muted: bool,
    solo: bool,
) {
    state.audio.set_stem_mix(&stem_id, volume, pan, muted, solo);
}

#[tauri::command]
fn audio_set_master_volume(state: State<'_, AppState>, volume: f32) {
    state.audio.set_master_volume(volume);
}

#[tauri::command]
fn audio_set_clock_config(
    state: State<'_, AppState>,
    bpm: f64,
    meter_numerator: u32,
    meter_denominator: u32,
    peak_hold_ms: Option<u64>,
) {
    state
        .audio
        .set_clock_config(bpm, meter_numerator, meter_denominator, peak_hold_ms);
}

#[tauri::command]
fn audio_set_clock_map(state: State<'_, AppState>, entries: Vec<ClockMapEntry>) {
    state.audio.set_clock_map(entries);
}

#[tauri::command]
fn audio_set_master_cues(state: State<'_, AppState>, cues: Vec<MasterCueEvent>) {
    state.audio.set_master_cues(cues);
}

#[tauri::command]
fn master_cue_fire_now(app: AppHandle, state: State<'_, AppState>, cue: MasterCueEvent) {
    dispatch_master_cue(&app, &state.obs, &state.lan_sync, &state.qlc, cue);
}

#[tauri::command]
fn audio_reset_clips(state: State<'_, AppState>) {
    state.audio.reset_clips();
}

#[tauri::command]
fn audio_preload_next_song(
    state: State<'_, AppState>,
    song_id: String,
    stems: Vec<(String, String, Vec<usize>)>,
) -> Result<usize, String> {
    state
        .audio
        .preload_song_stems(song_id, stems)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn audio_swap_to_preloaded(state: State<'_, AppState>, song_id: String) -> bool {
    state.audio.swap_to_preloaded_song(&song_id)
}

#[tauri::command]
fn audio_swap_to_next_deck(state: State<'_, AppState>) -> Option<String> {
    state.audio.swap_next_deck_to_active()
}

#[tauri::command]
fn audio_set_talkback_duck(state: State<'_, AppState>, active: bool, duck_db: f32) {
    state.audio.set_talkback_duck(active, duck_db);
}

#[tauri::command]
fn system_set_wake_lock(state: State<'_, AppState>, enabled: bool) {
    state.audio.set_wake_lock(enabled);
}

#[tauri::command]
fn audio_play(app: AppHandle, state: State<'_, AppState>) {
    state.audio.play();
    if let Some((addr, val)) = state.audio.current_active_qlc_address() {
        let _ = state.qlc.send_scene_with_value(&app, &addr, val, false);
    }
    let t = state.audio.telemetry();
    state.lan_sync.broadcast(LanSyncMessage {
        kind: "play".to_string(),
        room_code: String::new(),
        sender_name: "Master".to_string(),
        timestamp_ms: 0,
        position_sec: Some(t.elapsed_seconds),
        bar: Some(t.current_bar),
        bpm: Some(t.bpm),
        song_id: None,
        section_id: None,
        payload_json: None,
    });
}

#[tauri::command]
fn audio_pause(state: State<'_, AppState>) {
    state.audio.pause();
    let t = state.audio.telemetry();
    state.lan_sync.broadcast(LanSyncMessage {
        kind: "pause".to_string(),
        room_code: String::new(),
        sender_name: "Master".to_string(),
        timestamp_ms: 0,
        position_sec: Some(t.elapsed_seconds),
        bar: Some(t.current_bar),
        bpm: Some(t.bpm),
        song_id: None,
        section_id: None,
        payload_json: None,
    });
}

#[tauri::command]
fn audio_stop(app: AppHandle, state: State<'_, AppState>) {
    state.audio.stop();
    let _ = state.qlc.trigger_blackout(&app, false);
    state.lan_sync.broadcast(LanSyncMessage {
        kind: "stop".to_string(),
        room_code: String::new(),
        sender_name: "Master".to_string(),
        timestamp_ms: 0,
        position_sec: Some(0.0),
        bar: Some(1.0),
        bpm: None,
        song_id: None,
        section_id: None,
        payload_json: None,
    });
}

#[tauri::command]
fn audio_seek_seconds(app: AppHandle, state: State<'_, AppState>, target_sec: f64) {
    state.audio.seek_seconds(target_sec);
    if let Some((addr, val)) = state.audio.active_qlc_address_at_seconds(target_sec) {
        let _ = state.qlc.send_scene_with_value(&app, &addr, val, false);
    }
    let t = state.audio.telemetry();
    state.lan_sync.broadcast(LanSyncMessage {
        kind: "seek".to_string(),
        room_code: String::new(),
        sender_name: "Master".to_string(),
        timestamp_ms: 0,
        position_sec: Some(target_sec),
        bar: Some(t.current_bar),
        bpm: Some(t.bpm),
        song_id: None,
        section_id: None,
        payload_json: None,
    });
}

#[tauri::command]
fn audio_set_section_loop(
    state: State<'_, AppState>,
    enabled: bool,
    start_sec: f64,
    end_sec: f64,
) {
    state.audio.set_section_loop(enabled, start_sec, end_sec);
}

#[tauri::command]
fn audio_set_vamp_mode(state: State<'_, AppState>, enabled: bool) {
    state.audio.set_vamp_mode(enabled);
    let t = state.audio.telemetry();
    state.lan_sync.broadcast(LanSyncMessage {
        kind: "loop_vamp".to_string(),
        room_code: String::new(),
        sender_name: "Master".to_string(),
        timestamp_ms: 0,
        position_sec: Some(t.elapsed_seconds),
        bar: Some(t.current_bar),
        bpm: Some(t.bpm),
        song_id: None,
        section_id: None,
        payload_json: Some(serde_json::json!({ "enabled": enabled }).to_string()),
    });
}

#[tauri::command]
fn audio_trigger_fade_out(state: State<'_, AppState>, duration_sec: f32) {
    state.audio.trigger_fade_out(duration_sec);
}

#[tauri::command]
fn audio_get_telemetry(state: State<'_, AppState>) -> EngineTelemetry {
    state.audio.telemetry()
}

#[tauri::command]
fn library_load_folder(
    app: AppHandle,
    song_id: Option<String>,
    folder_path: String,
) -> Result<Vec<DiscoveredStemFile>, String> {
    if let Some(id) = song_id {
        let _ = storage::save_folder_bookmark(&app, &id, &folder_path);
    }
    storage::scan_multitrack_folder(&folder_path).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_save_setlist(
    app: AppHandle,
    id: String,
    json_payload: String,
    updated_at: String,
) -> Result<(), String> {
    storage::save_setlist_json(&app, &id, &json_payload, &updated_at).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_load_setlist(app: AppHandle, id: String) -> Result<Option<String>, String> {
    storage::load_setlist_json(&app, &id).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_save_library_json(app: AppHandle, json_payload: String) -> Result<String, String> {
    storage::save_library_json_with_backup(&app, &json_payload).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_load_library_json(app: AppHandle) -> Result<Option<String>, String> {
    storage::load_library_json_with_fallback(&app).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_verify_audio_paths(paths: Vec<String>) -> Vec<AudioPathStatus> {
    storage::verify_audio_paths(paths)
}

#[tauri::command]
fn storage_export_portable_show(
    dest_dir: String,
    manifest_json: String,
    stems: Vec<PortableShowStemCopy>,
) -> Result<PortableShowExportResult, String> {
    storage::export_portable_show(&dest_dir, &manifest_json, stems).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_import_portable_show(source_dir: String) -> Result<PortableShowImportResult, String> {
    storage::import_portable_show(&source_dir).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_save_session_recovery(app: AppHandle, json_payload: String) -> Result<(), String> {
    storage::save_session_recovery(&app, &json_payload).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_load_session_recovery(app: AppHandle) -> Result<Option<String>, String> {
    storage::load_session_recovery(&app).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_mark_session_clean_exit(app: AppHandle, clean_exit: bool) -> Result<(), String> {
    storage::mark_session_clean_exit(&app, clean_exit).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_append_diagnostic_log(
    app: AppHandle,
    level: String,
    category: String,
    message: String,
) -> Result<(), String> {
    storage::append_diagnostic_log(&app, &level, &category, &message).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_read_diagnostics_log(
    app: AppHandle,
    max_lines: Option<usize>,
) -> Result<String, String> {
    storage::read_diagnostic_log(&app, max_lines.unwrap_or(200)).map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_clear_diagnostics_log(app: AppHandle) -> Result<(), String> {
    storage::clear_diagnostic_log(&app).map_err(|e| e.to_string())
}

#[tauri::command]
fn stage_server_start(state: State<'_, AppState>, port: u16) -> StageServerStatus {
    state.stage_server.start(port)
}

#[tauri::command]
fn stage_server_stop(state: State<'_, AppState>) {
    state.stage_server.stop();
}

#[tauri::command]
fn stage_server_status(state: State<'_, AppState>) -> StageServerStatus {
    state.stage_server.status()
}

#[tauri::command]
fn stage_server_update_state(state: State<'_, AppState>, snapshot: StageViewSnapshot) {
    state.stage_server.update_state(snapshot);
}

#[tauri::command]
fn midi_list_ports(state: State<'_, AppState>) -> Vec<NativeMidiPortInfo> {
    state.midi.list_ports()
}

#[tauri::command]
fn midi_reconnect(state: State<'_, AppState>) {
    state.midi.request_reconnect();
}

#[tauri::command]
async fn cloud_sync_google_drive(
    app: AppHandle,
    client_id: Option<String>,
    _folder_name: String,
) -> Result<DriveSyncResponse, String> {
    let cid = client_id.unwrap_or_default();
    if cid.trim().is_empty() {
        return Ok(DriveSyncResponse {
            connected: false,
            message: "Configura tu propio Client ID OAuth 2.0 (sin Google Play Services) para sincronizar carpetas desde el navegador del sistema.".to_string(),
            redirect_uri: None,
        });
    }

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let start = oauth_drive::build_pkce_auth_url(&cid, port).map_err(|e| e.to_string())?;

    app.opener()
        .open_url(&start.auth_url, None::<&str>)
        .map_err(|e| e.to_string())?;

    let cb = oauth_drive::await_loopback_callback(listener, &start.state)
        .await
        .map_err(|e| e.to_string())?;

    Ok(DriveSyncResponse {
        connected: !cb.code.is_empty(),
        message: "Autorización OAuth 2.0 loopback recibida. Lista para descargar stems localmente.".to_string(),
        redirect_uri: Some(cb.redirect_uri),
    })
}

#[tauri::command]
fn send_freestyler_packet(host: String, port: u16, code: u16, arg: u16) -> Result<(), String> {
    freestyler::send_freestyler_packet(&host, port, code, arg)
}

#[tauri::command]
fn test_freestyler_connection(host: String, port: u16) -> Result<bool, String> {
    freestyler::test_freestyler_connection(&host, port)
}

#[tauri::command]
fn propresenter_test(host: String, port: u16) -> ProPresenterTestResult {
    propresenter::test_connection(&host, port)
}

#[tauri::command]
fn propresenter_trigger(cmd: ProPresenterCueCommand) -> Result<bool, String> {
    propresenter::trigger_cue(&cmd)
}

#[tauri::command]
async fn qlc_send_osc(
    app: AppHandle,
    host: String,
    port: u16,
    address: String,
    value: f32,
) -> Result<(), String> {
    let app_for_log = app.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        qlc_bridge::send_osc_float(&host, port, &address, value)
    })
    .await
    .map_err(|e| format!("Fallo ejecutando tarea UDP QLC+: {e}"))?;

    if let Err(ref err) = res {
        let _ = storage::append_diagnostic_log(&app_for_log, "ERROR", "QLC_OSC", err);
    }
    res
}

#[tauri::command]
fn qlc_update_config(
    state: State<'_, AppState>,
    enabled: bool,
    host: String,
    port: u16,
    blackout_address: String,
    auto_connect: Option<bool>,
) {
    state
        .qlc
        .update_config(enabled, host, port, blackout_address, auto_connect);
}

#[tauri::command]
async fn qlc_connect(app: AppHandle, state: State<'_, AppState>) -> Result<QlcStatusPayload, String> {
    let qlc = state.qlc.clone();
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || qlc.connect(&app_clone))
        .await
        .map_err(|e| format!("Fallo iniciando conexión QLC+: {e}"))
}

#[tauri::command]
fn qlc_disconnect(app: AppHandle, state: State<'_, AppState>) -> QlcStatusPayload {
    state.qlc.disconnect(&app)
}

#[tauri::command]
fn qlc_set_auto_connect(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> QlcStatusPayload {
    state.qlc.set_auto_connect(&app, enabled)
}

#[tauri::command]
fn qlc_get_status(state: State<'_, AppState>) -> QlcStatusPayload {
    state.qlc.status()
}

#[tauri::command]
fn qlc_send_scene(
    app: AppHandle,
    state: State<'_, AppState>,
    address: String,
    force: bool,
) -> Result<bool, String> {
    state.qlc.send_scene(&app, &address, force)
}

#[tauri::command]
fn qlc_trigger_blackout(
    app: AppHandle,
    state: State<'_, AppState>,
    force: Option<bool>,
) -> Result<bool, String> {
    state.qlc.trigger_blackout(&app, force.unwrap_or(false))
}

#[tauri::command]
async fn obs_connect(
    state: State<'_, AppState>,
    host: String,
    port: u16,
    password: String,
) -> Result<ObsConnectResult, String> {
    Ok(state.obs.connect(&host, port, &password).await)
}

#[tauri::command]
fn obs_disconnect(state: State<'_, AppState>) {
    state.obs.disconnect();
}

#[tauri::command]
async fn obs_set_scene(state: State<'_, AppState>, scene_name: String) -> Result<bool, String> {
    state.obs.set_program_scene(&scene_name).await
}

#[tauri::command]
async fn lan_sync_start_master(
    app: AppHandle,
    state: State<'_, AppState>,
    room_code: String,
    device_name: String,
    port: Option<u16>,
) -> Result<LanSyncStatus, String> {
    state
        .lan_sync
        .start_master(app, room_code, device_name, port)
        .await
}

#[tauri::command]
async fn lan_sync_start_slave(
    app: AppHandle,
    state: State<'_, AppState>,
    room_code: String,
    master_ip: Option<String>,
    device_name: Option<String>,
    port: Option<u16>,
) -> Result<LanSyncStatus, String> {
    state
        .lan_sync
        .start_slave(app, room_code, master_ip, device_name, port)
        .await
}

#[tauri::command]
fn lan_sync_stop(state: State<'_, AppState>) {
    state.lan_sync.stop();
}

#[tauri::command]
fn lan_sync_get_status(state: State<'_, AppState>) -> LanSyncStatus {
    state.lan_sync.status()
}

#[tauri::command]
fn lan_sync_broadcast_cue(state: State<'_, AppState>, msg: LanSyncMessage) {
    state.lan_sync.broadcast(msg);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = env_logger::try_init();
    let audio = Arc::new(NativeAudioEngine::new());
    let obs = NativeObsClient::new();
    let lan_sync = NativeLanSync::new();
    let midi = Arc::new(NativeMidiManager::new());
    let stage_server = NativeStageServer::new();
    let qlc = NativeQlcBridge::new();
    let qlc_for_setup = qlc.clone();

    let state = AppState {
        audio: Arc::clone(&audio),
        obs: obs.clone(),
        lan_sync: lan_sync.clone(),
        midi: Arc::clone(&midi),
        stage_server: stage_server.clone(),
        qlc: qlc.clone(),
    };

    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init());
    }

    let app = builder
        .manage(state)
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                let handle = window.app_handle();
                let _ = storage::mark_session_clean_exit(handle, true);
                let _ = storage::append_diagnostic_log(
                    handle,
                    "INFO",
                    "SYSTEM",
                    "Cierre limpio solicitado por el usuario (clean_exit=true).",
                );
            }
        })
        .setup(move |app| {
            let _ = storage::append_diagnostic_log(
                app.handle(),
                "INFO",
                "SYSTEM",
                "Pulso iniciado.",
            );
            let handle_tel = app.handle().clone();
            let handle_cue = app.handle().clone();
            let handle_swap = app.handle().clone();
            let handle_diag = app.handle().clone();
            let handle_midi = app.handle().clone();
            let handle_midi_devs = app.handle().clone();
            let obs_sup = obs.clone();
            let lan_sup = lan_sync.clone();
            let qlc_sup = qlc_for_setup.clone();
            spawn_master_supervisor(
                Arc::clone(&audio),
                move |telemetry| {
                    let _ = handle_tel.emit("pulso://telemetry", telemetry);
                },
                move |cue| {
                    dispatch_master_cue(&handle_cue, &obs_sup, &lan_sup, &qlc_sup, cue);
                },
                move |song_id| {
                    let _ = handle_swap.emit("pulso://deck-swapped", song_id);
                },
                move |level, category, msg| {
                    let _ = storage::append_diagnostic_log(&handle_diag, level, category, &msg);
                    let _ = handle_diag.emit(
                        "pulso://diagnostic-event",
                        serde_json::json!({
                            "level": level,
                            "category": category,
                            "message": msg,
                        }),
                    );
                },
            );
            qlc_for_setup.start_monitor(app.handle().clone());
            midi.start(
                move |msg| {
                    let _ = handle_midi.emit("midi-message", msg);
                },
                move |ports| {
                    let _ = handle_midi_devs.emit("pulso://midi-devices", ports);
                },
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            audio_detect_interfaces,
            audio_configure_device,
            audio_load_stem,
            audio_set_stem_routing,
            audio_set_stem_mix,
            audio_set_master_volume,
            audio_set_clock_config,
            audio_set_clock_map,
            audio_set_master_cues,
            master_cue_fire_now,
            audio_reset_clips,
            audio_preload_next_song,
            audio_swap_to_preloaded,
            audio_swap_to_next_deck,
            audio_set_talkback_duck,
            audio_set_vamp_mode,
            audio_trigger_fade_out,
            system_set_wake_lock,
            audio_play,
            audio_pause,
            audio_stop,
            audio_seek_seconds,
            audio_set_section_loop,
            audio_get_telemetry,
            library_load_folder,
            storage_save_setlist,
            storage_load_setlist,
            storage_save_library_json,
            storage_load_library_json,
            storage_verify_audio_paths,
            storage_export_portable_show,
            storage_import_portable_show,
            storage_save_session_recovery,
            storage_load_session_recovery,
            storage_mark_session_clean_exit,
            storage_append_diagnostic_log,
            storage_read_diagnostics_log,
            storage_clear_diagnostics_log,
            stage_server_start,
            stage_server_stop,
            stage_server_status,
            stage_server_update_state,
            midi_list_ports,
            midi_reconnect,
            cloud_sync_google_drive,
            send_freestyler_packet,
            test_freestyler_connection,
            propresenter_test,
            propresenter_trigger,
            qlc_send_osc,
            qlc_update_config,
            qlc_connect,
            qlc_disconnect,
            qlc_set_auto_connect,
            qlc_get_status,
            qlc_send_scene,
            qlc_trigger_blackout,
            obs_connect,
            obs_disconnect,
            obs_set_scene,
            lan_sync_start_master,
            lan_sync_start_slave,
            lan_sync_stop,
            lan_sync_get_status,
            lan_sync_broadcast_cue,
        ])
        .build(tauri::generate_context!())
        .expect("Error iniciando Pulso (Tauri v2)");

    app.run(move |app_handle, event| {
        if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
            stage_server.stop();
            qlc.stop_monitor();
            let _ = storage::mark_session_clean_exit(app_handle, true);
        }
    });
}
