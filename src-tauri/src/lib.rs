//! Puente Tauri <-> backend TypeScript (sidecar).
//!
//! Responsabilidades (y nada más):
//! - Lanzar el sidecar `medfex-backend` (Node/TS con @opencode/sdk embebido) pasándole
//!   token, directorio de datos y plantilla .opencode por entorno.
//! - Exponer `api_request`: proxy HTTP a 127.0.0.1:<port> con el token (la webview no lo ve).
//! - Consumir el SSE del backend y re-emitirlo como evento Tauri `opencode://event`.
//! - Apagar el sidecar al cerrar la app.
//!
//! El token se persiste en <app_data_dir>/backend-token (0600 en Unix).

use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::TcpStream,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant},
};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_shell::{process::CommandChild, ShellExt};

const DEFAULT_PORT: u16 = 47631;

pub struct BackendState {
    token: String,
    port: u16,
    child: Mutex<Option<CommandChild>>,
}

fn backend_port() -> u16 {
    std::env::var("MEDFEX_BACKEND_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(DEFAULT_PORT)
}

fn load_or_create_token(path: &PathBuf) -> String {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(existing) = fs::read_to_string(path) {
        let existing = existing.trim();
        if existing.len() >= 32 {
            return existing.to_string();
        }
    }
    // Token aleatorio simple sin dependencias extra: tiempo + pid + /dev/urandom si existe.
    let mut seed = String::new();
    if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
        let mut buf = [0u8; 32];
        if f.read_exact(&mut buf).is_ok() {
            seed = buf.iter().map(|b| format!("{:02x}", b)).collect();
        }
    }
    if seed.is_empty() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        seed = format!("{:032x}{:08x}", nanos ^ (std::process::id() as u128).rotate_left(37), std::process::id());
    }
    let _ = fs::write(path, &seed);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    seed
}

/// Una petición HTTP/1.1 simple con `Connection: close` (el backend responde con Content-Length).
/// Devuelve (status, body). No usar para SSE (eso va en `forward_events`).
fn http_request(port: u16, token: Option<&str>, method: &str, path: &str, body: Option<&str>) -> Result<(u16, String), String> {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).map_err(|e| format!("sin conexión al backend: {e}"))?;
    stream.set_read_timeout(Some(Duration::from_secs(120))).ok();
    let body = body.unwrap_or("");
    let mut req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n",
        body.len()
    );
    if let Some(token) = token {
        req.push_str(&format!("Authorization: Bearer {token}\r\n"));
    }
    req.push_str("\r\n");
    req.push_str(body);
    stream.write_all(req.as_bytes()).map_err(|e| e.to_string())?;
    let mut raw = String::new();
    stream.read_to_string(&mut raw).map_err(|e| e.to_string())?;
    let status: u16 = raw
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(500);
    let payload = raw.split("\r\n\r\n").nth(1).unwrap_or("").to_string();
    Ok((status, payload))
}

#[tauri::command]
async fn api_request(
    state: State<'_, BackendState>,
    method: String,
    path: String,
    body: Option<Value>,
) -> Result<Value, String> {
    let token = state.token.clone();
    let port = state.port;
    tauri::async_runtime::spawn_blocking(move || {
        let body_str = body.map(|b| b.to_string());
        let (status, payload) = http_request(port, Some(&token), &method, &path, body_str.as_deref())?;
        if status >= 400 {
            let msg = serde_json::from_str::<Value>(&payload)
                .ok()
                .and_then(|v| v.get("error").and_then(|e| e.get("message")).and_then(|m| m.as_str()).map(|s| s.to_string()))
                .unwrap_or(payload);
            return Err(format!("{msg} (HTTP {status})"));
        }
        serde_json::from_str::<Value>(&payload).map_err(|e| format!("respuesta no JSON del backend: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn backend_status(state: State<'_, BackendState>) -> Value {
    let running = state.child.lock().map(|c| c.is_some()).unwrap_or(false);
    json!({ "running": running, "port": state.port })
}

/// Hilo SSE: se reconecta solo mientras el sidecar viva y re-emite cada evento a la webview.
fn forward_events(app: AppHandle, port: u16, token: String) {
    std::thread::spawn(move || loop {
        let stream = TcpStream::connect(("127.0.0.1", port));
        let stream = match stream {
            Ok(s) => s,
            Err(_) => {
                std::thread::sleep(Duration::from_secs(1));
                continue;
            }
        };
        let mut stream = stream;
        let req = format!(
            "GET /api/events HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {token}\r\nConnection: keep-alive\r\n\r\n"
        );
        if stream.write_all(req.as_bytes()).is_err() {
            std::thread::sleep(Duration::from_secs(1));
            continue;
        }
        let reader = BufReader::new(stream);
        for line in reader.lines() {
            let Ok(line) = line else { break };
            if let Some(data) = line.strip_prefix("data: ") {
                if let Ok(value) = serde_json::from_str::<Value>(data) {
                    let _ = app.emit("opencode://event", value);
                }
            }
        }
        std::thread::sleep(Duration::from_secs(1));
    });
}

fn wait_ready(port: u16) -> bool {
    let deadline = Instant::now() + Duration::from_secs(60);
    while Instant::now() < deadline {
        if let Ok((status, _)) = http_request(port, None, "GET", "/health", None) {
            if status == 200 {
                return true;
            }
        }
        std::thread::sleep(Duration::from_millis(400));
    }
    false
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![api_request, backend_status])
        .setup(|app| {
            let port = backend_port();
            let data_dir = app.path().app_data_dir()?;
            fs::create_dir_all(&data_dir).ok();
            let token = load_or_create_token(&data_dir.join("backend-token"));
            let template_dir = app.path().resource_dir()?.join(".opencode");

            // Entry del backend: lo usa el wrapper (env) y el modo node-copy (argv = binario Node).
            let backend_entry = app.path().resource_dir()?.join("backend").join("dist").join("src").join("index.js");
            let sidecar = app
                .shell()
                .sidecar("medfex-backend")
                .map_err(|e| format!("no se encontró el sidecar medfex-backend: {e}"))?
                .args([backend_entry.to_string_lossy().to_string()])
                .env("MEDFEX_BACKEND_ENTRY", backend_entry.to_string_lossy().to_string())
                .env("MEDFEX_BACKEND_TOKEN", &token)
                .env("MEDFEX_DATA_DIR", data_dir.to_string_lossy().to_string())
                .env("MEDFEX_TEMPLATE_DIR", template_dir.to_string_lossy().to_string())
                .env("MEDFEX_BACKEND_PORT", port.to_string());
            let (_rx, child) = sidecar.spawn().map_err(|e| format!("no se pudo lanzar el backend: {e}"))?;

            app.manage(BackendState {
                token: token.clone(),
                port,
                child: Mutex::new(Some(child)),
            });

            let handle = app.handle().clone();
            std::thread::spawn(move || {
                if wait_ready(port) {
                    let _ = handle.emit("opencode://event", json!({ "type": "backend.connected", "receivedAt": 0, "event": null }));
                    forward_events(handle.clone(), port, token);
                } else {
                    eprintln!("[medfex] el backend no respondió a tiempo (¿sidecar compilado con `npm run sidecar:build`?)");
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error al construir la app de Medfex")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                if let Some(state) = app.try_state::<BackendState>() {
                    if let Ok(mut guard) = state.child.lock() {
                        if let Some(child) = guard.take() {
                            let _ = child.kill();
                        }
                    }
                }
            }
        });
}
