// mpv (Windows app, desktop/) behind the same small <video>-like API as avvideo.js (Samsung AVPlay),
// so player.js treats it the same way: isAVPlay, audio/subtitle track lists, onSubtitle, setFit, stats.
//
// mpv runs as its own process inside the app window, under the web page (the page turns transparent
// while it plays: html.av-playing). The Rust side (desktop/src/mpv.rs) passes commands over mpv's JSON
// IPC ('mpv_command') and sends every mpv event and observed property back as the 'mpv' event.
// Times are in seconds, like <video>.
import { h } from './dom.js';
import { log } from './log.js';

const OBSERVED = ['time-pos', 'duration', 'pause', 'paused-for-cache', 'eof-reached', 'idle-active', 'track-list', 'sub-text', 'demuxer-cache-time', 'video-params', 'video-bitrate', 'estimated-vf-fps', 'cache-speed', 'hwdec-current', 'volume', 'mute', 'speed'];

export function available() {
  try {
    return typeof window.Stremio7MDesktop === 'object' && !!(window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.event);
  } catch (e) {
    return false;
  }
}

function invoke(cmd, args) {
  return window.__TAURI__.core.invoke(cmd, args || {});
}

// One command: ['loadfile', url, 'replace'] etc. Errors are logged, never thrown.
export function command(args) {
  return invoke('mpv_command', { args: args }).catch((e) => {
    log.warn('mpv', args[0], e);
    return null;
  });
}

export function setProp(name, value) {
  return command(['set_property', name, value]);
}

// PC-only picture and sound options (the player's ✨ menu, saved in settings):
//  smooth: motion smoothing (mpv frame interpolation to the screen's refresh rate)
//  nightAudio: evens out loud and quiet parts (dialogue up, explosions down)
//  color: 'original' | 'vivid' | 'cinema'
//  quality: 'normal' | 'high' (sharper scaling + debanding; needs a stronger graphics card)
export const ENHANCE_DEFAULTS = { pcSmooth: false, pcNightAudio: false, pcColor: 'original', pcQuality: 'normal' };

export function applyEnhance(s) {
  const o = Object.assign({}, ENHANCE_DEFAULTS, s || {});
  setProp('video-sync', o.pcSmooth ? 'display-resample' : 'audio');
  setProp('interpolation', !!o.pcSmooth);
  if (o.pcSmooth) setProp('tscale', 'oversample');
  setProp('af', o.pcNightAudio ? 'lavfi=[dynaudnorm=f=150:g=15:p=0.9]' : '');
  const col = { original: [0, 0, 0], vivid: [18, 8, 0], cinema: [6, 6, -4] }[o.pcColor] || [0, 0, 0];
  setProp('saturation', col[0]);
  setProp('contrast', col[1]);
  setProp('gamma', col[2]);
  const hq = o.pcQuality === 'high';
  setProp('scale', hq ? 'ewa_lanczossharp' : 'lanczos');
  setProp('cscale', hq ? 'ewa_lanczossharp' : 'lanczos');
  setProp('deband', hq);
}

// Text subtitle codecs: their text goes to the app's own subtitle renderer (the user's style);
// picture subtitles (PGS, VobSub, DVB) are drawn by mpv itself.
function isPictureSub(codec) {
  return /pgs|dvd|vobsub|dvb|xsub/i.test(String(codec || ''));
}

