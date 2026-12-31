//! Offline local SQLite & JSON storage + native directory scanning for Pulso.
//! Operates 100% offline on Windows, macOS, Ubuntu/Linux, ChromeOS, and Huawei MatePad / Android.

use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredStemFile {
    pub file_name: String,
    pub full_path: String,
    pub size_bytes: u64,
    pub extension: String,
}

fn db_path(app: &AppHandle) -> Result<PathBuf> {
    let dir = app
        .path()
        .app_data_dir()
        .context("No se pudo resolver el directorio de datos local del sistema")?;
    fs::create_dir_all(&dir)?;
    Ok(dir.join("pulso_library.sqlite"))
}

fn open_db(app: &AppHandle) -> Result<Connection> {
    let conn = Connection::open(db_path(app)?)?;
    conn.execute(
        "CREATE TABLE IF NOT EXISTS setlists (
            id TEXT PRIMARY KEY,
            json_payload TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )",
        [],
    )?;
    conn.execute(
        "CREATE TABLE IF NOT EXISTS folder_bookmarks (
            song_id TEXT PRIMARY KEY,
            folder_path TEXT NOT NULL
        )",
        [],
    )?;
    Ok(conn)
}

/// Saves the entire offline setlist bundle into the native SQLite database.
pub fn save_setlist_json(app: &AppHandle, id: &str, json_payload: &str, updated_at: &str) -> Result<()> {
    let conn = open_db(app)?;
    conn.execute(
        "INSERT INTO setlists (id, json_payload, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(id) DO UPDATE SET json_payload = excluded.json_payload, updated_at = excluded.updated_at",
        params![id, json_payload, updated_at],
    )?;
    Ok(())
}

/// Loads the stored offline setlist JSON payload if present.
pub fn load_setlist_json(app: &AppHandle, id: &str) -> Result<Option<String>> {
    let conn = open_db(app)?;
    let mut stmt = conn.prepare("SELECT json_payload FROM setlists WHERE id = ?1")?;
    let mut rows = stmt.query(params![id])?;
    if let Some(row) = rows.next()? {
        let payload: String = row.get(0)?;
        return Ok(Some(payload));
    }
    Ok(None)
}

/// Saves the real OS directory path of a multitrack song so stems persist across restarts.
pub fn save_folder_bookmark(app: &AppHandle, song_id: &str, folder_path: &str) -> Result<()> {
    let conn = open_db(app)?;
    conn.execute(
        "INSERT INTO folder_bookmarks (song_id, folder_path)
         VALUES (?1, ?2)
         ON CONFLICT(song_id) DO UPDATE SET folder_path = excluded.folder_path",
        params![song_id, folder_path],
    )?;
    Ok(())
}

/// Scans a real OS folder for supported multitrack audio files (WAV, AIFF, FLAC, MP3, M4A).
pub fn scan_multitrack_folder(folder_path: &str) -> Result<Vec<DiscoveredStemFile>> {
    let dir = Path::new(folder_path);
    if !dir.exists() || !dir.is_dir() {
        return Ok(Vec::new());
    }

    let allowed = ["wav", "aiff", "aif", "flac", "mp3", "m4a"];
    let mut files = Vec::new();

    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .unwrap_or_default();

        if !allowed.contains(&ext.as_str()) {
            continue;
        }

        let meta = entry.metadata()?;
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default()
            .to_string();

        files.push(DiscoveredStemFile {
            file_name,
            full_path: path.to_string_lossy().to_string(),
            size_bytes: meta.len(),
            extension: ext.to_uppercase(),
        });
    }

    files.sort_by(|a, b| a.file_name.to_lowercase().cmp(&b.file_name.to_lowercase()));
    Ok(files)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioPathStatus {
    pub path: String,
    pub exists: bool,
    pub size_bytes: u64,
}

