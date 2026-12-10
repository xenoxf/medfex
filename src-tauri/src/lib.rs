//! Puente Tauri <-> worker backend TypeScript por IPC interno (tuberías).
//!
//! El backend NO es un servidor aparte: no hay HTTP, ni puerto, ni token.
//! Rust (este proceso, el único visible para el usuario) lanza el worker
//! `@opencode/sdk` como hijo interno gestionado por él y se comunica por
//! stdin/stdout con frames NDJSON:
//! - Rust -> worker:   `{"id":1,"method":"POST","path":"/api/...","body":{...}}`
//! - worker -> Rust:   `{"id":1,"status":200,"payload":...}` (respuesta)
//! - worker -> Rust:   `{"event":{...}}` (evento OpenCode -> webview)
//! - worker -> Rust:   `{"ready":{...}}` (primer frame al arrancar)
//! - stderr del worker: logs humanos (hereda la consola).
//!
//! Por qué el worker es un proceso hijo y no un hilo de Rust: el backend y
//! `@opencode/sdk` son Node/Bun (node:fs, child_process, worker_threads y
//! addons nativos `.node` de pty/photon/watcher); no existen en un runtime JS
//! embebido en Rust (Boa/QuickJS/V8 a pelo no traen APIs de Node). La única
//! vía a "un solo proceso OS" sería linkar libnode completo dentro del
//! binario Rust (~90MB, ABI exacto por plataforma): desproporcionado y
//! frágil frente a empaquetar el worker dentro del bundle de la app.
//! Lo que sí garantiza este diseño: un único ejecutable visible, ningún
//! servidor escuchando, ningún puerto/token que configurar, y ciclo de vida
//! atado a Rust — al cerrar stdin (salir de la app) el worker apaga limpio
//! por EOF; si Rust muere, la tubería se rompe y el worker termina.

use std::{
    collections::HashMap,
    fs,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant},
};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

/// Respuestas pendientes: id de frame -> remitente para entregar el frame completo.
type Pending = Arc<Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>>;

#[derive(Clone)]
struct WorkerConfig {
    data_dir: PathBuf,
    template_dir: PathBuf,
    /// Binario worker (bun-compiled, node-copy o wrapper). None en dev sin compilar -> se usa `node`.
    worker_bin: Option<PathBuf>,
    /// Entry JS del backend (necesario en modo node-copy y para el fallback con node).
    entry_js: Option<PathBuf>,
}

pub struct BackendState {
    cfg: WorkerConfig,
    stdin: Mutex<Option<ChildStdin>>,
    child: Mutex<Option<Child>>,
    /// Serializa (re)arranques del worker para no lanzar dos a la vez.
    spawn_lock: Mutex<()>,
    pending: Pending,
    next_id: AtomicU64,
    alive: Arc<AtomicBool>,
    ready: Arc<AtomicBool>,
}

fn first_existing_file(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|p| p.is_file()).cloned()
}

fn first_existing_dir(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|p| p.is_dir()).cloned()
}

/// Busca un binario `medfex-backend*` en los directorios del bundle/dev, en orden.
fn find_worker_bin(dirs: &[PathBuf]) -> Option<PathBuf> {
    for dir in dirs {
        let Ok(rd) = fs::read_dir(dir) else { continue };
        let mut matches: Vec<PathBuf> = rd
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.is_file()
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.starts_with("medfex-backend"))
                        .unwrap_or(false)
            })
            .collect();
        matches.sort();
        if let Some(first) = matches.into_iter().next() {
            return Some(first);
        }
    }
    None
}

