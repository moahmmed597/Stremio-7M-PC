// Subtitle timeline of a Matroska (.mkv) file for automatic subtitle sync: the same reading as
// subtitleTimeline() in service/remote-service.js. Only the file's start and its index ("Cues") are
// fetched with HTTP range requests; the Cues hold when every subtitle line starts and how long it stays.
use std::collections::HashMap;
use std::io::Read;
use std::sync::Mutex;

use serde_json::{json, Value};

const EBML: u64 = 0x1A45DFA3;
const SEGMENT: u64 = 0x18538067;
const SEEKHEAD: u64 = 0x114D9B74;
const SEEK: u64 = 0x4DBB;
const SEEKID: u64 = 0x53AB;
const SEEKPOS: u64 = 0x53AC;
const INFO: u64 = 0x1549A966;
const TIMESCALE: u64 = 0x2AD7B1;
const TRACKS: u64 = 0x1654AE6B;
const TRACK: u64 = 0xAE;
const TNUM: u64 = 0xD7;
const TTYPE: u64 = 0x83;
const CODEC: u64 = 0x86;
const LANG: u64 = 0x22B59C;
const LANGBCP: u64 = 0x22B59D;
const TNAME: u64 = 0x536E;
const FORCED: u64 = 0x55AA;
const CUES: u64 = 0x1C53BB6B;
const CUEPOINT: u64 = 0xBB;
const CUETIME: u64 = 0xB3;
const CUEPOS: u64 = 0xB7;
const CUETRACK: u64 = 0xF7;
const CUEDUR: u64 = 0xB2;

static CACHE: Mutex<Vec<(String, Value)>> = Mutex::new(Vec::new());

#[derive(Clone, Copy)]
struct El {
    id: u64,
    start: usize,
    end: usize,
    cut: bool,
}

