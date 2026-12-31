//! Native cross-platform USB MIDI input supervisor (`midir`) with auto-reconnect.
//! Runs exclusively on a dedicated background thread so the real-time `cpal`
//! audio callback is never blocked or contended.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMidiMessage {
    #[serde(rename = "type")]
    pub msg_type: String, // "note" | "cc" | "pc"
    pub channel: u8,      // 1..=16
    pub data1: u8,        // 0..=127
    pub data2: u8,        // 0..=127
    pub raw_hex: String,
    pub port_name: String,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMidiPortInfo {
    pub id: String,
    pub name: String,
}

pub struct NativeMidiManager {
    connected_ports: Arc<Mutex<Vec<NativeMidiPortInfo>>>,
    reconnect_flag: Arc<AtomicBool>,
    running: Arc<AtomicBool>,
}

impl Default for NativeMidiManager {
    fn default() -> Self {
        Self::new()
    }
}

impl NativeMidiManager {
    pub fn new() -> Self {
        Self {
            connected_ports: Arc::new(Mutex::new(Vec::new())),
            reconnect_flag: Arc::new(AtomicBool::new(false)),
            running: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn list_ports(&self) -> Vec<NativeMidiPortInfo> {
        self.connected_ports.lock().clone()
    }

    pub fn request_reconnect(&self) {
        self.reconnect_flag.store(true, Ordering::Release);
    }

    #[cfg(not(target_os = "android"))]
    pub fn start<F, D>(&self, on_message: F, on_devices_changed: D)
    where
        F: Fn(NativeMidiMessage) + Send + Sync + 'static,
        D: Fn(Vec<NativeMidiPortInfo>) + Send + Sync + 'static,
    {
        if self.running.swap(true, Ordering::AcqRel) {
            return;
        }

        let ports_state = Arc::clone(&self.connected_ports);
        let reconnect = Arc::clone(&self.reconnect_flag);
        let running = Arc::clone(&self.running);
        let on_message = Arc::new(on_message);
        let on_devices_changed = Arc::new(on_devices_changed);

        let _ = std::thread::Builder::new()
            .name("pulso-midi-supervisor".to_string())
            .spawn(move || {
                use midir::{Ignore, MidiInput, MidiInputConnection};
                use std::collections::HashMap;
                use std::time::Duration;

                let mut active_conns: HashMap<String, MidiInputConnection<()>> = HashMap::new();
                let mut last_port_names: Vec<String> = Vec::new();

                while running.load(Ordering::Acquire) {
                    let force_reconnect = reconnect.swap(false, Ordering::AcqRel);
                    if force_reconnect {
                        active_conns.clear();
                        last_port_names.clear();
                    }

                    // Enumerate current USB MIDI ports with a temporary probe instance
                    let available_names: Vec<String> = match MidiInput::new("Pulso-MIDI-Probe") {
                        Ok(probe) => probe
                            .ports()
                            .iter()
                            .filter_map(|p| probe.port_name(p).ok())
                            .collect(),
                        Err(e) => {
                            log::warn!("midir probe error: {e}");
                            Vec::new()
                        }
                    };

                    // Drop stale connections for unplugged USB controllers
                    active_conns.retain(|name, _| available_names.contains(name));

                    // Auto-connect any newly plugged USB MIDI controller
                    for port_name in &available_names {
                        if active_conns.contains_key(port_name) {
                            continue;
                        }
                        if let Ok(mut midi_in) = MidiInput::new(&format!("Pulso-In-{port_name}")) {
                            midi_in.ignore(Ignore::SysexAndTime);
                            let target_port = midi_in
                                .ports()
                                .into_iter()
                                .find(|p| midi_in.port_name(p).ok().as_deref() == Some(port_name.as_str()));

                            if let Some(port) = target_port {
                                let cb_msg = Arc::clone(&on_message);
                                let p_name = port_name.clone();
                                match midi_in.connect(
                                    &port,
                                    "pulso-input",
                                    move |_stamp, bytes, _| {
                                        if let Some(msg) = parse_midi_bytes(bytes, &p_name) {
                                            cb_msg(msg);
                                        }
                                    },
                                    (),
                                ) {
                                    Ok(conn) => {
                                        log::info!("MIDI conectado: {port_name}");
                                        active_conns.insert(port_name.clone(), conn);
                                    }
                                    Err(e) => {
                                        log::warn!("No se pudo conectar puerto MIDI {port_name}: {e}");
                                    }
                                }
                            }
                        }
                    }

                    let mut current_sorted = active_conns.keys().cloned().collect::<Vec<_>>();
                    current_sorted.sort();
                    if current_sorted != last_port_names {
                        last_port_names = current_sorted.clone();
                        let list: Vec<NativeMidiPortInfo> = current_sorted
                            .iter()
                            .enumerate()
                            .map(|(idx, name)| NativeMidiPortInfo {
                                id: format!("midir-{idx}-{name}"),
                                name: name.clone(),
                            })
                            .collect();
                        *ports_state.lock() = list.clone();
                        on_devices_changed(list);
                    }

                    std::thread::sleep(Duration::from_millis(1600));
                }
            });
    }

    #[cfg(target_os = "android")]
    pub fn start<F, D>(&self, _on_message: F, _on_devices_changed: D)
    where
        F: Fn(NativeMidiMessage) + Send + Sync + 'static,
        D: Fn(Vec<NativeMidiPortInfo>) + Send + Sync + 'static,
    {
        self.running.store(true, Ordering::Release);
    }
}

#[cfg(not(target_os = "android"))]
fn parse_midi_bytes(data: &[u8], port_name: &str) -> Option<NativeMidiMessage> {
    if data.len() < 2 {
        return None;
    }
    let status = data[0];
    let cmd = status & 0xf0;
    let channel = (status & 0x0f) + 1;
    let data1 = data[1];
    let data2 = if data.len() >= 3 { data[2] } else { 0 };

    let msg_type = match cmd {
        0x90 if data2 > 0 => "note",
        0xb0 => "cc",
        0xc0 => "pc",
        _ => return None,
    };

    let raw_hex = data
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect::<Vec<_>>()
        .join(" ");

    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    Some(NativeMidiMessage {
        msg_type: msg_type.to_string(),
        channel,
        data1,
        data2,
        raw_hex,
        port_name: port_name.to_string(),
        timestamp,
    })
}
