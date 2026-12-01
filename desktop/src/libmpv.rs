// mpv inside the app process (libmpv), like Harbor and Nuvio: no separate mpv.exe, no pipe.
// libmpv-2.dll is loaded at run time (no link step), from next to the app or from Stremio installed
// on this PC. mpv draws into the app window (wid) under the web page, exactly as the old mpv.exe
// did, and this module speaks the same JSON the page already uses: mpv::command() takes the same
// command arrays and returns the same "data", and events reach the page as the same JSON lines
// ({"event":"property-change","id":..,"name":..,"data":..}, "end-file" with "reason"/"file_error"...).
// If no DLL is found, mpv.rs keeps using mpv.exe.
#![allow(non_camel_case_types, dead_code)]
use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use serde_json::{json, Map, Value};

type Handle = *mut c_void;

const FMT_NONE: c_int = 0;
const FMT_STRING: c_int = 1;
const FMT_FLAG: c_int = 3;
const FMT_INT64: c_int = 4;
const FMT_DOUBLE: c_int = 5;
const FMT_NODE: c_int = 6;
const FMT_NODE_ARRAY: c_int = 7;
const FMT_NODE_MAP: c_int = 8;

const EV_NONE: c_int = 0;
const EV_SHUTDOWN: c_int = 1;
const EV_END_FILE: c_int = 7;
const EV_PROPERTY_CHANGE: c_int = 22;

#[repr(C)]
#[derive(Clone, Copy)]
union NodeU {
    string: *mut c_char,
    flag: c_int,
    int64: i64,
    double_: f64,
    list: *mut NodeList,
    ba: *mut c_void,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct Node {
    u: NodeU,
    format: c_int,
}

#[repr(C)]
struct NodeList {
    num: c_int,
    values: *mut Node,
    keys: *mut *mut c_char,
}

#[repr(C)]
struct Event {
    event_id: c_int,
    error: c_int,
    reply_userdata: u64,
    data: *mut c_void,
}

#[repr(C)]
struct EventProperty {
    name: *const c_char,
    format: c_int,
    data: *mut c_void,
}

#[repr(C)]
struct EventEndFile {
    reason: c_int,
    error: c_int,
}

struct Api {
    create: unsafe extern "C" fn() -> Handle,
    set_option_string: unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> c_int,
    initialize: unsafe extern "C" fn(Handle) -> c_int,
    command_node: unsafe extern "C" fn(Handle, *mut Node, *mut Node) -> c_int,
    set_property: unsafe extern "C" fn(Handle, *const c_char, c_int, *mut c_void) -> c_int,
    get_property: unsafe extern "C" fn(Handle, *const c_char, c_int, *mut c_void) -> c_int,
    free_node_contents: unsafe extern "C" fn(*mut Node),
    observe_property: unsafe extern "C" fn(Handle, u64, *const c_char, c_int) -> c_int,
    wait_event: unsafe extern "C" fn(Handle, f64) -> *mut Event,
    event_name: unsafe extern "C" fn(c_int) -> *const c_char,
    error_string: unsafe extern "C" fn(c_int) -> *const c_char,
    terminate_destroy: unsafe extern "C" fn(Handle),
}

static API: OnceLock<Option<Api>> = OnceLock::new();
/// The live mpv handle (as usize so it can sit in a static); 0 = none.
static HANDLE: Mutex<usize> = Mutex::new(0);

/// libmpv-2.dll: next to the app, in its mpv\ folder, then Stremio's (newest first), then Stremio Kai's.
fn candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            out.push(dir.join("libmpv-2.dll"));
            out.push(dir.join("mpv").join("libmpv-2.dll"));
        }
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let p = PathBuf::from(local).join("Programs");
        out.push(p.join("Stremio").join("libmpv-2.dll"));
        out.push(p.join("Stremio Kai").join("libmpv-2.dll"));
    }
    out
}

#[cfg(windows)]
fn load() -> Option<Api> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_WITH_ALTERED_SEARCH_PATH};
    if std::env::var("STREMIO7M_MPV").map(|v| v == "external").unwrap_or(false) {
        return None;
    }
    for path in candidates() {
        if !path.exists() {
            continue;
        }
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        // Altered search path: the DLL's own folder is searched first for what it needs.
        let lib = unsafe { LoadLibraryExW(wide.as_ptr(), std::ptr::null_mut(), LOAD_WITH_ALTERED_SEARCH_PATH) };
        if lib.is_null() {
            continue;
        }
        macro_rules! sym {
            ($name:literal) => {{
                match unsafe { GetProcAddress(lib, concat!($name, "\0").as_ptr()) } {
                    Some(f) => unsafe { std::mem::transmute(f) },
                    None => continue,
                }
            }};
        }
        return Some(Api {
            create: sym!("mpv_create"),
            set_option_string: sym!("mpv_set_option_string"),
            initialize: sym!("mpv_initialize"),
            command_node: sym!("mpv_command_node"),
            set_property: sym!("mpv_set_property"),
            get_property: sym!("mpv_get_property"),
            free_node_contents: sym!("mpv_free_node_contents"),
            observe_property: sym!("mpv_observe_property"),
            wait_event: sym!("mpv_wait_event"),
            event_name: sym!("mpv_event_name"),
            error_string: sym!("mpv_error_string"),
            terminate_destroy: sym!("mpv_terminate_destroy"),
        });
    }
    None
}