fn app_data_root(app: &AppHandle) -> Result<PathBuf> {
    let dir = app
        .path()
        .app_data_dir()
        .context("No se pudo resolver el directorio appDataDir")?;
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

const MAX_ROTATING_BACKUPS: usize = 5;
const MAX_DIAG_LOG_BYTES: u64 = 512 * 1024;

/// Persists the entire Pulso library & setlist metadata into `appDataDir/pulso_library.json`
/// while rotating the last 5 automatic backups (`pulso_library.bak.1.json`..`.bak.5.json`)
/// plus `pulso_library.bak.json` via atomic temp-file rename so sudden power loss never corrupts data.
pub fn save_library_json_with_backup(app: &AppHandle, json_payload: &str) -> Result<String> {
    // Validate JSON structure before overwriting the live library
    let _: serde_json::Value =
        serde_json::from_str(json_payload).context("Payload JSON de librería inválido")?;

    let root = app_data_root(app)?;
    let main_path = root.join("pulso_library.json");
    let bak_path = root.join("pulso_library.bak.json");
    let tmp_path = root.join("pulso_library.json.tmp");

    if main_path.exists() {
        // Rotate .bak.4 -> .bak.5, ..., .bak.1 -> .bak.2, current -> .bak.1
        for idx in (1..MAX_ROTATING_BACKUPS).rev() {
            let src = root.join(format!("pulso_library.bak.{}.json", idx));
            let dst = root.join(format!("pulso_library.bak.{}.json", idx + 1));
            if src.exists() {
                let _ = fs::rename(&src, &dst);
            }
        }
        let bak_1 = root.join("pulso_library.bak.1.json");
        let _ = fs::copy(&main_path, &bak_1);
        let _ = fs::copy(&main_path, &bak_path);
    }

    fs::write(&tmp_path, json_payload.as_bytes())
        .context("No se pudo escribir pulso_library.json.tmp")?;
    fs::rename(&tmp_path, &main_path)
        .context("No se pudo reemplazar atómicamente pulso_library.json")?;

    Ok(main_path.to_string_lossy().to_string())
}

/// Loads `appDataDir/pulso_library.json`, automatically falling back across `pulso_library.bak.json`
/// and the 5 rotating backups if the primary file is missing or unreadable/corrupted.
pub fn load_library_json_with_fallback(app: &AppHandle) -> Result<Option<String>> {
    let root = app_data_root(app)?;
    let main_path = root.join("pulso_library.json");

    if main_path.exists() {
        if let Ok(contents) = fs::read_to_string(&main_path) {
            if serde_json::from_str::<serde_json::Value>(&contents).is_ok() {
                return Ok(Some(contents));
            }
        }
    }

    let mut candidates = Vec::with_capacity(MAX_ROTATING_BACKUPS + 1);
    candidates.push(root.join("pulso_library.bak.json"));
    for idx in 1..=MAX_ROTATING_BACKUPS {
        candidates.push(root.join(format!("pulso_library.bak.{}.json", idx)));
    }

    for bak_path in candidates {
        if bak_path.exists() {
            if let Ok(backup_contents) = fs::read_to_string(&bak_path) {
                if serde_json::from_str::<serde_json::Value>(&backup_contents).is_ok() {
                    // Self-heal primary file from latest valid backup
                    let _ = fs::copy(&bak_path, &main_path);
                    let _ = append_diagnostic_log(
                        app,
                        "WARN",
                        "BACKUP",
                        &format!("Librería restaurada desde respaldo {}", bak_path.display()),
                    );
                    return Ok(Some(backup_contents));
                }
            }
        }
    }

    Ok(None)
}

/// Atomically persists the lightweight `pulso_session_recovery.json` snapshot for crash/power-loss recovery.
pub fn save_session_recovery(app: &AppHandle, json_payload: &str) -> Result<()> {
    let _: serde_json::Value =
        serde_json::from_str(json_payload).context("Payload JSON de recuperación inválido")?;
    let root = app_data_root(app)?;
    let target = root.join("pulso_session_recovery.json");
    let tmp = root.join("pulso_session_recovery.json.tmp");
    fs::write(&tmp, json_payload.as_bytes())
        .context("No se pudo escribir pulso_session_recovery.json.tmp")?;
    fs::rename(&tmp, &target)
        .context("No se pudo reemplazar atómicamente pulso_session_recovery.json")?;
    Ok(())
}

/// Loads `pulso_session_recovery.json` if present on disk.
pub fn load_session_recovery(app: &AppHandle) -> Result<Option<String>> {
    let root = app_data_root(app)?;
    let target = root.join("pulso_session_recovery.json");
    if !target.exists() {
        return Ok(None);
    }
    match fs::read_to_string(&target) {
        Ok(raw) if serde_json::from_str::<serde_json::Value>(&raw).is_ok() => Ok(Some(raw)),
        _ => Ok(None),
    }
}

/// Updates only the `"clean_exit"` flag in `pulso_session_recovery.json` on normal shutdown/startup.
pub fn mark_session_clean_exit(app: &AppHandle, clean_exit: bool) -> Result<()> {
    let root = app_data_root(app)?;
    let target = root.join("pulso_session_recovery.json");
    if !target.exists() {
        return Ok(());
    }
    let raw = fs::read_to_string(&target)?;
    let mut doc: serde_json::Value = serde_json::from_str(&raw)?;
    if let Some(obj) = doc.as_object_mut() {
        obj.insert("clean_exit".to_string(), serde_json::Value::Bool(clean_exit));
    }
    let serialized = serde_json::to_string_pretty(&doc)?;
    let tmp = root.join("pulso_session_recovery.json.tmp");
    fs::write(&tmp, serialized.as_bytes())?;
    fs::rename(&tmp, &target)?;
    Ok(())
}

/// Appends a timestamped critical event to `appDataDir/pulso_diagnostics.log` with automatic rotation.
pub fn append_diagnostic_log(
    app: &AppHandle,
    level: &str,
    category: &str,
    message: &str,
) -> Result<()> {
    use std::io::Write;
    let root = app_data_root(app)?;
    let log_path = root.join("pulso_diagnostics.log");
    if let Ok(meta) = fs::metadata(&log_path) {
        if meta.len() > MAX_DIAG_LOG_BYTES {
            let rotated = root.join("pulso_diagnostics.log.1");
            let _ = fs::rename(&log_path, &rotated);
        }
    }
    let epoch_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let safe_msg = message.replace(['\r', '\n'], " ");
    let line = format!("[{}] [{}] [{}] {}\n", epoch_secs, level, category, safe_msg);
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)?;
    file.write_all(line.as_bytes())?;
    Ok(())
}

