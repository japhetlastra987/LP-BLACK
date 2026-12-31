# Pulso — Compilación Nativa Multiplataforma (Tauri v2 + Rust)

## Requisitos
- Node.js 20+ y npm
- Rust (`rustup`) 1.78+
- CLI de Tauri v2 (`npm install -D @tauri-apps/cli`)

## Comandos por Plataforma

### 1. Windows (`.exe` / `.msi` — ASIO + WASAPI Exclusivo)
```bash
npm run tauri:build
```

### 2. macOS Universal (`.dmg` / `.app` Intel + Apple Silicon — CoreAudio)
```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run tauri:mac:universal
```

### 3. Ubuntu / Linux & ChromeOS Crostini (`.deb` / `.AppImage` — ALSA + JACK)
```bash
sudo apt install libasound2-dev libjack-jackd2-dev libwebkit2gtk-4.1-dev libgtk-3-dev
npm run tauri:linux:build
```

### 4. Huawei MatePad / HarmonyOS / Android (`.apk` / `.aab` — Oboe / AAudio / OpenSL ES)
- Sin dependencias de Google Play Services (GMS), compatible con Huawei AppGallery y HarmonyOS.
- Soporta interfaces USB-C multicanal (Focusrite, Behringer, M-Audio, MOTU) vía USB Host.
```bash
npm run tauri:android:init
npm run tauri:android:build
```
