// The torrent server for the Windows app: Stremio's own streaming server (server.js) on
// 127.0.0.1:11470, started hidden when the app opens and stopped when it closes, so torrents play
// with nothing to set up (on the TV this needs stremio-service on a PC of the network).
//
// Where it comes from, first found wins:
//   1. a server\ folder next to the app (stremio-runtime.exe or node.exe + server.js),
//   2. Stremio installed on this PC (%LOCALAPPDATA%\Programs\Stremio, or the older LNV\Stremio-4).
// If a server already answers on 11470 (Stremio is open), it is used and left alone.
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

static CHILD: Mutex<Option<Child>> = Mutex::new(None);

pub fn running() -> bool {
    let addr: SocketAddr = "127.0.0.1:11470".parse().unwrap();
    TcpStream::connect_timeout(&addr, Duration::from_millis(400)).is_ok()
}

fn candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            out.push(dir.join("server"));
        }
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let p = PathBuf::from(local).join("Programs");
        out.push(p.join("Stremio"));
        out.push(p.join("LNV").join("Stremio-4"));
    }
    out
}

/// (runtime, folder holding server.js)
fn find() -> Option<(PathBuf, PathBuf)> {
    for dir in candidates() {
        if !dir.join("server.js").exists() {
            continue;
        }
        for name in ["stremio-runtime.exe", "node.exe"] {
            let rt = dir.join(name);
            if rt.exists() {
                return Some((rt, dir));
            }
        }
    }
    None
}

pub fn start() {
    thread::spawn(|| {
        if running() {
            return;
        }
        let Some((runtime, dir)) = find() else { return };
        let mut cmd = Command::new(runtime);
        cmd.arg("server.js").current_dir(&dir).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        if let Ok(child) = cmd.spawn() {
            if let Ok(mut slot) = CHILD.lock() {
                *slot = Some(child);
            }
        }
    });
}

/// Stops the server only if this app started it.
pub fn stop() {
    if let Ok(mut slot) = CHILD.lock() {
        if let Some(mut child) = slot.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// For the page: is a torrent server available on this PC (or will one start)?
pub fn available() -> bool {
    running() || find().is_some()
}
