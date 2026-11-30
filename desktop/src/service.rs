// The TV service (service/remote-service.js) in Rust, on the same port 8095, for the Windows app.
// The app talks to it exactly like on the TV: plugin and skip-site requests (/api/phttp, /api/pimg,
// /api/fetch, /api/subzip), subtitle timing of MKV files (/api/subtimeline), the backup, and the
// phone remote (key presses, text, key setup, backup from the phone; guarded by a 4-digit PIN).
// Keep the routes in step with remote-service.js (and android/.../LocalService.java).
use std::collections::VecDeque;
use std::io::{Cursor, Read};
use std::net::{IpAddr, UdpSocket};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use base64::Engine;
use serde_json::{json, Value};
use tiny_http::{Header, Method, Request, Response, Server};

use crate::mkv;

pub const SERVICE_VERSION: u32 = 8;
const PORT: u16 = 8095;
const HOLD: Duration = Duration::from_secs(25);
const KEEP: usize = 50;
const BACKUP_MAX: usize = 6 * 1024 * 1024;
pub const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const REMOTE_PAGE: &str = include_str!("../../src/remote/remote.html");
const SETUP_PAGE: &str = include_str!("../../src/remote/setup.html");
const BACKUP_PAGE: &str = include_str!("../../src/remote/backup.html");

struct State {
    events: VecDeque<Value>,
    next_id: u64,
    browse: Option<Value>,
    now_playing: Option<Value>,
    now_playing_at: Option<Instant>,
    backup: Option<String>,
    restore: Option<String>,
}

struct Shared {
    st: Mutex<State>,
    cv: Condvar,
    pin: String,
}

static SHARED: OnceLock<Arc<Shared>> = OnceLock::new();

pub fn agent(redirects: u32, timeout_secs: u64) -> ureq::Agent {
    let tls = native_tls::TlsConnector::new().expect("TLS");
    ureq::AgentBuilder::new()
        .tls_connector(Arc::new(tls))
        .redirects(redirects)
        .timeout(Duration::from_secs(timeout_secs))
        .build()
}

/// A response whatever its status (ureq reports 4xx/5xx as errors).
pub fn call(r: Result<ureq::Response, ureq::Error>) -> Result<ureq::Response, String> {
    match r {
        Ok(res) => Ok(res),
        Err(ureq::Error::Status(_, res)) => Ok(res),
        Err(e) => Err(e.to_string()),
    }
}

pub fn start() {
    let pin = format!("{}", 1000 + rand::random::<u16>() % 9000);
    let shared = Arc::new(Shared {
        st: Mutex::new(State { events: VecDeque::new(), next_id: 1, browse: None, now_playing: None, now_playing_at: None, backup: None, restore: None }),
        cv: Condvar::new(),
        pin,
    });
    let _ = SHARED.set(shared.clone());
    thread::spawn(move || {
        // Busy port (another copy still closing): try again for a minute.
        let mut server = None;
        for _ in 0..12 {
            match Server::http(("0.0.0.0", PORT)) {
                Ok(s) => {
                    server = Some(s);
                    break;
                }
                Err(e) => {
                    eprintln!("service: port {} busy: {}", PORT, e);
                    thread::sleep(Duration::from_secs(5));
                }
            }
        }
        let Some(server) = server else { return };
        for req in server.incoming_requests() {
            let sh = shared.clone();
            thread::spawn(move || handle(&sh, req));
        }
    });
}

fn header(k: &str, v: &str) -> Header {
    Header::from_bytes(k.as_bytes(), v.as_bytes()).unwrap()
}

fn send(req: Request, status: u16, body: impl Into<Vec<u8>>, ctype: &str) {
    let res = Response::from_data(body.into())
        .with_status_code(status)
        .with_header(header("Content-Type", ctype))
        .with_header(header("Access-Control-Allow-Origin", "*"))
        .with_header(header("Access-Control-Allow-Headers", "x-client-id, content-type"))
        .with_header(header("Cache-Control", "no-store"));
    let _ = req.respond(res);
}