fn resolve_worker(app: &AppHandle, data_dir: PathBuf) -> WorkerConfig {
    let resource_dir = app.path().resource_dir().ok();
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let cwd = std::env::current_dir().ok();

    let mut bin_dirs: Vec<PathBuf> = Vec::new();
    if let Some(r) = &resource_dir {
        bin_dirs.push(r.join("binaries"));
        bin_dirs.push(r.clone());
    }
    if let Some(e) = &exe_dir {
        bin_dirs.push(e.join("binaries"));
        bin_dirs.push(e.clone());
        bin_dirs.push(e.join("..").join("Resources")); // macOS: Contents/MacOS -> Contents/Resources
        bin_dirs.push(e.join("..").join("..").join("binaries")); // dev: target/<profile> -> src-tauri/binaries
    }
    if let Some(c) = &cwd {
        bin_dirs.push(c.join("src-tauri").join("binaries"));
        bin_dirs.push(c.join("binaries"));
    }

    let worker_bin = std::env::var_os("MEDFEX_BACKEND_BIN")
        .map(PathBuf::from)
        .filter(|p| p.is_file())
        .or_else(|| find_worker_bin(&bin_dirs));

    let mut entry_candidates: Vec<PathBuf> = Vec::new();
    if let Ok(v) = std::env::var("MEDFEX_BACKEND_ENTRY") {
        entry_candidates.push(PathBuf::from(v));
    }
    if let Some(r) = &resource_dir {
        entry_candidates.push(r.join("backend").join("dist").join("src").join("index.js"));
    }
    if let Some(e) = &exe_dir {
        entry_candidates.push(e.join("..").join("Resources").join("backend").join("dist").join("src").join("index.js"));
        entry_candidates.push(e.join("..").join("resources").join("backend").join("dist").join("src").join("index.js"));
        entry_candidates.push(e.join("..").join("..").join("..").join("backend").join("dist").join("src").join("index.js"));
    }
    if let Some(c) = &cwd {
        entry_candidates.push(c.join("backend").join("dist").join("src").join("index.js"));
    }
    let entry_js = first_existing_file(&entry_candidates);

    let mut template_candidates: Vec<PathBuf> = Vec::new();
    if let Some(r) = &resource_dir {
        template_candidates.push(r.join(".opencode"));
    }
    if let Some(e) = &exe_dir {
        template_candidates.push(e.join("..").join("Resources").join(".opencode"));
        template_candidates.push(e.join("..").join("..").join("..").join(".opencode"));
    }
    if let Some(c) = &cwd {
        template_candidates.push(c.join(".opencode"));
    }
    let template_dir = first_existing_dir(&template_candidates)
        .or_else(|| resource_dir.as_ref().map(|r| r.join(".opencode")))
        .unwrap_or_else(|| PathBuf::from(".opencode"));

    WorkerConfig { data_dir, template_dir, worker_bin, entry_js }
}

fn build_worker_command(cfg: &WorkerConfig) -> Result<Command, String> {
    let mut cmd = match (&cfg.worker_bin, &cfg.entry_js) {
        (Some(bin), entry) => {
            let mut c = Command::new(bin);
            // node-copy necesita el entry como argv[1]; el binario bun-compiled lo
            // ignora y el wrapper lo reenvía a node. Sin entry en bundle no pasa nada.
            if let Some(entry) = entry {
                c.arg(entry);
            }
            c
        }
        (None, Some(entry)) => {
            let mut c = Command::new("node");
            c.arg(entry);
            c
        }
        (None, None) => {
            return Err(
                "no se encontró el worker del backend (¿compilaste con `npm run sidecar:build` o `npm run backend:build`?)"
                    .to_string(),
            )
        }
    };
    cmd.env("MEDFEX_TRANSPORT", "ipc")
        .env("MEDFEX_DATA_DIR", &cfg.data_dir)
        .env("MEDFEX_TEMPLATE_DIR", &cfg.template_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    if let Some(entry) = &cfg.entry_js {
        cmd.env("MEDFEX_BACKEND_ENTRY", entry);
    }
    Ok(cmd)
}

/// Hilo lector del stdout del worker: demultiplexa respuestas por id y
/// re-emite eventos a la webview. Al llegar EOF (worker terminó) marca el
/// estado como muerto y libera a las peticiones pendientes con error.
fn reader_loop(app: AppHandle, stdout: ChildStdout, pending: Pending, alive: Arc<AtomicBool>, ready: Arc<AtomicBool>) {
    let reader = BufReader::new(stdout);
    for line in reader.lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            eprintln!("[medfex-ipc] línea no JSON del worker ignorada (stdout es solo IPC)");
            continue;
        };
        if value.get("ready").is_some() {
            ready.store(true, Ordering::SeqCst);
            let _ = app.emit(
                "opencode://event",
                json!({ "type": "backend.connected", "receivedAt": 0, "event": null }),
            );
            continue;
        }
        if let Some(event) = value.get("event") {
            let _ = app.emit("opencode://event", event.clone());
            continue;
        }
        if let Some(id) = value.get("id").and_then(|v| v.as_u64()) {
            let sender = pending.lock().ok().and_then(|mut m| m.remove(&id));
            if let Some(tx) = sender {
                let _ = tx.send(Ok(value));
            }
            continue;
        }
        eprintln!("[medfex-ipc] frame del worker sin id/event/ready ignorado");
    }

    alive.store(false, Ordering::SeqCst);
    ready.store(false, Ordering::SeqCst);
    if let Ok(mut guard) = pending.lock() {
        for (_, tx) in guard.drain() {
            let _ = tx.send(Err("backend IPC cerrado (el worker terminó)".to_string()));
        }
    }
    let _ = app.emit(
        "opencode://event",
        json!({ "type": "backend.disconnected", "receivedAt": 0, "event": null }),
    );
}

