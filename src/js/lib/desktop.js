// Windows app (desktop/): keyboard extras on top of the TV keys (arrows, Enter, Esc/Backspace = Back,
// Page Up/Down = channel keys). F11 = full screen, Space = play/pause, F1-F4 = the colour keys.
import { isDesktop } from './platform.js';
import { openPlayer } from '../views/player.js';
import { needsPicker } from '../views/profiles.js';
import * as router from '../router.js';
import * as store from './store.js';
import * as server from '../api/server.js';

// Plays a file on the PC or a video link (dropped on the window, pasted with Ctrl+V, or the file the
// app was opened with). Nothing is saved to Continue watching or Trakt for these.
export function playUrl(url) {
  const u = String(url || '').trim();
  if (!u) return;
  const name = decodeURIComponent(u.split(/[\\/]/).pop() || u).replace(/\?.*$/, '');
  const id = 'live:pc:' + u;
  openPlayer({ meta: { id: id, type: 'movie', name: name }, video: { id: id, title: name }, stream: { url: u, name: name }, live: true });
}

const MAP = { 32: 179, 112: 403, 113: 404, 114: 405, 115: 406 }; // Space, F1-F4 → TV key codes

function typing(t) {
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

export function install() {
  // For checks from the developer console (any platform): play a link in the player.
  window.__kai7m = { playUrl: playUrl };
  if (!isDesktop()) return;
  document.documentElement.classList.add('desktop');
  const T = window.__TAURI__;
  // Torrent server: the app starts Stremio's own server on this PC (desktop/src/torrent.rs), so
  // nothing to set up. It takes a few seconds to answer, so look again a few times.
  T.core.invoke('torrent_server_available').then((ok) => {
    if (!ok) return;
    const local = 'http://127.0.0.1:11470/';
    if (!store.settings().serverUrl) store.saveSettings({ serverUrl: local });
    [500, 3000, 7000, 15000].forEach((ms) => setTimeout(() => !server.isAvailable() && server.check(), ms));
  }).catch(() => {});
  T.event.listen('tauri://drag-drop', (e) => {
    const p = e && e.payload && e.payload.paths;
    if (p && p.length) playUrl(p[0]);
  });
  document.addEventListener('paste', (e) => {
    if (typing(e.target)) return;
    const text = e.clipboardData && e.clipboardData.getData('text');
    if (/^(https?:\/\/|[a-z]:\\)/i.test(String(text || '').trim())) playUrl(text);
  });
  // The file the app was opened with: played once the profile is picked and a main tab shows.
  T.core.invoke('startup_file').then((f) => {
    if (!f) return;
    let tries = 0;
    const wait = () => {
      const v = router.currentView();
      if (!needsPicker() && v && v.tabId && !document.querySelector('.modal')) return playUrl(f);
      if (++tries < 600) setTimeout(wait, 1000);
    };
    setTimeout(wait, 1500);
  }).catch(() => {});
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.keyCode === 122) {
        // F11
        e.preventDefault();
        e.stopPropagation();
        window.__TAURI__.core.invoke('toggle_fullscreen').catch(() => {});
        return;
      }
      const to = MAP[e.keyCode];
      if (!to || typing(e.target) || e.__kaiMapped) return;
      e.preventDefault();
      e.stopPropagation();
      ['keydown'].forEach((type) => {
        const ev = new KeyboardEvent(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'keyCode', { get: () => to });
        Object.defineProperty(ev, 'which', { get: () => to });
        ev.__kaiMapped = true;
        document.dispatchEvent(ev);
      });
    },
    true
  );
  window.addEventListener(
    'keyup',
    (e) => {
      if (MAP[e.keyCode] && !typing(e.target) && !e.__kaiMapped) {
        e.stopPropagation();
        const ev = new KeyboardEvent('keyup', { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'keyCode', { get: () => MAP[e.keyCode] });
        ev.__kaiMapped = true;
        document.dispatchEvent(ev);
      }
    },
    true
  );
}
