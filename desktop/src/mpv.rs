// mpv inside the app window. With libmpv-2.dll on the PC (libmpv.rs) mpv runs inside the app process
// (like Harbor and Nuvio); otherwise, as before: mpv runs as its own process, drawing into the app window (--wid) under
// the web page, which turns transparent while a video plays. Commands go over mpv's JSON IPC (a
// named pipe); a second connection observes properties and forwards every event to the page as the
// Tauri event "mpv" (src/js/lib/mpvvideo.js listens to it).
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

const OBSERVED: &[&str] = &[
    "time-pos", "duration", "pause", "paused-for-cache", "eof-reached", "idle-active", "track-list", "sub-text",
    "demuxer-cache-time", "video-params", "video-bitrate", "estimated-vf-fps", "cache-speed", "hwdec-current",
    "volume", "mute", "speed",
];

struct Mpv {
    app: AppHandle,
    wid: isize,
    pipe: String,
    child: Mutex<Option<Child>>,
}

static MPV: OnceLock<Mpv> = OnceLock::new();
static NEXT_ID: AtomicU64 = AtomicU64::new(1);
static STARTING: Mutex<()> = Mutex::new(());

pub fn init(app: AppHandle, wid: isize) {
    let pipe = format!(r"\\.\pipe\stremio7m-mpv-{}", std::process::id());
    let _ = MPV.set(Mpv { app, wid, pipe, child: Mutex::new(None) });
}

/// Folder for the user's own mpv settings: mpv.conf, input.conf, shaders/, scripts/.
pub fn config_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    let dir = base.join("Stremio7M").join("mpv");
    let _ = std::fs::create_dir_all(dir.join("shaders"));
    dir
}

/// mpv.exe: next to the app (the installer puts it in mpv\), else the one installed on the PC.
fn find_mpv() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for c in [dir.join("mpv").join("mpv.exe"), dir.join("mpv.exe")] {
                if c.exists() {
                    return c;
                }
            }
        }
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let pkgs = PathBuf::from(local).join("Microsoft").join("WinGet").join("Packages");
        if let Ok(rd) = std::fs::read_dir(&pkgs) {
            for e in rd.flatten() {
                if e.file_name().to_string_lossy().starts_with("mpv-player.mpv") {
                    let c = e.path().join("mpv.exe");
                    if c.exists() {
                        return c;
                    }
                }
            }
        }
    }
    PathBuf::from("mpv.exe")
}

fn running(m: &Mpv) -> bool {
    let mut g = m.child.lock().unwrap();
    match g.as_mut() {
        Some(c) => matches!(c.try_wait(), Ok(None)),
        None => false,
    }
}

/// Starts mpv (once; again if it closed) and waits for its IPC pipe.
pub fn ensure() -> Result<(), String> {
    let m = MPV.get().ok_or("mpv not ready")?;
    let _one = STARTING.lock().unwrap(); // one mpv, even when several commands arrive at once
    if crate::libmpv::available() {
        if crate::libmpv::running() {
            return Ok(());
        }
        let opts: Vec<(String, String)> = options(m)
            .into_iter()
            .filter_map(|a| {
                let a = a.trim_start_matches("--").to_string();
                let (k, v) = a.split_once('=')?;
                Some((k.to_string(), v.to_string()))
            })
            .collect();
        let app = m.app.clone();
        return crate::libmpv::start(&opts, OBSERVED, move |line| {
            if line.contains("\"video-reconfig\"") || line.contains("\"file-loaded\"") {
                keep_under_page();
            }
            let _ = app.emit("mpv", line);
        });
    }
    if running(m) {
        return Ok(());
    }
    let mut cmd = Command::new(find_mpv());
    cmd.arg(format!("--input-ipc-server={}", m.pipe));
    cmd.args(options(m));
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let child = cmd.spawn().map_err(|e| format!("mpv did not start: {}", e))?;
    *m.child.lock().unwrap() = Some(child);
    let t0 = Instant::now();
    loop {
        if let Ok(f) = open_pipe() {
            drop(f);
            break;
        }
        if t0.elapsed() > Duration::from_secs(8) {
            return Err("mpv IPC did not open".into());
        }
        thread::sleep(Duration::from_millis(50));
    }
    let app = m.app.clone();
    thread::spawn(move || event_loop(app));
    Ok(())
}