fn json_res(req: Request, status: u16, v: &Value) {
    send(req, status, v.to_string(), "application/json; charset=utf-8");
}

fn text_json(req: Request, status: u16, body: String) {
    send(req, status, body, "application/json; charset=utf-8");
}

fn read_body(req: &mut Request, limit: usize) -> Option<String> {
    let mut buf = Vec::new();
    let r = req.as_reader().take(limit as u64 + 1).read_to_end(&mut buf);
    if r.is_err() || buf.len() > limit {
        return None;
    }
    Some(String::from_utf8_lossy(&buf).into_owned())
}

fn push(sh: &Shared, mut ev: Value) {
    let mut st = sh.st.lock().unwrap();
    ev["id"] = json!(st.next_id);
    st.next_id += 1;
    st.events.push_back(ev);
    if st.events.len() > KEEP {
        st.events.pop_front();
    }
    sh.cv.notify_all();
}

fn since(st: &State, id: u64) -> Vec<Value> {
    st.events.iter().filter(|e| e["id"].as_u64().unwrap_or(0) > id).cloned().collect()
}

/// The address phones reach this PC on (the network interface used for the internet).
fn pc_ip() -> String {
    UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| {
            s.connect("8.8.8.8:80")?;
            s.local_addr()
        })
        .map(|a| a.ip().to_string())
        .unwrap_or_default()
}

fn backup_file() -> PathBuf {
    let base = std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    let dir = base.join("Stremio7M");
    let _ = std::fs::create_dir_all(&dir);
    dir.join("stremio7m-backup.json")
}

fn prev_file() -> PathBuf {
    let mut p = backup_file().into_os_string();
    p.push(".prev");
    PathBuf::from(p)
}

fn is_backup(text: &str) -> bool {
    serde_json::from_str::<Value>(text).map(|o| o["app"] == "stremio7m" && o["data"].is_object()).unwrap_or(false)
}

fn backup_at(text: &str) -> u64 {
    serde_json::from_str::<Value>(text).ok().and_then(|o| o["at"].as_u64()).unwrap_or(0)
}

fn query(url: &str) -> (String, std::collections::HashMap<String, String>) {
    let parsed = url::Url::parse(&format!("http://x{}", url)).ok();
    match parsed {
        Some(u) => (u.path().to_string(), u.query_pairs().into_owned().collect()),
        None => (url.to_string(), Default::default()),
    }
}