export function create() {
  const node = h('div');
  node.className = 'av-video mpv-video';
  const listeners = {};
  let src = '';
  let loaded = false;
  let wantPlay = false;
  let paused = true;
  let cur = 0;
  let dur = NaN;
  let ended = false;
  let buffering = false;
  let error = null;
  let pendingSeek = null;
  let tracks = [];
  let textOn = false;
  let subCb = null;
  let lastText = '';
  let lastTimeEmit = 0;
  let cacheTime = 0;
  let generation = 0;
  let unlisten = null;
  const st = { width: 0, height: 0, codec: '', fps: 0, bitrate: 0, bandwidth: 0, hwdec: '' };
  let fit = 'original';

  function emit(type) {
    const list = (listeners[type] || []).slice();
    for (let i = 0; i < list.length; i++) {
      try {
        list[i].call(api, { type: type, target: api });
      } catch (e) {
        log.warn('mpv listener', type, e && e.message);
      }
    }
  }

  function onProp(name, v) {
    switch (name) {
      case 'time-pos':
        if (typeof v === 'number' && isFinite(v)) {
          cur = v;
          const now = Date.now();
          if (now - lastTimeEmit >= 240) {
            lastTimeEmit = now;
            emit('timeupdate');
          }
        }
        break;
      case 'duration':
        if (typeof v === 'number' && v > 0) {
          const first = !(dur > 0);
          dur = v;
          if (!first) emit('durationchange');
        }
        break;
      case 'pause':
        if (v === paused) break;
        paused = !!v;
        if (!loaded) break;
        if (paused) emit('pause');
        else {
          emit('play');
          emit('playing');
        }
        break;
      case 'paused-for-cache':
        if (!loaded) break;
        if (v && !buffering) {
          buffering = true;
          emit('waiting');
        } else if (!v && buffering) {
          buffering = false;
          emit('canplay');
          if (!paused) emit('playing');
        }
        break;
      case 'eof-reached':
        if (v === true && loaded && !ended) {
          ended = true;
          paused = true;
          emit('pause');
          emit('ended');
        }
        break;
      case 'track-list':
        tracks = Array.isArray(v) ? v : [];
        break;
      case 'sub-text':
        if (!textOn || !subCb) break;
        {
          const text = String(v || '');
          if (text === lastText) break;
          lastText = text;
          // A line stays until mpv says the next one (or nothing) is due: a long duration, cleared by ''.
          subCb({ text: '', duration: 0 });
          if (text) subCb({ text: text, duration: 60000 });
        }
        break;
      case 'demuxer-cache-time':
        cacheTime = typeof v === 'number' ? v : 0;
        break;
      case 'video-params':
        if (v && typeof v === 'object') {
          st.width = v.w || 0;
          st.height = v.h || 0;
        }
        break;
      case 'video-bitrate':
        st.bitrate = +v || 0;
        break;
      case 'estimated-vf-fps':
        st.fps = +v || 0;
        break;
      case 'cache-speed':
        st.bandwidth = (+v || 0) * 8;
        break;
      case 'hwdec-current':
        st.hwdec = String(v || '');
        break;
      default:
        break;
    }
  }

  function onEvent(m) {
    if (!m || typeof m !== 'object') return;
    if (m.event === 'property-change') return onProp(m.name, m.data);
    const gen = generation;
    if (m.event === 'file-loaded') {
      loaded = true;
      ended = false;
      buffering = false;
      // The player seeks to the resume point inside loadedmetadata (lands in pendingSeek or seeks now).
      emit('loadedmetadata');
      emit('loadeddata');
      emit('canplay');
      if (pendingSeek !== null) {
        const s = pendingSeek;
        pendingSeek = null;
        doSeek(s);
      }
      applyFit();
      if (wantPlay && gen === generation) setProp('pause', false);
    } else if (m.event === 'end-file') {
      if (m.reason === 'error' && src) {
        error = { code: 4, message: 'mpv: ' + (m.file_error || 'error') };
        log.warn('mpv end-file error', m.file_error);
        emit('error');
      }
    } else if (m.event === 'playback-restart') {
      if (seeking) {
        seeking = false;
        emit('seeked');
        emit('timeupdate');
      }
      if (buffering) {
        buffering = false;
        emit('canplay');
      }
      if (!paused) emit('playing');
    } else if (m.event === 'start-file') {
      emit('loadstart');
    }
  }

  let seeking = false;
  function doSeek(sec) {
    seeking = true;
    cur = sec;
    emit('seeking');
    command(['seek', sec, 'absolute+exact']);
  }

  function open(url) {
    generation++;
    src = url;
    loaded = false;
    ended = false;
    error = null;
    cur = 0;
    dur = NaN;
    pendingSeek = null;
    textOn = false;
    lastText = '';
    tracks = [];
    wantPlay = !!api.autoplay;
    if (!url) {
      command(['stop']);
      emit('emptied');
      return;
    }
    buffering = true;
    emit('waiting');
    // Starts paused: the player first seeks to the resume point, then play() unpauses.
    setProp('pause', true).then(() => {
      paused = true;
      return command(['loadfile', url, 'replace']);
    });
  }

  // Picture size: 'original' (letterbox), 'fill' (stretched), 'zoom' (cropped to fill the screen).
  function applyFit() {
    setProp('keepaspect', fit !== 'fill');
    setProp('panscan', fit === 'zoom' ? 1.0 : 0.0);
  }

  function trackList(type) {
    return tracks.filter((tr) => tr.type === type);
  }

  // Listen to mpv for as long as this player lives.
  window.__TAURI__.event
    .listen('mpv', (e) => {
      let m = e && e.payload;
      if (typeof m === 'string') {
        try {
          m = JSON.parse(m);
        } catch (err) {
          return;
        }
      }
      onEvent(m);
    })
    .then((fn) => {
      unlisten = fn;
    });
  invoke('mpv_observe', { names: OBSERVED }).catch((e) => log.warn('mpv observe', e));

  const api = {
    node: node,
    isAVPlay: true,
    isMpv: true,
    mediaId: '',
    preload: 'auto',
    autoplay: false,
    setFit(mode) {
      fit = mode || 'original';
      if (loaded) applyFit();
    },
    stats() {
      return { width: st.width, height: st.height, codec: st.codec || videoCodec(), fps: st.fps, bitrate: st.bitrate, bandwidth: st.bandwidth, hwdec: st.hwdec };
    },
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      const l = listeners[type];
      if (l) listeners[type] = l.filter((x) => x !== fn);
    },
    play() {
      wantPlay = true;
      if (!loaded) return Promise.resolve();
      if (ended) {
        ended = false;
        doSeek(0);
      }
      setProp('pause', false);
      return Promise.resolve();
    },
    pause() {
      wantPlay = false;
      setProp('pause', true);
    },
    load() {},
    removeAttribute(name) {
      if (name === 'src') {
        wantPlay = false;
        generation++;
        src = '';
        loaded = false;
        command(['stop']);
      }
    },
    audioTrackList() {
      return trackList('audio').map((tr) => ({
        language: tr.lang || '',
        label: tr.title || '',
        channels: tr['demux-channel-count'] || 0,
        codec: tr.codec || '',
        enabled: !!tr.selected,
      }));
    },
    selectAudio(position) {
      const tr = trackList('audio')[position];
      if (!tr) return false;
      setProp('aid', tr.id);
      return true;
    },
    textTrackList() {
      return trackList('sub').map((tr) => ({ language: tr.lang || '', label: tr.title || '', codec: tr.codec || '', index: tr.id }));
    },
    selectText(position) {
      const tr = trackList('sub')[position];
      if (!tr) return false;
      textOn = true;
      lastText = '';
      const picture = isPictureSub(tr.codec);
      setProp('sub-visibility', picture);
      setProp('sid', tr.id);
      return true;
    },
    disableText() {
      textOn = false;
      setProp('sid', 'no');
    },
    onSubtitle(fn) {
      subCb = fn;
    },
    // Volume 0-100 (mpv's own; the PC's master volume is untouched).
    setVolume(v) {
      setProp('volume', Math.max(0, Math.min(130, +v || 0)));
    },
    setSpeed(v) {
      setProp('speed', +v || 1);
    },
    destroy() {
      wantPlay = false;
      generation++;
      command(['stop']);
      if (unlisten) unlisten();
      Object.keys(listeners).forEach((k) => delete listeners[k]);
    },
  };

  function videoCodec() {
    const v = trackList('video').filter((x) => x.selected)[0];
    return v ? v.codec || '' : '';
  }

  Object.defineProperty(api, 'src', {
    get: () => src,
    set: (v) => open(String(v || '')),
  });
  Object.defineProperty(api, 'currentSrc', { get: () => src });
  Object.defineProperty(api, 'currentTime', {
    get: () => cur,
    set: (sec) => {
      const s = Math.max(0, Number(sec) || 0);
      ended = false;
      if (!loaded) {
        pendingSeek = s;
        cur = s;
        return;
      }
      doSeek(s);
    },
  });
  Object.defineProperty(api, 'duration', { get: () => (dur > 0 ? dur : NaN) });
  Object.defineProperty(api, 'paused', { get: () => paused || !loaded });
  Object.defineProperty(api, 'ended', { get: () => ended });
  Object.defineProperty(api, 'error', { get: () => error });
  Object.defineProperty(api, 'readyState', { get: () => (loaded ? (buffering ? 2 : 4) : 0) });
  Object.defineProperty(api, 'networkState', { get: () => (src ? 2 : 0) });
  Object.defineProperty(api, 'videoWidth', { get: () => st.width });
  Object.defineProperty(api, 'videoHeight', { get: () => st.height });
  Object.defineProperty(api, 'buffered', {
    get: () => (cacheTime > 0 ? { length: 1, start: () => cur, end: () => cacheTime } : { length: 0, start: () => 0, end: () => 0 }),
  });
  Object.defineProperty(api, 'audioTracks', { get: () => null });
  return api;
}
