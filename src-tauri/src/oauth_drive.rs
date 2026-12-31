//! Native Google Drive OAuth 2.0 PKCE Loopback Flow (Zero Google Play Services).
//!
//! Opens the user's system browser via `tauri-plugin-opener`, listens on an ephemeral
//! `127.0.0.1` loopback port for the authorization code, and works identically on
//! Windows, macOS, Ubuntu/Linux, ChromeOS, and Huawei MatePad / HarmonyOS tablets.

use anyhow::{anyhow, Result};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::Url;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveOAuthStart {
    pub auth_url: String,
    pub redirect_uri: String,
    pub code_verifier: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveOAuthCallback {
    pub code: String,
    pub state: String,
    pub redirect_uri: String,
}

/// Generates a PKCE challenge + state and prepares the Google Drive read-only OAuth URL.
/// The user provides their own Desktop/Installed OAuth Client ID at runtime (never hardcoded).
pub fn build_pkce_auth_url(client_id: &str, port: u16) -> Result<DriveOAuthStart> {
    let mut verifier_bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut verifier_bytes);
    let code_verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);

    let mut hasher = Sha256::new();
    hasher.update(code_verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(hasher.finalize());

    let mut state_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut state_bytes);
    let state = URL_SAFE_NO_PAD.encode(state_bytes);

    let redirect_uri = format!("http://127.0.0.1:{}/oauth/callback", port);
    let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth")?;
    url.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", "https://www.googleapis.com/auth/drive.readonly")
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("access_type", "offline")
        .append_pair("state", &state);

    Ok(DriveOAuthStart {
        auth_url: url.to_string(),
        redirect_uri,
        code_verifier,
        state,
    })
}

/// Waits once on `127.0.0.1:<port>` for the browser redirect containing `?code=...&state=...`.
pub async fn await_loopback_callback(listener: TcpListener, expected_state: &str) -> Result<DriveOAuthCallback> {
    let redirect_uri = format!("http://{}/oauth/callback", listener.local_addr()?);
    let (mut stream, _) = listener.accept().await?;
    let mut buf = [0u8; 4096];
    let n = stream.read(&mut buf).await?;
    let req = String::from_utf8_lossy(&buf[..n]);
    let first_line = req.lines().next().unwrap_or_default();
    let path_part = first_line.split_whitespace().nth(1).unwrap_or("/");
    let full = Url::parse(&format!("http://127.0.0.1{}", path_part))?;

    let code = full
        .query_pairs()
        .find(|(k, _)| k == "code")
        .map(|(_, v)| v.to_string())
        .ok_or_else(|| anyhow!("No se recibió código de autorización OAuth"))?;
    let state = full
        .query_pairs()
        .find(|(k, _)| k == "state")
        .map(|(_, v)| v.to_string())
        .unwrap_or_default();

    let ok = state == expected_state;
    let body = if ok {
        "<html><body style='background:#0B0D11;color:#fff;font-family:sans-serif;text-align:center;padding:48px'><h2>Pulso conectado a Google Drive</h2><p>Ya puedes cerrar esta ventana y volver a la aplicación.</p></body></html>"
    } else {
        "<html><body style='background:#0B0D11;color:#fca5a5;font-family:sans-serif;text-align:center;padding:48px'><h2>Error de verificación de estado OAuth</h2></body></html>"
    };

    let response = format!(
        "HTTP/1.1 {} OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        if ok { 200 } else { 400 },
        body.len(),
        body
    );
    let _ = stream.write_all(response.as_bytes()).await;

    if !ok {
        return Err(anyhow!("El parámetro state de OAuth no coincide"));
    }

    Ok(DriveOAuthCallback {
        code,
        state,
        redirect_uri,
    })
}