/// mpv's settings, the same for libmpv and for mpv.exe.
fn options(m: &Mpv) -> Vec<String> {
    let conf = config_dir();
    vec![
        format!("--wid={}", m.wid),
        format!("--config-dir={}", conf.display()),
        "--config=yes".into(),
        "--idle=yes".into(),
        "--force-window=no".into(),
        "--keep-open=yes".into(),
        "--osc=no".into(),
        "--osd-level=0".into(),
        "--input-default-bindings=no".into(),
        "--input-vo-keyboard=no".into(),
        "--input-cursor=no".into(),
        "--cursor-autohide=no".into(),
        "--hwdec=auto-safe".into(),
        "--sub-visibility=no".into(),
        "--sub-auto=no".into(),
        "--cache=yes".into(),
        "--demuxer-max-bytes=400MiB".into(),
        "--demuxer-max-back-bytes=100MiB".into(),
        format!("--user-agent={}", crate::service::BROWSER_UA),
        "--terminal=no".into(),
        format!("--log-file={}", conf.parent().unwrap_or(&conf).join("mpv.log").display()),
        "--msg-level=all=info".into(),
    ]
}

fn open_pipe() -> std::io::Result<File> {
    let m = MPV.get().ok_or_else(|| std::io::Error::other("no mpv"))?;
    let mut last = None;
    for _ in 0..40 {
        match OpenOptions::new().read(true).write(true).open(&m.pipe) {
            Ok(f) => return Ok(f),
            Err(e) => {
                last = Some(e);
                thread::sleep(Duration::from_millis(25));
            }
        }
    }
    Err(last.unwrap())
}

fn event_loop(app: AppHandle) {
    let Ok(mut pipe) = open_pipe() else { return };
    for (i, name) in OBSERVED.iter().enumerate() {
        let line = json!({ "command": ["observe_property", i + 1, name] }).to_string() + "\n";
        if pipe.write_all(line.as_bytes()).is_err() {
            return;
        }
    }
    let Ok(read) = pipe.try_clone() else { return };
    let reader = BufReader::new(read);
    for line in reader.lines() {
        let Ok(line) = line else { break };
        if !line.contains("\"event\"") {
            continue; // replies to the observe commands
        }
        if line.contains("\"video-reconfig\"") || line.contains("\"file-loaded\"") {
            keep_under_page();
        }
        let _ = app.emit("mpv", line);
    }
    let _ = app.emit("mpv", json!({ "event": "shutdown" }).to_string());
}

/// One command over a fresh connection; returns mpv's "data".
pub fn command(args: Value) -> Result<Value, String> {
    ensure()?;
    if crate::libmpv::available() {
        return crate::libmpv::command(&args);
    }
    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
    let mut pipe = open_pipe().map_err(|e| e.to_string())?;
    let line = json!({ "command": args, "request_id": id }).to_string() + "\n";
    pipe.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
    let reader = BufReader::new(pipe);
    for l in reader.lines() {
        let l = l.map_err(|e| e.to_string())?;
        let Ok(v) = serde_json::from_str::<Value>(&l) else { continue };
        if v["request_id"].as_u64() == Some(id) {
            return if v["error"] == "success" { Ok(v["data"].clone()) } else { Err(v["error"].as_str().unwrap_or("error").to_string()) };
        }
    }
    Err("mpv closed".into())
}

pub fn quit() {
    crate::libmpv::quit();
    if let Some(m) = MPV.get() {
        if let Some(mut c) = m.child.lock().unwrap().take() {
            let _ = c.kill();
        }
    }
}

/// mpv's video window must stay under the page (the controls and subtitles are drawn by the page).
#[cfg(windows)]
fn keep_under_page() {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumChildWindows, GetClassNameW, SetWindowPos, HWND_BOTTOM, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE};
    unsafe extern "system" fn each(h: HWND, _: LPARAM) -> BOOL {
        let mut buf = [0u16; 64];
        let n = GetClassNameW(h, buf.as_mut_ptr(), 64);
        let name = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
        if name.eq_ignore_ascii_case("mpv") {
            SetWindowPos(h, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
        1
    }
    if let Some(m) = MPV.get() {
        unsafe {
            EnumChildWindows(m.wid as HWND, Some(each), 0);
        }
    }
}

#[cfg(not(windows))]
fn keep_under_page() {}