/// Reads the trailing lines of `appDataDir/pulso_diagnostics.log` for display in Settings.
pub fn read_diagnostic_log(app: &AppHandle, max_lines: usize) -> Result<String> {
    let root = app_data_root(app)?;
    let log_path = root.join("pulso_diagnostics.log");
    if !log_path.exists() {
        return Ok(String::new());
    }
    let content = fs::read_to_string(&log_path)?;
    let limit = max_lines.clamp(20, 1000);
    let lines: Vec<&str> = content.lines().collect();
    let start = lines.len().saturating_sub(limit);
    Ok(lines[start..].join("\n"))
}

/// Clears `appDataDir/pulso_diagnostics.log`.
pub fn clear_diagnostic_log(app: &AppHandle) -> Result<()> {
    let root = app_data_root(app)?;
    let log_path = root.join("pulso_diagnostics.log");
    fs::write(&log_path, b"")?;
    Ok(())
}

/// Verifies whether absolute audio stem file paths still exist on disk without decoding them.
pub fn verify_audio_paths(paths: Vec<String>) -> Vec<AudioPathStatus> {
    paths
        .into_iter()
        .map(|raw| {
            let trimmed = raw.trim().to_string();
            if trimmed.is_empty() {
                return AudioPathStatus {
                    path: raw,
                    exists: false,
                    size_bytes: 0,
                };
            }
            let p = Path::new(&trimmed);
            match fs::metadata(p) {
                Ok(meta) if meta.is_file() => AudioPathStatus {
                    path: trimmed,
                    exists: true,
                    size_bytes: meta.len(),
                },
                _ => AudioPathStatus {
                    path: trimmed,
                    exists: false,
                    size_bytes: 0,
                },
            }
        })
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableShowStemCopy {
    pub song_id: String,
    pub stem_id: String,
    pub source_path: String,
    pub relative_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableShowExportResult {
    pub exported_dir: String,
    pub manifest_path: String,
    pub copied_files: usize,
    pub missing_files: Vec<String>,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableShowImportResult {
    pub source_dir: String,
    pub manifest_json: String,
    pub resolved_files: usize,
    pub missing_files: Vec<String>,
}

/// Sanitizes a relative path into safe path segments (prevents path traversal across OSes).
fn safe_relative_segments(rel: &str) -> PathBuf {
    let mut clean = PathBuf::new();
    for seg in rel.replace('\\', "/").split('/') {
        let trimmed = seg.trim();
        if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
            continue;
        }
        clean.push(trimmed);
    }
    clean
}

/// Exports a self-contained portable show folder containing all referenced audio stems
/// and an atomic `show_manifest.json` using cross-platform relative paths.
pub fn export_portable_show(
    dest_dir: &str,
    manifest_json: &str,
    stems: Vec<PortableShowStemCopy>,
) -> Result<PortableShowExportResult> {
    let _: serde_json::Value =
        serde_json::from_str(manifest_json).context("El manifiesto del show no es JSON válido")?;

    let root = Path::new(dest_dir);
    fs::create_dir_all(root).context("No se pudo crear la carpeta de destino del show")?;

    let mut copied_files = 0usize;
    let mut missing_files = Vec::new();
    let mut total_bytes = 0u64;

    for item in stems {
        let src = Path::new(item.source_path.trim());
        if item.source_path.trim().is_empty() || !src.exists() || !src.is_file() {
            missing_files.push(item.source_path);
            continue;
        }
        let rel_clean = safe_relative_segments(&item.relative_path);
        let dst = root.join(rel_clean);
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent)?;
        }
        let bytes = fs::copy(src, &dst)
            .with_context(|| format!("No se pudo copiar {}", src.display()))?;
        copied_files += 1;
        total_bytes += bytes;
    }

    let manifest_path = root.join("show_manifest.json");
    let tmp_manifest = root.join("show_manifest.json.tmp");
    fs::write(&tmp_manifest, manifest_json.as_bytes())
        .context("No se pudo escribir show_manifest.json.tmp")?;
    fs::rename(&tmp_manifest, &manifest_path)
        .context("No se pudo guardar atómicamente show_manifest.json")?;

    Ok(PortableShowExportResult {
        exported_dir: root.to_string_lossy().to_string(),
        manifest_path: manifest_path.to_string_lossy().to_string(),
        copied_files,
        missing_files,
        total_bytes,
    })
}

