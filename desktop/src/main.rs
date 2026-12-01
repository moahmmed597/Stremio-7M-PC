// Stremio 7M for Windows: the TV app's web UI (desktop/web, from dist/) in a window, video through mpv,
// and the TV service (phone remote, plugin requests, backup) on port 8095 in Rust.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod libmpv;
mod mkv;
mod mpv;
mod service;
mod torrent;

use serde_json::Value;
use tauri::{Manager, WebviewWindow, WindowEvent};

/// The page is laid out for 1920×1080 (like the TV): zoom it to the window's width.
fn fit_zoom(w: &WebviewWindow) {
    if let (Ok(size), Ok(scale)) = (w.inner_size(), w.scale_factor()) {
        let logical_w = size.width as f64 / scale;
        let z = (logical_w / 1920.0).max(0.2);
        let _ = w.set_zoom(z);
    }
}

#[tauri::command]
async fn mpv_command(args: Vec<Value>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || mpv::command(Value::Array(args))).await.map_err(|e| e.to_string())?
}

/// Starts mpv if needed (the page calls this when a player opens).
#[tauri::command]
async fn mpv_observe(names: Vec<String>) -> Result<(), String> {
    let _ = names; // mpv.rs observes a fixed list
    tauri::async_runtime::spawn_blocking(mpv::ensure).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn toggle_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    let on = !window.is_fullscreen().map_err(|e| e.to_string())?;
    window.set_fullscreen(on).map_err(|e| e.to_string())?;
    Ok(on)
}

/// The video file or link the app was opened with (double-click / "Open with"), once.
#[tauri::command]
fn startup_file() -> Option<String> {
    static TAKEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if TAKEN.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return None;
    }
    std::env::args().skip(1).find(|a| !a.starts_with("--"))
}

/// Opens the folder with the user's own mpv settings (mpv.conf, shaders).
/// Is a torrent server on this PC (Stremio's, started by the app)?
#[tauri::command]
fn torrent_server_available() -> bool {
    torrent::available()
}

#[tauri::command]
fn mpv_config_dir() -> String {
    mpv::config_dir().display().to_string()
}

fn main() {
    service::start();
    torrent::start();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![mpv_command, mpv_observe, toggle_fullscreen, mpv_config_dir, startup_file, torrent_server_available])
        .setup(|app| {
            let w = app.get_webview_window("main").expect("main window");
            let hwnd = w.hwnd().map(|h| h.0 as isize).unwrap_or(0);
            mpv::init(app.handle().clone(), hwnd);
            fit_zoom(&w);
            let w2 = w.clone();
            w.on_window_event(move |ev| match ev {
                WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => fit_zoom(&w2),
                WindowEvent::Destroyed => {
                    mpv::quit();
                    torrent::stop();
                }
                _ => {}
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Stremio 7M")
        .run(|_, ev| {
            if let tauri::RunEvent::Exit = ev {
                mpv::quit();
                torrent::stop();
            }
        });
}