#[cfg(not(windows))]
fn load() -> Option<Api> {
    None
}

fn api() -> Option<&'static Api> {
    API.get_or_init(load).as_ref()
}

/// Is libmpv usable on this PC (decides the player once per run)?
pub fn available() -> bool {
    api().is_some()
}

pub fn running() -> bool {
    *HANDLE.lock().unwrap() != 0
}

fn cstr(p: *const c_char) -> String {
    if p.is_null() {
        return String::new();
    }
    unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned()
}

/// Creates mpv with these options and observes the given properties; events go to `emit`.
pub fn start(options: &[(String, String)], observed: &[&str], emit: impl Fn(String) + Send + 'static) -> Result<(), String> {
    let a = api().ok_or("libmpv not found")?;
    let mut g = HANDLE.lock().unwrap();
    if *g != 0 {
        return Ok(());
    }
    let h = unsafe { (a.create)() };
    if h.is_null() {
        return Err("mpv_create failed".into());
    }
    for (k, v) in options {
        let (k, v) = (CString::new(k.as_str()).unwrap_or_default(), CString::new(v.as_str()).unwrap_or_default());
        unsafe { (a.set_option_string)(h, k.as_ptr(), v.as_ptr()) };
    }
    let r = unsafe { (a.initialize)(h) };
    if r < 0 {
        unsafe { (a.terminate_destroy)(h) };
        return Err(format!("mpv_initialize: {}", cstr(unsafe { (a.error_string)(r) })));
    }
    for (i, name) in observed.iter().enumerate() {
        let n = CString::new(*name).unwrap();
        unsafe { (a.observe_property)(h, (i + 1) as u64, n.as_ptr(), FMT_NODE) };
    }
    *g = h as usize;
    let hv = h as usize;
    std::thread::spawn(move || event_loop(hv, emit));
    Ok(())
}

fn event_loop(hv: usize, emit: impl Fn(String)) {
    let Some(a) = api() else { return };
    let h = hv as Handle;
    loop {
        let ev = unsafe { &*(a.wait_event)(h, -1.0) };
        match ev.event_id {
            EV_NONE => continue,
            EV_SHUTDOWN => break,
            EV_PROPERTY_CHANGE => {
                let p = unsafe { &*(ev.data as *const EventProperty) };
                let mut m = Map::new();
                m.insert("event".into(), json!("property-change"));
                m.insert("id".into(), json!(ev.reply_userdata));
                m.insert("name".into(), json!(cstr(p.name)));
                if p.format == FMT_NODE && !p.data.is_null() {
                    m.insert("data".into(), node_to_json(unsafe { &*(p.data as *const Node) }));
                }
                emit(Value::Object(m).to_string());
            }
            EV_END_FILE => {
                let e = unsafe { &*(ev.data as *const EventEndFile) };
                let reason = match e.reason {
                    0 => "eof",
                    2 => "stop",
                    3 => "quit",
                    4 => "error",
                    5 => "redirect",
                    _ => "unknown",
                };
                let mut m = json!({ "event": "end-file", "reason": reason });
                if e.reason == 4 {
                    m["file_error"] = json!(cstr(unsafe { (a.error_string)(e.error) }));
                }
                emit(m.to_string());
            }
            id => emit(json!({ "event": cstr(unsafe { (a.event_name)(id) }) }).to_string()),
        }
    }
    // The core is gone (after "quit"): free it here, on the thread that waited on it.
    {
        let mut g = HANDLE.lock().unwrap();
        if *g == hv {
            *g = 0;
        }
    }
    unsafe { (a.terminate_destroy)(h) };
    emit(json!({ "event": "shutdown" }).to_string());
}

fn node_to_json(n: &Node) -> Value {
    unsafe {
        match n.format {
            FMT_STRING => json!(cstr(n.u.string)),
            FMT_FLAG => json!(n.u.flag != 0),
            FMT_INT64 => json!(n.u.int64),
            FMT_DOUBLE => json!(n.u.double_),
            FMT_NODE_ARRAY => {
                let l = &*n.u.list;
                (0..l.num as usize).map(|i| node_to_json(&*l.values.add(i))).collect::<Vec<_>>().into()
            }
            FMT_NODE_MAP => {
                let l = &*n.u.list;
                let mut m = Map::new();
                for i in 0..l.num as usize {
                    m.insert(cstr(*l.keys.add(i)), node_to_json(&*l.values.add(i)));
                }
                Value::Object(m)
            }
            _ => Value::Null,
        }
    }
}