fn range_get(url: &str, start: u64, end: u64) -> Result<(Vec<u8>, u64), String> {
    let a = crate::service::agent(6, 20);
    let res = crate::service::call(a.get(url).set("User-Agent", crate::service::BROWSER_UA).set("Range", &format!("bytes={}-{}", start, end)).set("Accept", "*/*").call())?;
    let status = res.status();
    if status != 206 && status != 200 {
        return Err(format!("HTTP {}", status));
    }
    let mut total = 0u64;
    if let Some(cr) = res.header("content-range") {
        if let Some(t) = cr.rsplit('/').next() {
            total = t.trim().parse().unwrap_or(0);
        }
    } else if status == 200 {
        total = res.header("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
    }
    let want = end - start + 1;
    let mut r = res.into_reader();
    let mut buf = Vec::new();
    if status == 200 {
        // A server that ignores Range sends the whole file: skip to the part asked for.
        std::io::copy(&mut (&mut r).take(start), &mut std::io::sink()).map_err(|e| e.to_string())?;
    }
    r.take(want).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok((buf, total))
}

fn ebml_id(b: &[u8], p: usize) -> Option<(u64, usize)> {
    let f = *b.get(p)?;
    let len = if f & 0x80 != 0 { 1 } else if f & 0x40 != 0 { 2 } else if f & 0x20 != 0 { 3 } else if f & 0x10 != 0 { 4 } else { 0 };
    if len == 0 || p + len > b.len() {
        return None;
    }
    let mut v = 0u64;
    for i in 0..len {
        v = v * 256 + b[p + i] as u64;
    }
    Some((v, len))
}

// Size: (value, length); value None = unknown size.
fn ebml_size(b: &[u8], p: usize) -> Option<(Option<u64>, usize)> {
    let f = *b.get(p)?;
    let mut len = 1;
    let mut mask: u16 = 0x80;
    while len <= 8 && (f as u16 & mask) == 0 {
        len += 1;
        mask >>= 1;
    }
    if len > 8 || p + len > b.len() {
        return None;
    }
    let mut v = (f as u16 & (mask.wrapping_sub(1))) as u64;
    let mut all = v == (mask as u64).wrapping_sub(1);
    for i in 1..len {
        v = v * 256 + b[p + i] as u64;
        if b[p + i] != 0xff {
            all = false;
        }
    }
    Some((if all { None } else { Some(v) }, len))
}

fn children(b: &[u8], from: usize, to: usize) -> Vec<El> {
    let mut out = Vec::new();
    let mut p = from;
    while p < to {
        let Some((id, il)) = ebml_id(b, p) else { break };
        let Some((sz, sl)) = ebml_size(b, p + il) else { break };
        let ds = p + il + sl;
        let de = match sz {
            Some(s) => ds.saturating_add(s as usize),
            None => to,
        };
        let cut = de > b.len();
        out.push(El { id, start: ds, end: de, cut });
        if cut {
            break;
        }
        p = de;
    }
    out
}

fn uint(b: &[u8], e: &El) -> u64 {
    let mut v = 0u64;
    for i in e.start..e.end.min(b.len()) {
        v = v.wrapping_mul(256) + b[i] as u64;
    }
    v
}

fn string(b: &[u8], e: &El) -> String {
    String::from_utf8_lossy(&b[e.start.min(b.len())..e.end.min(b.len())]).trim_end_matches('\0').to_string()
}

fn first(list: &[El], id: u64) -> Option<El> {
    list.iter().find(|e| e.id == id).copied()
}

struct Track {
    number: u64,
    codec: String,
    lang: String,
    name: String,
    forced: bool,
    cues: Vec<(u64, u64)>,
}

fn parse_tracks(b: &[u8], el: &El) -> Vec<Track> {
    let mut out = Vec::new();
    for te in children(b, el.start, el.end.min(b.len())) {
        if te.id != TRACK {
            continue;
        }
        let k = children(b, te.start, te.end.min(b.len()));
        let g = |id| first(&k, id);
        if g(TTYPE).map(|e| uint(b, &e)).unwrap_or(0) != 17 {
            continue; // subtitles only
        }
        out.push(Track {
            number: g(TNUM).map(|e| uint(b, &e)).unwrap_or(0),
            codec: g(CODEC).map(|e| string(b, &e)).unwrap_or_default(),
            lang: g(LANGBCP).or(g(LANG)).map(|e| string(b, &e)).unwrap_or_else(|| "eng".into()),
            name: g(TNAME).map(|e| string(b, &e)).unwrap_or_default(),
            forced: g(FORCED).map(|e| uint(b, &e) == 1).unwrap_or(false),
            cues: Vec::new(),
        });
    }
    out
}

// One element at an absolute position: its header first, then all of it (at most 12 MB).
fn read_at(url: &str, pos: u64) -> Result<(Vec<u8>, El), String> {
    let (h, _) = range_get(url, pos, pos + 31)?;
    if h.len() < 4 {
        return Err("short".into());
    }
    let (id, il) = ebml_id(&h, 0).ok_or("bad element")?;
    let (sz, sl) = ebml_size(&h, il).ok_or("bad element")?;
    let sz = sz.ok_or("bad element")?;
    if sz > 12_582_912 {
        return Err("bad element".into());
    }
    let hl = (il + sl) as u64;
    let (full, _) = range_get(url, pos, pos + hl + sz - 1)?;
    Ok((full, El { id, start: hl as usize, end: (hl + sz) as usize, cut: false }))
}

pub fn subtitle_timeline(url: &str) -> Result<Value, String> {
    if let Some((_, v)) = CACHE.lock().unwrap().iter().find(|(u, _)| u == url) {
        return Ok(v.clone());
    }
    let low = url.to_ascii_lowercase();
    if !low.starts_with("http://") && !low.starts_with("https://") {
        return Err("bad url".into());
    }
    let (b, _total) = range_get(url, 0, 262143)?;
    let top = children(&b, 0, b.len());
    if top.first().map(|e| e.id) != Some(EBML) {
        return Err("not a Matroska file".into());
    }
    let seg = first(&top, SEGMENT).ok_or("no segment")?;
    let seg_start = seg.start as u64;
    let kids = children(&b, seg.start, b.len());
    let mut scale = 1_000_000u64;
    if let Some(info) = first(&kids, INFO) {
        if !info.cut {
            if let Some(ts) = first(&children(&b, info.start, info.end), TIMESCALE) {
                let v = uint(&b, &ts);
                if v > 0 {
                    scale = v;
                }
            }
        }
    }
    let mut seeks: HashMap<u64, u64> = HashMap::new();
    if let Some(sh) = first(&kids, SEEKHEAD) {
        for s in children(&b, sh.start, sh.end.min(b.len())) {
            if s.id != SEEK {
                continue;
            }
            let k = children(&b, s.start, s.end);
            if let (Some(i), Some(p)) = (first(&k, SEEKID), first(&k, SEEKPOS)) {
                seeks.insert(uint(&b, &i), seg_start + uint(&b, &p));
            }
        }
    }
    let mut tracks = match first(&kids, TRACKS) {
        Some(tr) if !tr.cut => parse_tracks(&b, &tr),
        _ => match seeks.get(&TRACKS) {
            Some(&pos) => read_at(url, pos).map(|(buf, el)| parse_tracks(&buf, &el)).unwrap_or_default(),
            None => Vec::new(),
        },
    };
    tracks.retain(|t| !t.codec.to_ascii_uppercase().contains("PGS") && !t.codec.to_ascii_uppercase().contains("VOBSUB") && !t.codec.to_ascii_uppercase().contains("DVB"));
    if tracks.is_empty() {
        return Err("no text subtitles in the file".into());
    }
    let cues_pos = *seeks.get(&CUES).ok_or("no index")?;
    let (buf, el) = read_at(url, cues_pos)?;
    if el.id != CUES {
        return Err("index not found".into());
    }
    let ms = scale as f64 / 1_000_000.0;
    for cp in children(&buf, el.start, el.end) {
        if cp.id != CUEPOINT {
            continue;
        }
        let k = children(&buf, cp.start, cp.end);
        let Some(time_el) = first(&k, CUETIME) else { continue };
        let tm = uint(&buf, &time_el) as f64 * ms;
        for p in k.iter().filter(|p| p.id == CUEPOS) {
            let pk = children(&buf, p.start, p.end);
            let Some(tr_el) = first(&pk, CUETRACK) else { continue };
            let num = uint(&buf, &tr_el);
            if let Some(t) = tracks.iter_mut().find(|t| t.number == num) {
                let d = first(&pk, CUEDUR).map(|d| (uint(&buf, &d) as f64 * ms).round() as u64).unwrap_or(0);
                t.cues.push((tm.round() as u64, d));
            }
        }
    }
    let mut list = Vec::new();
    for mut t in tracks.into_iter().filter(|t| t.cues.len() >= 20) {
        t.cues.sort();
        list.push(json!({ "number": t.number, "codec": t.codec, "lang": t.lang, "name": t.name, "forced": t.forced, "cues": t.cues.iter().map(|c| json!([c.0, c.1])).collect::<Vec<_>>() }));
    }
    if list.is_empty() {
        return Err("the index has no subtitle lines".into());
    }
    let out = json!({ "tracks": list });
    let mut c = CACHE.lock().unwrap();
    c.push((url.to_string(), out.clone()));
    if c.len() > 4 {
        c.remove(0);
    }
    Ok(out)
}