fn handle(sh: &Shared, mut req: Request) {
    let (path, q) = query(req.url());
    let local = req.remote_addr().map(|a| match a.ip() {
        IpAddr::V4(v) => v.is_loopback(),
        IpAddr::V6(v) => v.is_loopback() || v.to_ipv4_mapped().map(|x| x.is_loopback()).unwrap_or(false),
    }).unwrap_or(false);
    let post = *req.method() == Method::Post;
    let qs = |k: &str| q.get(k).cloned().unwrap_or_default();
    let pin_ok = qs("pin") == sh.pin;

    if *req.method() == Method::Options {
        return send(req, 204, "", "text/plain");
    }

    let local_only = matches!(
        path.as_str(),
        "/api/fetch" | "/api/subtimeline" | "/api/phttp" | "/api/pimg" | "/api/subzip" | "/api/exit" | "/api/info" | "/api/events" | "/api/backup" | "/api/backup-info" | "/api/backup-prev" | "/api/restore-data"
    ) || ((path == "/api/state" || path == "/api/browse") && post);
    if local_only && !local {
        return json_res(req, 403, &json!({ "error": "local only" }));
    }

    match path.as_str() {
        // Skip-times and a few other APIs that refuse the app's own origin: these hosts only.
        "/api/fetch" => {
            let Ok(target) = url::Url::parse(&qs("url")) else { return json_res(req, 400, &json!({ "error": "host not allowed" })) };
            let ok_hosts = ["api.introdb.app", "api.aniskip.com", "arm.haglund.dev", "api.anime-skip.com", "api.tiffara.com", "api.mdblist.com", "api.subdl.com", "api.torbox.app", "api.mangadex.org", "www.animefillerlist.com"];
            let host = target.host_str().unwrap_or("");
            if target.scheme() != "https" || !ok_hosts.contains(&host) {
                return json_res(req, 400, &json!({ "error": "host not allowed" }));
            }
            let post_ok = (host == "api.anime-skip.com" && target.path() == "/graphql") || (host == "api.torbox.app" && target.path() == "/v1/api/user/auth/device/token");
            if post && !post_ok {
                return json_res(req, 400, &json!({ "error": "post not allowed" }));
            }
            let mut client_id = String::new();
            for h in req.headers() {
                if h.field.equiv("x-client-id") {
                    let v = h.value.as_str().trim();
                    if !v.is_empty() && v.len() <= 128 && v.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c)) {
                        client_id = v.to_string();
                    }
                }
            }
            let body = if post { read_body(&mut req, 65536).unwrap_or_default() } else { String::new() };
            let a = agent(5, 8);
            let mut r = if post { a.post(target.as_str()) } else { a.get(target.as_str()) };
            r = r.set("Accept", "application/json").set("User-Agent", "stremio-kai-tizen");
            if !client_id.is_empty() {
                r = r.set("X-Client-ID", &client_id);
            }
            let res = if post { call(r.set("Content-Type", "application/json").send_string(&body)) } else { call(r.call()) };
            match res {
                Ok(res) => {
                    let status = res.status();
                    let text = res.into_string().unwrap_or_default();
                    text_json(req, status, text)
                }
                Err(_) => json_res(req, 502, &json!({ "error": "upstream failed" })),
            }
        }
        "/api/subtimeline" => match mkv::subtitle_timeline(&qs("url")) {
            Ok(v) => json_res(req, 200, &v),
            Err(e) => json_res(req, 200, &json!({ "error": e })),
        },
        "/api/phttp" if post => {
            let Some(raw) = read_body(&mut req, 2 * 1024 * 1024) else { return json_res(req, 400, &json!({ "error": "bad json" })) };
            let Ok(o) = serde_json::from_str::<Value>(if raw.is_empty() { "{}" } else { &raw }) else { return json_res(req, 400, &json!({ "error": "bad json" })) };
            match plugin_fetch(&o) {
                Ok(v) => json_res(req, 200, &v),
                Err(e) => json_res(req, 502, &json!({ "error": e })),
            }
        }
        // Chapter pages and covers that need the plugin's Referer.
        "/api/pimg" => {
            let Ok(u) = url::Url::parse(&qs("u")) else { return json_res(req, 400, &json!({ "error": "bad url" })) };
            if (u.scheme() != "https" && u.scheme() != "http") || u.host_str().is_none() {
                return json_res(req, 400, &json!({ "error": "bad url" }));
            }
            let ua = q.get("ua").cloned().unwrap_or_else(|| BROWSER_UA.to_string());
            let mut r = agent(5, 20).get(u.as_str()).set("User-Agent", &ua).set("Accept", "image/*,*/*;q=0.8");
            if let Some(rf) = q.get("r") {
                r = r.set("Referer", rf);
            }
            match call(r.call()) {
                Ok(res) => {
                    let status = res.status();
                    let ctype = res.header("content-type").unwrap_or("image/jpeg").to_string();
                    let mut buf = Vec::new();
                    let _ = res.into_reader().take(20 * 1024 * 1024).read_to_end(&mut buf);
                    let out = Response::new(
                        status.into(),
                        vec![header("Content-Type", &ctype), header("Access-Control-Allow-Origin", "*"), header("Cache-Control", "max-age=86400")],
                        Cursor::new(buf.clone()),
                        Some(buf.len()),
                        None,
                    );
                    let _ = req.respond(out);
                }
                Err(_) => json_res(req, 502, &json!({ "error": "upstream failed" })),
            }
        }
        // SubDL subtitles come as ZIP files (often Windows-1256 Arabic).
        "/api/subzip" => {
            let Ok(zt) = url::Url::parse(&qs("url")) else { return json_res(req, 400, &json!({ "error": "host not allowed" })) };
            if zt.scheme() != "https" || zt.host_str() != Some("dl.subdl.com") {
                return json_res(req, 400, &json!({ "error": "host not allowed" }));
            }
            let res = call(agent(5, 15).get(zt.as_str()).set("User-Agent", "stremio-7m-tizen").call());
            let buf = match res {
                Ok(r) if r.status() == 200 => {
                    let mut b = Vec::new();
                    let _ = r.into_reader().take(5 * 1024 * 1024).read_to_end(&mut b);
                    b
                }
                _ => return json_res(req, 502, &json!({ "error": "download failed" })),
            };
            match sub_from_zip(&buf, &qs("ep")) {
                Some(text) => send(req, 200, text, "text/plain; charset=utf-8"),
                None => json_res(req, 404, &json!({ "error": "no subtitle in zip" })),
            }
        }
        // Only one copy runs here (inside the app): nothing to restart.
        "/api/exit" => json_res(req, 200, &json!({ "ok": true })),
        "/api/info" => {
            let last = sh.st.lock().unwrap().next_id - 1;
            json_res(req, 200, &json!({ "ip": pc_ip(), "port": PORT, "pin": sh.pin, "last": last, "version": SERVICE_VERSION, "desktop": true }))
        }
        "/api/events" => {
            let mut after: u64 = qs("since").parse().unwrap_or(0);
            let deadline = Instant::now() + HOLD;
            let mut st = sh.st.lock().unwrap();
            if after > st.next_id {
                after = 0; // the service restarted
            }
            loop {
                let ready = since(&st, after);
                let now = Instant::now();
                if !ready.is_empty() || now >= deadline {
                    let last = st.next_id - 1;
                    drop(st);
                    return json_res(req, 200, &json!({ "events": ready, "last": last }));
                }
                st = sh.cv.wait_timeout(st, deadline - now).unwrap().0;
            }
        }
        "/api/state" if post => {
            let body = read_body(&mut req, 4096).unwrap_or_default();
            let mut st = sh.st.lock().unwrap();
            st.now_playing = serde_json::from_str(&body).ok();
            st.now_playing_at = Some(Instant::now());
            drop(st);
            json_res(req, 200, &json!({ "ok": true }))
        }
        "/api/browse" if post => {
            if let Some(body) = read_body(&mut req, 500_000) {
                if let Ok(v) = serde_json::from_str::<Value>(&body) {
                    sh.st.lock().unwrap().browse = Some(v);
                }
            }
            json_res(req, 200, &json!({ "ok": true }))
        }
        "/api/backup" if post => {
            let body = read_body(&mut req, BACKUP_MAX).unwrap_or_default();
            if !is_backup(&body) {
                return json_res(req, 400, &json!({ "ok": false }));
            }
            sh.st.lock().unwrap().backup = Some(body.clone());
            let f = backup_file();
            if let Ok(old) = std::fs::read(&f) {
                let _ = std::fs::write(prev_file(), old);
            }
            let saved = std::fs::write(&f, &body).is_ok();
            json_res(req, 200, &json!({ "ok": true, "onTv": saved }))
        }
        "/api/backup" => {
            let b = sh.st.lock().unwrap().backup.clone().or_else(|| std::fs::read_to_string(backup_file()).ok());
            match b {
                Some(b) => text_json(req, 200, b),
                None => json_res(req, 404, &json!({ "error": "no backup" })),
            }
        }
        "/api/backup-info" => {
            let f = backup_file();
            let cur = std::fs::read_to_string(&f).ok();
            let prev = std::fs::read_to_string(prev_file()).ok();
            let v = match cur {
                Some(c) => json!({ "file": f.to_string_lossy(), "at": backup_at(&c), "prevAt": prev.map(|p| backup_at(&p)).unwrap_or(0) }),
                None => json!({ "file": "", "at": sh.st.lock().unwrap().backup.as_deref().map(backup_at).unwrap_or(0), "prevAt": 0 }),
            };
            json_res(req, 200, &v)
        }
        "/api/backup-prev" => match std::fs::read_to_string(prev_file()) {
            Ok(p) => text_json(req, 200, p),
            Err(_) => json_res(req, 404, &json!({ "error": "none" })),
        },
        "/api/restore-data" => {
            let r = sh.st.lock().unwrap().restore.take();
            match r {
                Some(r) => text_json(req, 200, r),
                None => json_res(req, 404, &json!({ "error": "nothing" })),
            }
        }

        // ---- Phone side ----
        "/backup" | "/backup.html" => send(req, 200, BACKUP_PAGE, "text/html; charset=utf-8"),
        "/api/backup-file" => {
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            let f = sh.st.lock().unwrap().backup.clone().or_else(|| std::fs::read_to_string(backup_file()).ok());
            match f {
                Some(f) => {
                    let res = Response::from_string(f)
                        .with_header(header("Content-Type", "application/json; charset=utf-8"))
                        .with_header(header("Content-Disposition", "attachment; filename=\"stremio7m-backup.json\""))
                        .with_header(header("Cache-Control", "no-store"));
                    let _ = req.respond(res);
                }
                None => json_res(req, 404, &json!({ "ok": false })),
            }
        }
        "/api/restore" if post => {
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            let body = read_body(&mut req, BACKUP_MAX).unwrap_or_default();
            if !is_backup(&body) {
                return json_res(req, 400, &json!({ "ok": false }));
            }
            sh.st.lock().unwrap().restore = Some(body);
            push(sh, json!({ "type": "restore" }));
            json_res(req, 200, &json!({ "ok": true }))
        }
        "/" | "/index.html" => send(req, 200, REMOTE_PAGE, "text/html; charset=utf-8"),
        "/setup" | "/setup.html" => send(req, 200, SETUP_PAGE, "text/html; charset=utf-8"),
        "/api/keys" if post => {
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            let body = read_body(&mut req, 8192).unwrap_or_default();
            let Ok(data) = serde_json::from_str::<Value>(if body.is_empty() { "{}" } else { &body }) else { return json_res(req, 400, &json!({ "ok": false })) };
            let mut keys = serde_json::Map::new();
            let get = |k: &str| data[k].as_str().map(|s| s.trim().to_string()).unwrap_or_default();
            for k in ["traktClientId", "traktClientSecret", "simklClientId", "tmdbKey", "mdblistKey", "rpdbKey", "omdbKey", "comicvineKey", "subdlKey", "animeSkipClientId", "realDebridKey", "torboxKey", "premiumizeKey"] {
                let v = get(k);
                if !v.is_empty() && v.len() <= 200 && v.chars().all(|c| c.is_ascii_alphanumeric() || "_.-:".contains(c)) {
                    keys.insert(k.into(), json!(v));
                }
            }
            for k in ["iptvHost", "mangaRepo"] {
                let v = get(k);
                let low = v.to_ascii_lowercase();
                if !v.is_empty() && v.len() <= 500 && (low.starts_with("http://") || low.starts_with("https://")) && !v.chars().any(|c| c.is_whitespace() || "\"'<>".contains(c)) {
                    keys.insert(k.into(), json!(v));
                }
            }
            for k in ["iptvUser", "iptvPass"] {
                let v = get(k);
                if !v.is_empty() && v.len() <= 200 && !v.chars().any(|c| c.is_whitespace() || "\"'<>".contains(c)) {
                    keys.insert(k.into(), json!(v));
                }
            }
            let n = keys.len();
            if n == 0 {
                return json_res(req, 400, &json!({ "ok": false }));
            }
            push(sh, json!({ "type": "keys", "keys": keys }));
            json_res(req, 200, &json!({ "ok": true, "count": n }))
        }
        "/api/check" => json_res(req, if pin_ok { 200 } else { 401 }, &json!({ "ok": pin_ok })),
        "/api/key" if post => {
            let code: i64 = qs("code").parse().unwrap_or(0);
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            if !(code > 0 && code < 70000) {
                return json_res(req, 400, &json!({ "ok": false }));
            }
            push(sh, json!({ "type": "key", "code": code }));
            json_res(req, 200, &json!({ "ok": true }))
        }
        "/api/search" if post => {
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            let text: String = read_body(&mut req, 4096).unwrap_or_default().chars().take(200).collect();
            push(sh, json!({ "type": "search", "text": text }));
            json_res(req, 200, &json!({ "ok": true }))
        }
        "/api/browse" => {
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            let b = sh.st.lock().unwrap().browse.clone().unwrap_or_else(|| json!({ "continueWatching": [], "newEpisodes": [], "library": [] }));
            json_res(req, 200, &b)
        }
        "/api/open" if post => {
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            let (id, ty) = (qs("id"), qs("type"));
            if id.is_empty() || (ty != "movie" && ty != "series") {
                return json_res(req, 400, &json!({ "ok": false }));
            }
            let video: String = qs("video").chars().take(200).collect();
            push(sh, json!({ "type": "open", "kind": ty, "item": id.chars().take(200).collect::<String>(), "video": video }));
            json_res(req, 200, &json!({ "ok": true }))
        }
        "/api/state" => {
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            let st = sh.st.lock().unwrap();
            let fresh = st.now_playing.is_some() && st.now_playing_at.map(|t| t.elapsed() < Duration::from_secs(45)).unwrap_or(false);
            let at = st.now_playing_at.map(|t| (std::time::SystemTime::now() - t.elapsed()).duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)).unwrap_or(0);
            let v = json!({ "playing": if fresh { st.now_playing.clone().unwrap() } else { Value::Null }, "at": at });
            drop(st);
            json_res(req, 200, &v)
        }
        "/api/seek" if post => {
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            let Ok(to) = qs("to").parse::<i64>() else { return json_res(req, 400, &json!({ "ok": false })) };
            if to < 0 {
                return json_res(req, 400, &json!({ "ok": false }));
            }
            push(sh, json!({ "type": "seek", "to": to }));
            json_res(req, 200, &json!({ "ok": true }))
        }
        // Volume from the phone: the player's own volume (mpv), not the PC's.
        "/api/volume" if post => {
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            let cmd = match qs("dir").as_str() {
                "up" => json!(["add", "volume", 5]),
                "down" => json!(["add", "volume", -5]),
                "mute" => json!(["cycle", "mute"]),
                _ => return json_res(req, 400, &json!({ "ok": false })),
            };
            match crate::mpv::command(cmd) {
                Ok(_) => json_res(req, 200, &json!({ "ok": true })),
                Err(e) => json_res(req, 502, &json!({ "ok": false, "error": e })),
            }
        }
        "/api/text" if post => {
            if !pin_ok {
                return json_res(req, 401, &json!({ "ok": false }));
            }
            let text: String = read_body(&mut req, 4096).unwrap_or_default().chars().take(500).collect();
            push(sh, json!({ "type": "text", "text": text, "submit": qs("submit") == "1" }));
            json_res(req, 200, &json!({ "ok": true }))
        }
        _ => json_res(req, 404, &json!({ "error": "not found" })),
    }
}