/// (Re)arranca el worker si no está vivo. Idempotente y serializado.
fn ensure_worker(app: &AppHandle, state: &BackendState) -> Result<(), String> {
    let _guard = state.spawn_lock.lock().map_err(|e| e.to_string())?;
    if state.alive.load(Ordering::SeqCst) {
        if let Ok(stdin) = state.stdin.lock() {
            if stdin.is_some() {
                return Ok(());
            }
        }
    }
    // Limpia restos de un worker anterior antes de lanzar el nuevo.
    if let Ok(mut slot) = state.child.lock() {
        if let Some(mut old) = slot.take() {
            let _ = old.kill();
            let _ = old.wait();
        }
    }
    let mut cmd = build_worker_command(&state.cfg)?;
    let mut child = cmd.spawn().map_err(|e| format!("no se pudo lanzar el worker del backend: {e}"))?;
    let stdin = child.stdin.take().ok_or("el worker no expone stdin")?;
    let stdout = child.stdout.take().ok_or("el worker no expone stdout")?;
    if let Ok(mut slot) = state.child.lock() {
        *slot = Some(child);
    }
    if let Ok(mut slot) = state.stdin.lock() {
        *slot = Some(stdin);
    }
    state.alive.store(true, Ordering::SeqCst);
    std::thread::spawn({
        let app = app.clone();
        let pending = Arc::clone(&state.pending);
        let alive = Arc::clone(&state.alive);
        let ready = Arc::clone(&state.ready);
        move || reader_loop(app, stdout, pending, alive, ready)
    });
    Ok(())
}

#[tauri::command]
async fn api_request(
    app: AppHandle,
    state: State<'_, BackendState>,
    method: String,
    path: String,
    body: Option<Value>,
) -> Result<Value, String> {
    ensure_worker(&app, &state)?;

    let id = state.next_id.fetch_add(1, Ordering::SeqCst);
    let (tx, rx) = mpsc::channel::<Result<Value, String>>();
    state
        .pending
        .lock()
        .map_err(|e| e.to_string())?
        .insert(id, tx);

    let frame = json!({ "id": id, "method": method, "path": path, "body": body });
    let write_result = {
        let mut guard = state.stdin.lock().map_err(|e| e.to_string())?;
        match guard.as_mut() {
            Some(stdin) => writeln!(stdin, "{frame}")
                .and_then(|_| stdin.flush())
                .map_err(|e| format!("no se pudo escribir en el IPC del backend: {e}")),
            None => Err("el IPC del backend está cerrado".to_string()),
        }
    };
    if let Err(e) = write_result {
        if let Ok(mut pending) = state.pending.lock() {
            pending.remove(&id);
        }
        return Err(e);
    }

    // Espera la respuesta demultiplexada por el hilo lector. Sin timeout
    // duro: un prompt del agente puede tardar; si el worker muere, el lector
    // libera el canal con error al ver EOF.
    let frame = tauri::async_runtime::spawn_blocking(move || {
        loop {
            match rx.recv() {
                Ok(result) => return result,
                Err(_) => return Err("backend IPC cerrado (el worker terminó)".to_string()),
            }
        }
    })
    .await
    .map_err(|e| e.to_string())??;

    let status = frame.get("status").and_then(|v| v.as_u64()).unwrap_or(500);
    let payload = frame.get("payload").cloned().unwrap_or(Value::Null);
    if status >= 400 {
        let msg = payload
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| payload.to_string());
        return Err(format!("{msg} (IPC status {status})"));
    }
    Ok(if payload.is_null() { json!({}) } else { payload })
}

#[tauri::command]
fn backend_status(state: State<'_, BackendState>) -> Value {
    json!({
        "running": state.alive.load(Ordering::SeqCst),
        "ready": state.ready.load(Ordering::SeqCst),
        "transport": "ipc",
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![api_request, backend_status])
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            fs::create_dir_all(&data_dir).ok();
            let cfg = resolve_worker(app.handle(), data_dir);
            app.manage(BackendState {
                cfg,
                stdin: Mutex::new(None),
                child: Mutex::new(None),
                spawn_lock: Mutex::new(()),
                pending: Arc::new(Mutex::new(HashMap::new())),
                next_id: AtomicU64::new(1),
                alive: Arc::new(AtomicBool::new(false)),
                ready: Arc::new(AtomicBool::new(false)),
            });
            // Arranque ansioso (best-effort): si falla, api_request reintenta
            // al primer uso y la UI ve running=false en backend_status.
            let state = app.state::<BackendState>();
            if let Err(e) = ensure_worker(app.handle(), &state) {
                eprintln!("[medfex] worker IPC no arrancó al inicio: {e}");
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error al construir la app de Medfex")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                if let Some(state) = app.try_state::<BackendState>() {
                    // 1) Cerrar stdin -> el worker ve EOF y apaga limpio.
                    if let Ok(mut guard) = state.stdin.lock() {
                        *guard = None;
                    }
                    // 2) Esperar un poco; si no sale, matar.
                    if let Ok(mut guard) = state.child.lock() {
                        if let Some(mut child) = guard.take() {
                            let deadline = Instant::now() + Duration::from_secs(3);
                            loop {
                                match child.try_wait() {
                                    Ok(Some(_)) => break,
                                    Ok(None) if Instant::now() < deadline => {
                                        std::thread::sleep(Duration::from_millis(50));
                                    }
                                    _ => {
                                        let _ = child.kill();
                                        let _ = child.wait();
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });
}
