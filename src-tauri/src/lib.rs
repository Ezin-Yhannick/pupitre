//! Partie « système » de Pupitre : lecture des fichiers, fenêtre publique
//! sur le second écran, ouverture d'un PDF passé au programme.

use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// PDF reçu au démarrage (« Ouvrir avec », ligne de commande) en attente d'être affiché.
#[derive(Default)]
struct PendingFile(Mutex<Option<String>>);

/// Lit un PDF du disque et le renvoie en binaire à l'interface.
#[tauri::command]
fn read_pdf(path: String) -> Result<tauri::ipc::Response, String> {
    if !path.to_lowercase().ends_with(".pdf") {
        return Err("Ce fichier n'est pas un PDF.".into());
    }
    std::fs::read(&path)
        .map(tauri::ipc::Response::new)
        .map_err(|e| format!("Lecture impossible : {e}"))
}

/// Renvoie (une seule fois) le PDF passé au démarrage, s'il y en a un.
#[tauri::command]
fn take_pending_file(state: State<PendingFile>) -> Option<String> {
    state.0.lock().ok()?.take()
}

/// Ouvre l'écran public. S'il y a un autre moniteur, la fenêtre y est placée
/// en plein écran et son nom est renvoyé ; sinon renvoie une chaîne vide.
#[tauri::command]
async fn open_public(app: AppHandle) -> Result<String, String> {
    if let Some(w) = app.get_webview_window("public") {
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(w
            .current_monitor()
            .ok()
            .flatten()
            .and_then(|m| m.name().cloned())
            .unwrap_or_default());
    }

    let main = app
        .get_webview_window("main")
        .ok_or("Fenêtre principale introuvable")?;
    let current = main.current_monitor().map_err(|e| e.to_string())?;
    let other = main
        .available_monitors()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|m| match &current {
            Some(c) => m.position() != c.position() || m.size() != c.size(),
            None => false,
        });

    let w = WebviewWindowBuilder::new(&app, "public", WebviewUrl::App("public.html".into()))
        .title("Pupitre — écran public")
        .inner_size(1024.0, 600.0)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;

    match other {
        Some(m) => {
            let p = m.position();
            let s = m.size();
            let _ = w.set_position(PhysicalPosition::new(
                p.x + (s.width / 8) as i32,
                p.y + (s.height / 8) as i32,
            ));
            let _ = w.show();
            let _ = w.set_fullscreen(true);
            let _ = main.set_focus();
            Ok(m.name().cloned().unwrap_or_else(|| "écran 2".into()))
        }
        None => {
            let _ = w.show();
            Ok(String::new())
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(PendingFile::default())
        .setup(|app| {
            // Windows / Linux : le PDF arrive en argument (« Ouvrir avec », double-clic).
            if let Some(p) = std::env::args().skip(1).find(|a| a.to_lowercase().ends_with(".pdf")) {
                if let Ok(mut slot) = app.state::<PendingFile>().0.lock() {
                    *slot = Some(p);
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Destroyed = event {
                match window.label() {
                    // Fermer la vue présentateur ferme tout le programme.
                    "main" => window.app_handle().exit(0),
                    "public" => {
                        let _ = window
                            .app_handle()
                            .emit("to-presenter", serde_json::json!({ "t": "bye" }));
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![read_pdf, take_pending_file, open_public])
        .build(tauri::generate_context!())
        .expect("Erreur au démarrage de Pupitre");

    app.run(|_handle, _event| {
        // macOS : le PDF arrive par un événement « Opened ».
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = &_event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    let p = path.to_string_lossy().to_string();
                    if let Ok(mut slot) = _handle.state::<PendingFile>().0.lock() {
                        *slot = Some(p.clone());
                    }
                    let _ = _handle.emit("open-file", p);
                }
            }
        }
    });
}