// ---- Web requests of plugins (Harbor format), like pluginFetch in remote-service.js ----
fn plugin_fetch(o: &Value) -> Result<Value, String> {
    let mut target = url::Url::parse(o["url"].as_str().unwrap_or("")).map_err(|_| "bad url".to_string())?;
    if (target.scheme() != "https" && target.scheme() != "http") || target.host_str().is_none() {
        return Err("bad url".into());
    }
    let mut method = o["method"].as_str().unwrap_or("GET").to_ascii_uppercase();
    let mut body = o["body"].as_str().map(|s| s.to_string());
    let manual = o["redirect"].as_str() == Some("manual");
    let timeout = o["timeoutMs"].as_u64().unwrap_or(20000).min(40000).max(1000);
    let a = agent(0, (timeout + 999) / 1000);
    let skip = ["host", "content-length", "connection", "accept-encoding", "transfer-encoding"];
    for _hop in 0..7 {
        let mut r = a.request(&method, target.as_str()).set("User-Agent", BROWSER_UA).set("Accept", "*/*");
        if let Some(h) = o["headers"].as_object() {
            for (k, v) in h {
                if skip.contains(&k.to_ascii_lowercase().as_str()) {
                    continue;
                }
                let v = match v {
                    Value::String(s) => s.clone(),
                    other => other.to_string(),
                };
                r = r.set(k, &v);
            }
        }
        let res = call(match &body {
            Some(b) => r.send_string(b),
            None => r.call(),
        })?;
        let status = res.status();
        if (300..400).contains(&status) && !manual {
            if let Some(loc) = res.header("location") {
                target = target.join(loc).map_err(|e| e.to_string())?;
                if status == 303 || ((status == 301 || status == 302) && method == "POST") {
                    method = "GET".into();
                    body = None;
                }
                continue;
            }
        }
        let mut headers = serde_json::Map::new();
        for name in res.headers_names() {
            if let Some(v) = res.header(&name) {
                headers.insert(name.to_ascii_lowercase(), json!(v));
            }
        }
        let final_url = res.get_url().to_string();
        let mut buf = Vec::new();
        res.into_reader().take(15 * 1024 * 1024 + 1).read_to_end(&mut buf).map_err(|e| e.to_string())?;
        if buf.len() > 15 * 1024 * 1024 {
            return Err("too big".into());
        }
        let text = if o["responseType"].as_str() == Some("base64") {
            base64::engine::general_purpose::STANDARD.encode(&buf)
        } else {
            String::from_utf8_lossy(&buf).into_owned()
        };
        return Ok(json!({ "status": status, "ok": (200..300).contains(&status), "headers": headers, "body": text, "url": final_url }));
    }
    Err("too many redirects".into())
}