fn resolve_show_songs_paths(
    songs: &mut [serde_json::Value],
    root: &Path,
    resolved_files: &mut usize,
    missing_files: &mut Vec<String>,
) {
    for song in songs.iter_mut() {
        if let Some(stems) = song.get_mut("stems").and_then(|v| v.as_array_mut()) {
            for stem in stems.iter_mut() {
                let rel = stem
                    .get("relativeFilePath")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                if let Some(rel_str) = rel {
                    let rel_clean = safe_relative_segments(&rel_str);
                    if rel_clean.as_os_str().is_empty() {
                        if let Some(obj) = stem.as_object_mut() {
                            obj.remove("nativeFilePath");
                            obj.insert("hasCustomFile".to_string(), serde_json::Value::Bool(false));
                        }
                        missing_files.push(rel_str);
                        continue;
                    }
                    let resolved = root.join(rel_clean);
                    let resolved_str = resolved.to_string_lossy().to_string();
                    if resolved.exists() && resolved.is_file() {
                        *resolved_files += 1;
                        if let Some(obj) = stem.as_object_mut() {
                            obj.insert(
                                "nativeFilePath".to_string(),
                                serde_json::Value::String(resolved_str),
                            );
                            obj.insert("hasCustomFile".to_string(), serde_json::Value::Bool(true));
                        }
                    } else {
                        // Never keep a stale absolute path from the exporting machine
                        if let Some(obj) = stem.as_object_mut() {
                            obj.remove("nativeFilePath");
                            obj.insert("hasCustomFile".to_string(), serde_json::Value::Bool(false));
                        }
                        missing_files.push(rel_str);
                    }
                } else if let Some(obj) = stem.as_object_mut() {
                    // Strip stale absolute path if stem was not bundled as a relative file
                    let has_stale_abs = obj
                        .get("nativeFilePath")
                        .and_then(|v| v.as_str())
                        .map(|p| !p.trim().is_empty() && !Path::new(p).exists())
                        .unwrap_or(false);
                    if has_stale_abs {
                        obj.remove("nativeFilePath");
                        obj.insert("hasCustomFile".to_string(), serde_json::Value::Bool(false));
                    }
                }
            }
        }
    }
}

/// Imports a portable show folder by reading `show_manifest.json` and resolving every
/// relative stem path to its absolute local path on Windows/macOS/Linux.
pub fn import_portable_show(source_dir: &str) -> Result<PortableShowImportResult> {
    let root = Path::new(source_dir);
    let manifest_path = root.join("show_manifest.json");
    if !manifest_path.exists() {
        anyhow::bail!("No se encontró show_manifest.json en la carpeta seleccionada");
    }

    let raw = fs::read_to_string(&manifest_path)
        .context("No se pudo leer show_manifest.json")?;
    let mut doc: serde_json::Value =
        serde_json::from_str(&raw).context("show_manifest.json contiene JSON inválido")?;

    let mut resolved_files = 0usize;
    let mut missing_files = Vec::new();

    if let Some(songs) = doc.get_mut("songs").and_then(|v| v.as_array_mut()) {
        resolve_show_songs_paths(songs, root, &mut resolved_files, &mut missing_files);
    }
    if let Some(library) = doc.get_mut("library").and_then(|v| v.as_array_mut()) {
        resolve_show_songs_paths(library, root, &mut resolved_files, &mut missing_files);
    }

    let manifest_json = serde_json::to_string_pretty(&doc)?;
    Ok(PortableShowImportResult {
        source_dir: root.to_string_lossy().to_string(),
        manifest_json,
        resolved_files,
        missing_files,
    })
}