/// Owns everything a command's argument nodes point to, until mpv has read them.
#[derive(Default)]
struct Builder {
    strings: Vec<CString>,
    lists: Vec<Box<NodeList>>,
    values: Vec<Vec<Node>>,
    keys: Vec<Vec<*mut c_char>>,
}

impl Builder {
    fn node(&mut self, v: &Value) -> Node {
        match v {
            Value::String(s) => {
                let c = CString::new(s.replace('\0', "")).unwrap_or_default();
                let p = c.as_ptr() as *mut c_char;
                self.strings.push(c);
                Node { u: NodeU { string: p }, format: FMT_STRING }
            }
            Value::Bool(b) => Node { u: NodeU { flag: *b as c_int }, format: FMT_FLAG },
            Value::Number(n) => match n.as_i64() {
                Some(i) => Node { u: NodeU { int64: i }, format: FMT_INT64 },
                None => Node { u: NodeU { double_: n.as_f64().unwrap_or(0.0) }, format: FMT_DOUBLE },
            },
            Value::Array(items) => {
                let vals: Vec<Node> = items.iter().map(|x| self.node(x)).collect();
                self.list(vals, None, FMT_NODE_ARRAY)
            }
            Value::Object(map) => {
                let vals: Vec<Node> = map.values().map(|x| self.node(x)).collect();
                let keys: Vec<*mut c_char> = map
                    .keys()
                    .map(|k| {
                        let c = CString::new(k.as_str()).unwrap_or_default();
                        let p = c.as_ptr() as *mut c_char;
                        self.strings.push(c);
                        p
                    })
                    .collect();
                self.list(vals, Some(keys), FMT_NODE_MAP)
            }
            Value::Null => Node { u: NodeU { int64: 0 }, format: FMT_NONE },
        }
    }

    fn list(&mut self, mut vals: Vec<Node>, keys: Option<Vec<*mut c_char>>, format: c_int) -> Node {
        let num = vals.len() as c_int;
        let values = vals.as_mut_ptr();
        self.values.push(vals); // moving the Vec keeps its buffer where it is
        let keys_ptr = match keys {
            Some(mut k) => {
                let p = k.as_mut_ptr();
                self.keys.push(k);
                p
            }
            None => std::ptr::null_mut(),
        };
        let mut l = Box::new(NodeList { num, values, keys: keys_ptr });
        let p: *mut NodeList = &mut *l;
        self.lists.push(l);
        Node { u: NodeU { list: p }, format }
    }
}

/// Runs a command array (same as the JSON IPC "command") and returns its result as JSON.
pub fn command(args: &Value) -> Result<Value, String> {
    let a = api().ok_or("libmpv not found")?;
    let hv = *HANDLE.lock().unwrap();
    if hv == 0 {
        return Err("mpv not running".into());
    }
    let h = hv as Handle;
    let mut b = Builder::default();
    let mut out = Node { u: NodeU { int64: 0 }, format: FMT_NONE };
    // The JSON IPC has a few commands of its own that libmpv does as API calls.
    let verb = args.get(0).and_then(|v| v.as_str()).unwrap_or("");
    let name = CString::new(args.get(1).and_then(|v| v.as_str()).unwrap_or("")).unwrap_or_default();
    let r = match verb {
        "set_property" | "set_property_string" => {
            let mut v = b.node(args.get(2).unwrap_or(&Value::Null));
            let r = unsafe { (a.set_property)(h, name.as_ptr(), FMT_NODE, &mut v as *mut Node as *mut c_void) };
            if r < 0 {
                return Err(cstr(unsafe { (a.error_string)(r) }));
            }
            return Ok(Value::Null);
        }
        "get_property" | "get_property_string" => unsafe { (a.get_property)(h, name.as_ptr(), FMT_NODE, &mut out as *mut Node as *mut c_void) },
        "observe_property" | "observe_property_string" => {
            let id = args.get(1).and_then(|v| v.as_u64()).unwrap_or(0);
            let prop = CString::new(args.get(2).and_then(|v| v.as_str()).unwrap_or("")).unwrap_or_default();
            let r = unsafe { (a.observe_property)(h, id, prop.as_ptr(), FMT_NODE) };
            if r < 0 {
                return Err(cstr(unsafe { (a.error_string)(r) }));
            }
            return Ok(Value::Null);
        }
        _ => {
            let mut input = b.node(args);
            unsafe { (a.command_node)(h, &mut input, &mut out) }
        }
    };
    if r < 0 {
        return Err(cstr(unsafe { (a.error_string)(r) }));
    }
    let v = node_to_json(&out);
    unsafe { (a.free_node_contents)(&mut out) };
    drop(b);
    Ok(v)
}

/// Asks mpv to quit; the event thread then frees it.
pub fn quit() {
    if running() {
        let _ = command(&json!(["quit"]));
    }
}