// ---- Subtitles in a ZIP (SubDL) ----
const CP1256: &str = "€پ‚ƒ„…†‡ˆ‰ٹ‹Œچژڈگ‘’“”•–—ک™ڑ›œ‌‍ں ،¢£¤¥¦§¨©ھ«¬­®¯°±²³´µ¶·¸¹؛»¼½¾؟ہءآأؤإئابةتثجحخدذرزسشصض×طظعغـفقكàلâمنهوçèéêëىيîïًٌٍَôُِ÷ّùْûü‎‏ے";

fn decode_sub(buf: &[u8]) -> String {
    if buf.len() >= 2 && buf[0] == 0xff && buf[1] == 0xfe {
        let u: Vec<u16> = buf[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        return String::from_utf16_lossy(&u);
    }
    if let Ok(s) = std::str::from_utf8(buf) {
        return s.trim_start_matches('\u{feff}').to_string();
    }
    let table: Vec<char> = CP1256.chars().collect();
    buf.iter().map(|&b| if b < 128 { b as char } else { *table.get((b - 128) as usize).unwrap_or(&'?') }).collect()
}

fn u16le(b: &[u8], p: usize) -> usize {
    u16::from_le_bytes([b[p], b[p + 1]]) as usize
}
fn u32le(b: &[u8], p: usize) -> usize {
    u32::from_le_bytes([b[p], b[p + 1], b[p + 2], b[p + 3]]) as usize
}

fn sub_from_zip(buf: &[u8], ep: &str) -> Option<String> {
    if buf.len() < 22 {
        return None;
    }
    let lo = buf.len().saturating_sub(65557);
    let eocd = (lo..=buf.len() - 22).rev().find(|&i| u32le(buf, i) == 0x06054b50)?;
    let count = u16le(buf, eocd + 10);
    let mut pos = u32le(buf, eocd + 16);
    struct F {
        name: String,
        method: usize,
        csize: usize,
        local: usize,
    }
    let mut files = Vec::new();
    for _ in 0..count {
        if pos + 46 > buf.len() || u32le(buf, pos) != 0x02014b50 {
            break;
        }
        let method = u16le(buf, pos + 10);
        let csize = u32le(buf, pos + 20);
        let name_len = u16le(buf, pos + 28);
        let extra_len = u16le(buf, pos + 30);
        let comment_len = u16le(buf, pos + 32);
        let local = u32le(buf, pos + 42);
        let name = String::from_utf8_lossy(buf.get(pos + 46..pos + 46 + name_len)?).into_owned();
        let low = name.to_ascii_lowercase();
        if [".srt", ".vtt", ".ass", ".ssa"].iter().any(|e| low.ends_with(e)) {
            files.push(F { name, method, csize, local });
        }
        pos += 46 + name_len + extra_len + comment_len;
    }
    if files.is_empty() {
        return None;
    }
    let mut pick = 0;
    // S01E02: the file for that episode when the ZIP holds a season.
    let e = ep.to_ascii_lowercase();
    if files.len() > 1 && e.starts_with('s') {
        if let Some((s, ee)) = e[1..].split_once('e') {
            if let (Ok(s), Ok(ee)) = (s.parse::<u32>(), ee.parse::<u32>()) {
                for (i, f) in files.iter().enumerate() {
                    let n = f.name.to_ascii_lowercase();
                    let hit = episode_in(&n, s, ee);
                    if hit {
                        pick = i;
                        break;
                    }
                }
            }
        }
    }
    let f = &files[pick];
    let lh = f.local;
    if lh + 30 > buf.len() || u32le(buf, lh) != 0x04034b50 {
        return None;
    }
    let start = lh + 30 + u16le(buf, lh + 26) + u16le(buf, lh + 28);
    let data = buf.get(start..(start + f.csize).min(buf.len()))?;
    let raw = match f.method {
        0 => data.to_vec(),
        8 => {
            let mut out = Vec::new();
            flate2::read::DeflateDecoder::new(data).read_to_end(&mut out).ok()?;
            out
        }
        _ => return None,
    };
    Some(decode_sub(&raw))
}

// "s01e02", "s1.e2", "1x02" in a file name (and not s01e021).
fn episode_in(name: &str, s: u32, e: u32) -> bool {
    let b = name.as_bytes();
    let num = |p: usize| -> (u32, usize) {
        let mut v = 0u32;
        let mut q = p;
        while q < b.len() && b[q].is_ascii_digit() {
            v = v.saturating_mul(10).saturating_add((b[q] - b'0') as u32);
            q += 1;
        }
        (v, q)
    };
    for i in 0..b.len() {
        if b[i] == b's' {
            let (sv, mut q) = num(i + 1);
            if q == i + 1 || sv != s {
                continue;
            }
            while q < b.len() && " ._-".contains(b[q] as char) {
                q += 1;
            }
            if q < b.len() && b[q] == b'e' {
                let (ev, r) = num(q + 1);
                if r > q + 1 && ev == e {
                    return true;
                }
            }
        } else if b[i].is_ascii_digit() && (i == 0 || !b[i - 1].is_ascii_alphanumeric()) {
            let (sv, q) = num(i);
            if sv == s && q < b.len() && b[q] == b'x' {
                let (ev, r) = num(q + 1);
                if r > q + 1 && ev == e {
                    return true;
                }
            }
        }
    }
    false
}
