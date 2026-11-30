// Player: <video> nativo da TV (decodificação por hardware), legendas próprias, faixas via Luna.
import { h, clear, loadVisibleImages } from '../lib/dom.js';
import * as nav from '../lib/nav.js';
import { KEY } from '../lib/nav.js';
import { luna, hasLuna, closeHeavyBackgroundApps } from '../lib/luna.js';
import * as subs from '../lib/subs.js';
import * as substyle from '../lib/substyle.js';
import * as store from '../lib/store.js';
import { log } from '../lib/log.js';
import { getText, getJSON } from '../lib/http.js';
import * as server from '../api/server.js';
import * as addons from '../api/addons.js';
import * as stremio from '../api/stremio.js';
import * as skip from '../api/skip.js';
import { menu as uiMenu, toast, fmtTime, timeHM, card } from '../ui.js';
import * as extras from '../api/extras.js';
import * as parental from '../api/parental.js';
import * as router from '../router.js';
import { sortedVideos, openDetails } from './details.js';
import * as filler from '../api/filler.js';
import { t, epLabel } from '../lib/i18n.js';
import * as watched from '../lib/watched.js';
import * as phone from '../lib/phone.js';
import * as avvideo from '../lib/avvideo.js';
import * as mpvvideo from '../lib/mpvvideo.js';
import * as tracker from '../api/tracker.js';
import * as chapters from '../lib/chapters.js';
import * as subdl from '../api/subdl.js';
import { align, rescale } from '../lib/subAlign.js';
import * as watchtime from '../lib/watchtime.js';
import { pinDialog } from './profiles.js';
import { askRating } from './rating.js';

const HIDE_MS = 5000;
const SAVE_MS = 15000;
const LANG_NAMES = {
  por: 'Português', pob: 'Português (BR)', pt: 'Português', 'pt-br': 'Português (BR)', eng: 'Inglês', en: 'Inglês',
  spa: 'Espanhol', es: 'Espanhol', jpn: 'Japonês', ja: 'Japonês', fre: 'Francês', fra: 'Francês', fr: 'Francês',
  ger: 'Alemão', deu: 'Alemão', de: 'Alemão', ita: 'Italiano', it: 'Italiano', kor: 'Coreano', ko: 'Coreano',
  chi: 'Chinês', zho: 'Chinês', rus: 'Russo', ru: 'Russo', ara: 'Árabe', ar: 'Árabe', arabic: 'Árabe', hin: 'Hindi', und: 'Indefinido',
};

// Any language label ("en", "eng", "English", "en-US") → a 2-letter code, so preferences match
// whatever the TV or the add-on reports.
const LANG2 = {
  eng: 'en', english: 'en', ara: 'ar', arabic: 'ar', ar: 'ar', rus: 'ru', russian: 'ru', jpn: 'ja', japanese: 'ja', spa: 'es', spanish: 'es',
  fre: 'fr', fra: 'fr', french: 'fr', ger: 'de', deu: 'de', german: 'de', ita: 'it', italian: 'it', por: 'pt', pob: 'pt', portuguese: 'pt',
  tur: 'tr', turkish: 'tr', hin: 'hi', hindi: 'hi', kor: 'ko', korean: 'ko', chi: 'zh', zho: 'zh', chinese: 'zh', per: 'fa', fas: 'fa', persian: 'fa',
  urd: 'ur', urdu: 'ur', heb: 'he', hebrew: 'he', ind: 'id', indonesian: 'id', may: 'ms', msa: 'ms', malay: 'ms', tha: 'th', thai: 'th',
  ukr: 'uk', ukrainian: 'uk', pol: 'pl', polish: 'pl', dut: 'nl', nld: 'nl', dutch: 'nl', gre: 'el', ell: 'el', greek: 'el', swe: 'sv', swedish: 'sv',
};
export function lang2(x) {
  const v = String(x || '').toLowerCase().trim().split(/[-_ (]/)[0];
  return LANG2[v] || v;
}

function detectLang(code, label) {
  const c = String(code || '').toLowerCase().trim();
  const l = String(label || '').toLowerCase().trim();
  if (c && c !== 'und' && c !== 'undefined' && c !== 'null' && c !== 'unknown') {
    return c;
  }
  if (/arabic|عربي|العربية|\bara\b|\bar\b/i.test(l) || /arabic|عربي|العربية|\bara\b|\bar\b/i.test(c)) return 'ara';
  if (/english|ingl[eê]s|\beng\b|\ben\b/i.test(l) || /english|ingl[eê]s|\beng\b|\ben\b/i.test(c)) return 'eng';
  if (/japanese|japon[eê]s|ياباني|\bjpn\b|\bja\b/i.test(l) || /japanese|japon[eê]s|ياباني|\bjpn\b|\bja\b/i.test(c)) return 'jpn';
  if (/french|franc[eê]s|français|\bfra\b|\bfre\b|\bfr\b/i.test(l) || /french|franc[eê]s|français|\bfra\b|\bfre\b|\bfr\b/i.test(c)) return 'fre';
  if (/spanish|espanhol|español|\bspa\b|\bes\b/i.test(l) || /spanish|espanhol|español|\bspa\b|\bes\b/i.test(c)) return 'spa';
  if (/portuguese|portugu[eê]s|\bpor\b|\bpob\b|\bpt\b/i.test(l) || /portuguese|portugu[eê]s|\bpor\b|\bpob\b|\bpt\b/i.test(c)) return 'por';
  if (/german|alem[aã]o|deutsch|\bger\b|\bdeu\b|\bde\b/i.test(l) || /german|alem[aã]o|deutsch|\bger\b|\bdeu\b|\bde\b/i.test(c)) return 'ger';
  if (/italian|italiano|\bita\b|\bit\b/i.test(l) || /italian|italiano|\bita\b|\bit\b/i.test(c)) return 'ita';
  if (/russian|russo|русский|\brus\b|\bru\b/i.test(l) || /russian|russo|русский|\brus\b|\bru\b/i.test(c)) return 'rus';
  return c || 'und';
}

// Name of a track whose language the TV does not report: "Track 2", or the language read from its title.
function trackName(code, label, i) {
  const guess = detectLang(code, label);
  if (guess && guess !== 'und') return langName(guess);
  return t('Faixa {n}', { n: i + 1 });
}

function langName(code) {
  if (!code || code === 'und') return t('Desconhecido');
  const name = LANG_NAMES[String(code).toLowerCase()];
  return name ? t(name) : code;
}

export function openPlayer(opts) {
  router.push(PlayerView(opts));
}

function PlayerView(opts) {
  const meta = opts.meta;
  let video = opts.video;
  let stream = opts.stream;
  const settings = store.settings();
  // Live TV: nothing is saved (no progress, no history, no Continue watching, no Trakt).
  const isLive = !!opts.live || /^live:/.test(String((meta && meta.id) || ''));

  // Samsung: AVPlay (switches audio tracks); elsewhere or if turned off: the page's <video>.
  // Windows app: mpv (every codec, audio and subtitle tracks), the same way as AVPlay.
  const useMpv = mpvvideo.available();
  const useAV = useMpv || (settings.playerEngine !== 'html5' && avvideo.available());
  const videoEl = useMpv ? mpvvideo.create() : useAV ? avvideo.create() : h('video', { preload: 'auto' });
  const videoNode = useAV ? videoEl.node : videoEl;
  if (useAV) document.documentElement.classList.add('av-playing');
  const subsEl = h('div.subs');
  const titleEl = h('div.p-title');
  const clockEl = h('div.p-clock.p-clock-fixed'); // top right; the Time button picks always / with the controls / off
  const posEl = h('div.pos');
  const bufEl = h('div.buf');
  const knobEl = h('div.knob');
  const seekLabel = h('div.seek-label');
  const bar = h('div.p-bar', { focusable: true, onSelect: () => togglePlay() }, [bufEl, posEl, knobEl, seekLabel]);
  const curTimeEl = h('span');
  const durEl = h('span');
  const playBtn = h('div.btn', { focusable: true, onSelect: () => togglePlay() });
  const audioBtn = h('div.btn', { focusable: true, html: '<span class="ico">♫</span>' + t('Áudio'), onSelect: () => audioMenu() });
  const subsBtn = h('div.btn', { focusable: true, html: '<span class="ico">≡</span>' + t('Legendas'), onSelect: () => subsMenu() });
  const srcBtn = h('div.btn', { focusable: true, html: '<span class="ico">⇄</span>' + t('Fontes'), onSelect: () => sourcesMenu() });
  const nextBtn = h('div.btn', { focusable: true, html: '<span class="ico">⏭</span>' + t('Próximo'), onSelect: () => playNext() });
  const chapBtn = h('div.btn', { focusable: true, html: '<span class="ico">☰</span>' + t('Capítulos'), onSelect: () => chaptersMenu() });
  const sleepBtn = h('div.btn', { focusable: true, html: '<span class="ico">☾</span>' + t('Dormir'), onSelect: () => sleepMenu() });
  const clockBtn = h('div.btn', { focusable: true, html: '<span class="ico">◷</span>' + t('Hora'), onSelect: () => clockMenu() });
  const statsBtn = h('div.btn', { focusable: true, html: '<span class="ico">ℹ</span>' + t('Info'), onSelect: () => toggleStats() });
  const fitBtn = h('div.btn', { focusable: true, html: '<span class="ico">⛶</span>' + t('Tela'), onSelect: () => fitMenu() });
  // Windows app only: picture and sound options that need mpv (motion smoothing, night audio...).
  const enhanceBtn = h('div.btn', { focusable: true, html: '<span class="ico">✨</span>' + t('Melhorar'), onSelect: () => enhanceMenu() });
  const buttons = h('div.p-buttons', { 'data-group': '' }, [playBtn, audioBtn, subsBtn, srcBtn, chapBtn, fitBtn].concat(useMpv ? [enhanceBtn] : [], [sleepBtn, clockBtn, statsBtn, nextBtn]));
  const spinner = h('div.p-center', null, h('div.spinner'));
  const msgEl = h('div.p-msg');
  const skipFill = h('i');
  const skipBtn = h('div.btn', { focusable: true, onSelect: () => doSkip() });
  const skipBox = h('div.p-skip', null, [skipBtn, h('div.bar', null, skipFill)]);
  const overlay = h('div.p-overlay', null, [
    h('div.p-top', null, [titleEl]),
    h('div.p-bottom', null, [bar, h('div.p-times', null, [curTimeEl, h('div.spacer'), durEl]), buttons]),
  ]);
  // "Up next": a countdown card near the end of an episode.
  const upNextTitle = h('div.un-title');
  const upNextCount = h('div.un-count');
  const upNextPlay = h('div.btn.primary', { focusable: true, onSelect: () => upNextGo() }, [h('span.ico', { text: '▶' }), t('Assistir agora')]);
  const upNextCancel = h('div.btn', { focusable: true, onSelect: () => upNextStop(true) }, t('Cancelar'));
  const upNextLabel = h('div.un-label', { text: t('A seguir') });
  const upNextBox = h('div.p-upnext', null, [
    upNextLabel,
    upNextTitle,
    upNextCount,
    h('div.un-buttons', { 'data-group': '' }, [upNextPlay, upNextCancel]),
  ]);
  // After a film (or the last episode): "More like this", like Nuvio's post-play screen.
  const postTrack = h('div.row-track', { 'data-scroll-x': '', 'data-group': '' });
  const postClose = h('div.btn', { focusable: true, onSelect: () => router.pop() }, t('Fechar'));
  const postBox = h('div.p-postplay', null, [h('div.un-label', { text: t('Mais como este') }), postTrack, h('div.un-buttons', { 'data-group': '' }, [postClose])]);
  // Age notice as a film starts (like Netflix): the rating and, with the parental guide on, why.
  const ageEl = h('div.p-age');
  // Night filter (Settings → Player): a dim or warm layer over the picture, off by default.
  const nightEl = h('div.p-night');
  (function () {
    const nf = settings.nightFilter || 'off';
    if (nf === 'off') return (nightEl.style.display = 'none');
    const a = (+settings.nightStrength || 30) / 100;
    nightEl.style.backgroundColor = nf === 'warm' ? 'rgba(255,140,30,' + a * 0.6 + ')' : nf === 'both' ? 'rgba(90,40,0,' + a + ')' : 'rgba(0,0,0,' + a + ')';
  })();
  const statsEl = h('div.p-stats');
  statsEl.style.display = 'none';
  const el = h('div.view.player', null, [videoNode, nightEl, subsEl, statsEl, overlay, clockEl, skipBox, upNextBox, postBox, spinner, msgEl, ageEl]);

  const renderer = subs.Renderer(subsEl);
  substyle.apply(subsEl, settings);

  // ---------- Picture size ----------
  const FITS = [
    { id: 'original', label: 'Original' },
    { id: 'fill', label: 'Esticar na tela' },
    { id: 'zoom', label: 'Ampliar (corta as bordas)' },
  ];
  function applyFit(mode) {
    if (useAV) return videoEl.setFit && videoEl.setFit(mode);
    videoNode.style.objectFit = mode === 'fill' ? 'fill' : mode === 'zoom' ? 'cover' : 'contain';
  }
  function fitMenu() {
    const cur = store.settings().pictureSize || 'original';
    menu(t('Tamanho da imagem'), FITS.map((f) => ({ label: t(f.label), value: f.id, checked: f.id === cur })), {
      onPick: (v) => {
        store.saveSettings({ pictureSize: v });
        applyFit(v);
      },
    });
  }
  applyFit(settings.pictureSize || 'original');

  // ---------- PC: picture and sound (mpv) ----------
  if (useMpv) mpvvideo.applyEnhance(settings);
  function enhanceMenu() {
    const s = Object.assign({}, mpvvideo.ENHANCE_DEFAULTS, store.settings());
    const onOff = (v) => (v ? t('Ligado') : t('Desligado'));
    const COLORS = { original: t('Original'), vivid: t('Vivo'), cinema: t('Cinema') };
    menu(t('Melhorar imagem e som'), [
      { label: t('Movimento suave') + ': ' + onOff(s.pcSmooth), value: 'smooth' },
      { label: t('Som noturno') + ': ' + onOff(s.pcNightAudio), value: 'night' },
      { label: t('Cores') + ': ' + (COLORS[s.pcColor] || COLORS.original), value: 'color' },
      { label: t('Alta qualidade') + ': ' + onOff(s.pcQuality === 'high'), value: 'quality' },
    ], {
      onPick: (v) => {
        const ch = {};
        if (v === 'smooth') ch.pcSmooth = !s.pcSmooth;
        if (v === 'night') ch.pcNightAudio = !s.pcNightAudio;
        if (v === 'color') ch.pcColor = { original: 'vivid', vivid: 'cinema', cinema: 'original' }[s.pcColor] || 'vivid';
        if (v === 'quality') ch.pcQuality = s.pcQuality === 'high' ? 'normal' : 'high';
        store.saveSettings(ch);
        mpvvideo.applyEnhance(store.settings());
        setTimeout(enhanceMenu, 50);
      },
    });
  }

  // ---------- Next film of the saga and the age notice (films and shows, not live) ----------
  let nextFilm = null;
  let filmCardShown = false;
  const imdbOf = () => meta.imdb_id || (/^tt\d+/.exec(String(meta.id || '')) || [])[0];
  if (!isLive && !opts.isSeries && extras.hasTmdb() && settings.nextInSaga !== false)
    extras
      .nextInSaga(imdbOf())
      .then((x) => (nextFilm = x))
      .catch(() => {});
  let ageShown = false;
  function showAge() {
    if (ageShown || isLive || settings.ageNotice === false || (opts.startTime || 0) > 120 || !extras.hasTmdb()) return;
    ageShown = true;
    const g = settings.parentalGuide ? parental.guide(imdbOf()).catch(() => []) : Promise.resolve([]);
    Promise.all([extras.ageRating(imdbOf()).catch(() => null), g]).then(([r, list]) => {
      if (!alive || !r) return;
      const LV = { mild: t('Leve'), moderate: t('Moderado'), severe: t('Forte') };
      const why = (list || []).filter((x) => x.level !== 'mild').map((x) => t(x.label) + ' (' + (LV[x.level] || x.level) + ')');
      clear(ageEl);
      ageEl.appendChild(h('b', { text: r.age != null ? (r.age ? r.age + '+' : t('Livre')) : r.label }));
      ageEl.appendChild(h('div', null, [h('span', { text: r.label }), why.length ? h('small', { text: why.join(' · ') }) : null]));
      ageEl.classList.add('show');
      setTimeout(() => ageEl.classList.remove('show'), 8000);
    });
  }

  let alive = true;
  // Menus of this player. One at a time; only while the player is alive and the screen on top (a
  // "Playback problem" box opened over the profile picker trapped the remote); closed when the
  // player is hidden or closed. A failure box hidden that way comes back when the player shows again.
  let view = null;
  let openMenus = [];
  let lastFail = null;
  function closeMenus() {
    const list = openMenus;
    openMenus = [];
    list.forEach((m) => m.close());
  }
  function menu(title, items, o) {
    if (!alive || (view && router.currentView() !== view)) return null;
    closeMenus();
    const oo = o || {};
    const m = uiMenu(title, items, Object.assign({}, oo, {
      onClose: () => {
        openMenus = openMenus.filter((x) => x !== m);
        if (oo.onClose) oo.onClose();
      },
    }));
    openMenus.push(m);
    return m;
  }
  let controlsOn = false;
  let hideTimer = null;
  let ticker = null;
  let saveTimer = null;
  let watchTimer = null;
  let statusTimer = null;
  let mediaUrl = '';
  let viaServer = false;
  let lastTick = 0;
  let watchedDelta = 0;
  let pendingStart = opts.startTime || 0;
  let seekTarget = null;
  let seekCommitTimer = null;
  let seekRepeats = 0;
  let embedded = null; // { audio: [], subs: [] } do servidor
  let addonSubs = null;
  let currentSub = { kind: 'off' };
  let currentAudio = null;
  let triedTranscode = false;

  const seriesInfo = () => (opts.isSeries ? { season: video.season, episode: video.episode } : null);
  // Played fraction 0..1 (for Trakt/Simkl).
  const frac = () => {
    const d = videoEl.duration;
    return d > 0 && isFinite(d) ? Math.min(1, (videoEl.currentTime || 0) / d) : 0;
  };

  function setTitle() {
    clear(titleEl);
    titleEl.appendChild(document.createTextNode(meta.name || ''));
    if (opts.isSeries) titleEl.appendChild(h('small', { text: epLabel(video.season, video.episode) + ' · ' + (video.name || video.title || '') }));
    nextBtn.style.display = opts.isSeries && nextVideo() ? '' : 'none';
  }

  function nextVideo() {
    const vids = sortedVideos(meta);
    let i = vids.findIndex((v) => v.id === video.id);
    if (i < 0) return null;
    // "Hide filler" also skips pure filler episodes when the next one plays.
    while (i + 1 < vids.length && filler.hideFillers() && filler.isFiller(meta.id, vids[i + 1].id)) i++;
    return i + 1 < vids.length ? vids[i + 1] : null;
  }

  // ---------- Carregamento ----------
  function start() {
    setTitle();
    showSpinner(true);
    message('');
    embedded = null;
    tracksPromise = null;
    addonSubs = null;
    renderer.clear();
    currentSub = { kind: 'off' };
    segments = [];
    segmentsLoaded = false;
    if (typeof upNextStop === 'function') upNextStop(false);
    upNextCancelled = false;
    nativeOffDone = false;
    hideSkip();
    server
      .toPlayable(stream, seriesInfo())
      .then((res) => {
        if (!alive) return;
        mediaUrl = res.url;
        viaServer = res.viaServer;
        log.info('Tocando', mediaUrl);
        // Só src + autoplay, como o player oficial do Stremio no webOS: load()/play() extras
        // faziam a TV abrir o stream duas vezes.
        hasPlayed = false;
        videoEl.autoplay = true;
        videoEl.src = mediaUrl;
        freeBackgroundMemory();
        loadSubtitles();
        // Faixas embutidas só quando o usuário abre o menu: o ffprobe do servidor lê o arquivo
        // e, num torrent, rouba prioridade do trecho que está tocando.
      })
      .catch((e) => fail(e.message));
  }

  let tracksPromise = null;
  function loadEmbeddedTracks() {
    if (!server.isAvailable()) return Promise.resolve(null);
    if (!tracksPromise) {
      const forUrl = mediaUrl;
      tracksPromise = server
        .tracks(mediaUrl)
        .then((tracks) => {
          if (!alive || !tracks || forUrl !== mediaUrl) return null;
          embedded = tracks;
          log.info('Faixas embutidas', JSON.stringify(tracks));
          return tracks;
        })
        .catch(() => {
          tracksPromise = null;
          return null;
        });
    }
    return tracksPromise;
  }

  function loadSubtitles() {
    const forVideo = video;
    addonSubs = null;
    if (stream && Array.isArray(stream.subtitles)) {
      const stSubs = stream.subtitles.map((s, idx) => ({
        id: s.id || s.url || ('stream_' + idx),
        url: s.url,
        lang: s.lang || s.language || 'und',
        addon: s.addon || t('Transmissão'),
        label: s.label || s.title || '',
      }));
      addonSubs = (addonSubs || []).concat(stSubs);
    }
    addons
      .fetchSubtitles(meta.type, video.id, {}, (list) => {
        if (!alive || forVideo !== video) return;
        addonSubs = (addonSubs || []).concat(list);
        autoPick();
      })
      .catch(() => {
        if (!addonSubs) addonSubs = [];
      });
    // SubDL (Settings → Subtitles), when the user has a key.
    if (subdl.key())
      subdl.search(meta.type, video.id, meta, video).then((list) => {
        if (!alive || forVideo !== video || !list.length) return;
        addonSubs = (addonSubs || []).concat(list);
        autoPick();
      });
  }

  // Seleção automática no estilo do Smart Track Selector do Kai (versão leve).
  // Legenda: prefere a dos addons (arquivo pequeno à parte, não mexe no vídeo). Faixas embutidas
  // só são lidas se o usuário pediu um áudio preferido, e só depois de o vídeo estar rodando.
  let autoDone = { sub: false, audio: false };
  // Remembered per series (Settings → Subtitles: remember per series): what was picked by hand.
  const TRACKS_KEY = 'seriesTracks';
  function rememberedTracks() {
    if (!opts.isSeries || settings.rememberTracks === false) return {};
    return (store.get(TRACKS_KEY, {}) || {})[meta.id] || {};
  }
  function rememberTrack(kind, lang) {
    if (!opts.isSeries || settings.rememberTracks === false || !lang) return;
    const all = store.get(TRACKS_KEY, {}) || {};
    const ids = Object.keys(all);
    if (ids.length > 200) delete all[ids[0]];
    all[meta.id] = Object.assign({}, all[meta.id], { [kind]: String(lang).toLowerCase() });
    store.set(TRACKS_KEY, all);
  }

  function autoPick() {
    const mem = rememberedTracks();
    if (mem.sub === 'off') autoDone.sub = true;
    const prefSubs = (mem.sub ? [mem.sub] : []).concat((settings.subtitleLangs || []).map((x) => x.toLowerCase()));
    const prefAudio = mem.audio ? [mem.audio] : (settings.audioLangs || []).map((x) => x.toLowerCase());
    const avList = videoEl.isAVPlay ? videoEl.audioTrackList().map((x) => ({ lang: x.language })) : [];
    const audioList = avList.length > 1 ? avList : embedded ? embedded.audio : [];
    if (!autoDone.audio && prefAudio.length && audioList.length > 1) {
      autoDone.audio = true;
      const want = prefAudio.map(lang2);
      // The track playing now (AVPlay marks it), else the file's first one.
      const avNow = videoEl.isAVPlay ? videoEl.audioTrackList().findIndex((x) => x.enabled) : 0;
      const nowIdx = avNow >= 0 ? avNow : 0;
      const already = audioList[nowIdx] && want.indexOf(lang2(audioList[nowIdx].lang)) >= 0;
      if (!already) {
        let idx = -1;
        for (let w = 0; w < want.length && idx < 0; w++) idx = audioList.findIndex((tr) => lang2(tr.lang) === want[w]);
        if (idx >= 0 && idx !== nowIdx) selectEmbeddedAudio(idx, true);
      }
    }
    if (autoDone.sub || !(settings.subtitlesAuto || mem.sub) || !prefSubs.length) return;
    if (addonSubs) {
      for (let p = 0; p < prefSubs.length; p++) {
        const s = addonSubs.find((x) => lang2(x.lang) === lang2(prefSubs[p]));
        if (s) {
          autoDone.sub = true;
          selectAddonSub(s, true);
          return;
        }
      }
    }
    if (videoEl.isAVPlay) {
      const avText = videoEl.textTrackList();
      for (let p = 0; p < prefSubs.length; p++) {
        const target = lang2(prefSubs[p]);
        const idx = avText.findIndex((tr) => {
          const l = detectLang(tr.language, tr.label);
          return lang2(l) === target;
        });
        if (idx >= 0) {
          autoDone.sub = true;
          selectAvText(idx);
          return;
        }
      }
    }
  }

  // Áudio preferido configurado: lê as faixas uma vez, 20s depois de o vídeo começar.
  function scheduleAudioPick() {
    if (!(settings.audioLangs || []).length && !rememberedTracks().audio) return;
    // AVPlay knows the tracks itself: no need to ask the PC server.
    if (videoEl.isAVPlay) {
      setTimeout(() => alive && hasPlayed && autoPick(), 1500);
      return;
    }
    if (!server.isAvailable()) return;
    setTimeout(() => {
      if (alive && hasPlayed) loadEmbeddedTracks().then(() => autoPick());
    }, 20000);
  }

  // ---------- Eventos do vídeo ----------
  videoEl.addEventListener('loadedmetadata', () => {
    if (pendingStart > 0) {
      try {
        videoEl.currentTime = pendingStart / 1000;
        autoResume = true;
      } catch (e) {
        /* ignore */
      }
      pendingStart = 0;
    }
    updateTimes();
    loadSegments();
  });
  videoEl.addEventListener('playing', () => {
    lastFail = null;
    if (!hasPlayed) scheduleAudioPick();
    if (!hasPlayed) showAge();
    hasPlayed = true;
    if (meta.id !== 'dev' && !isLive) tracker.onPlay(meta, video, frac());
    showSpinner(false);
    message('');
    updatePlayBtn();
    scheduleHide();
  });
  videoEl.addEventListener('pause', () => {
    if (!videoEl.ended && !isLive) tracker.onPause(frac());
    updatePlayBtn();
    showControls();
    saveProgress();
  });
  videoEl.addEventListener('waiting', () => showSpinner(true));
  videoEl.addEventListener('canplay', () => showSpinner(false));
  videoEl.addEventListener('timeupdate', () => {
    const now = Date.now();
    if (!videoEl.paused && lastTick) {
      const d = now - lastTick;
      if (d > 0 && d < 3000) watchedDelta += d;
    }
    lastTick = now;
    renderer.update(videoEl.currentTime);
    if (controlsOn) updateTimes();
    checkUpNext();
  });
  videoEl.addEventListener('ended', () => {
    saveProgress();
    if (!isLive) {
      watched.record(video.id, 1);
      tracker.onStop(1);
    }
    if (sleepAt === -1) {
      sleepAt = 0;
      toast(t('Boa noite!'), 5000);
      return router.pop();
    }
    if (!opts.isSeries && nextFilm && !upNextCancelled) return filmCardShown ? nav.focus(upNextPlay, { noScroll: true }) : showFilmCard();
    if (opts.isSeries && nextVideo() && !upNextCancelled && settings.autoNext !== false) playNext();
    else if (!(opts.isSeries && nextVideo()) && store.settings().postPlay !== false) showPostPlay();
    else router.pop();
  });

  let postPlayOn = false;
  function showPostPlay() {
    const genre = (meta.genres || meta.genre || [])[0];
    const type = meta.type === 'series' ? 'series' : 'movie';
    const url = 'https://v3-cinemeta.strem.io/catalog/' + type + '/top' + (genre ? '/genre=' + encodeURIComponent(genre) : '') + '.json';
    getJSON(url, { timeout: 10000, quiet: true })
      .then((r) => {
        if (!alive) return;
        const list = ((r && r.metas) || []).filter((m) => m.id !== meta.id && !watched.isWatched(m.id)).slice(0, 10);
        if (!list.length) return router.pop();
        clear(postTrack);
        list.forEach((m) =>
          postTrack.appendChild(
            card(m, {
              onSelect: () => {
                router.pop();
                openDetails(m.type || type, m.id);
              },
            })
          )
        );
        hideControls();
        postPlayOn = true;
        postBox.classList.add('show');
        loadVisibleImages(postBox);
        nav.focus(postTrack.firstChild, { noScroll: true });
      })
      .catch(() => alive && router.pop());
  }

  // ---------- Playback stats ("Stats for nerds", idea from NuvioCodeineXO) ----------
  let statsTimer = null;
  let lastBuf = { t: 0, end: 0 };
  function toggleStats() {
    if (statsTimer) {
      clearInterval(statsTimer);
      statsTimer = null;
      statsEl.style.display = 'none';
      statsBtn.classList.remove('on');
      return;
    }
    statsBtn.classList.add('on');
    statsEl.style.display = '';
    drawStats();
    statsTimer = setInterval(drawStats, 1000);
  }
  function fmtRate(bps) {
    if (!(bps > 0)) return '';
    return bps >= 1e6 ? (bps / 1e6).toFixed(1) + ' Mb/s' : Math.round(bps / 1e3) + ' kb/s';
  }
  function drawStats() {
    if (!alive) return;
    const lines = [];
    const add = (k, v) => v && lines.push([k, String(v)]);
    let st = {};
    if (videoEl.isAVPlay && videoEl.stats) st = videoEl.stats();
    const w = st.width || videoEl.videoWidth;
    const hh = st.height || videoEl.videoHeight;
    add(t('Player'), videoEl.isMpv ? 'mpv' + (st.hwdec && st.hwdec !== 'no' ? ' (' + st.hwdec + ')' : '') : videoEl.isAVPlay ? 'Samsung AVPlay' : 'HTML5');
    add(t('Resolução'), w && hh ? w + '×' + hh + (hh >= 2000 ? ' (4K)' : hh >= 1000 ? ' (1080p)' : hh >= 700 ? ' (720p)' : '') : '');
    add(t('Codec'), st.codec);
    add('FPS', st.fps ? Math.round(st.fps * 100) / 100 : '');
    add(t('Taxa do vídeo'), fmtRate(st.bitrate));
    add(t('Banda da rede'), fmtRate(st.bandwidth));
    // Buffer ahead and download speed from the buffered ranges (HTML5 player).
    try {
      const b = videoEl.buffered;
      for (let i = 0; i < b.length; i++) {
        if (b.start(i) <= videoEl.currentTime + 1 && b.end(i) >= videoEl.currentTime) {
          const ahead = b.end(i) - videoEl.currentTime;
          add(t('Carregado à frente'), Math.round(ahead) + ' s');
          const now = Date.now();
          if (lastBuf.t && b.end(i) > lastBuf.end) add(t('Carregando'), ((b.end(i) - lastBuf.end) / ((now - lastBuf.t) / 1000)).toFixed(1) + '× ' + t('a velocidade do vídeo'));
          lastBuf = { t: now, end: b.end(i) };
        }
      }
    } catch (e) {
      /* ignore */
    }
    try {
      const q = videoEl.getVideoPlaybackQuality && videoEl.getVideoPlaybackQuality();
      if (q && q.totalVideoFrames) add(t('Quadros perdidos'), q.droppedVideoFrames + ' / ' + q.totalVideoFrames);
    } catch (e) {
      /* ignore */
    }
    add(t('Fonte'), viaServer ? t('Torrent pelo PC') : t('Direto'));
    add(t('Arquivo'), String((stream && (stream.title || stream.name)) || '').split(String.fromCharCode(10))[0].slice(0, 70));
    clear(statsEl);
    lines.forEach((l) => statsEl.appendChild(h('div', null, [h('b', { text: l[0] + ': ' }), l[1]])));
    // Torrent through the PC server: peers and download speed.
    if (viaServer) {
      const m = String(mediaUrl || '').match(/\/([a-f0-9]{40})\/(\d+)/i);
      if (m && server.baseUrl())
        getJSON(server.baseUrl() + m[1] + '/' + m[2] + '/stats.json', { timeout: 3000, quiet: true })
          .then((r) => {
            if (!r || !statsTimer) return;
            const extra = [];
            if (r.downloadSpeed) extra.push([t('Download'), fmtRate(r.downloadSpeed * 8)]);
            if (r.peers != null) extra.push([t('Peers'), r.peers + (r.unchoked != null ? ' (' + r.unchoked + ' ' + t('ativos') + ')' : '')]);
            if (typeof r.streamProgress === 'number') extra.push([t('Baixado'), Math.round(r.streamProgress * 100) + '%']);
            extra.forEach((l) => statsEl.appendChild(h('div', null, [h('b', { text: l[0] + ': ' }), l[1]])));
          })
          .catch(() => {});
    }
  }

  // ---------- Sleep timer ----------
  let sleepTimer = null;
  let sleepAt = 0; // ms timestamp, or -1 = at the end of this episode/film
  function sleepNow() {
    clearTimeout(sleepTimer);
    sleepTimer = null;
    sleepAt = 0;
    saveProgress();
    videoEl.pause();
    toast(t('Boa noite! O vídeo foi pausado.'), 6000);
    setTimeout(() => alive && videoEl.paused && close(), 60000);
  }
  function sleepMenu() {
    const left = sleepAt > 0 ? Math.max(1, Math.round((sleepAt - Date.now()) / 60000)) : 0;
    const opts2 = [
      { label: t('Desligado'), value: 0, checked: !sleepAt },
      { label: t('{n} minutos', { n: 15 }), value: 15 },
      { label: t('{n} minutos', { n: 30 }), value: 30 },
      { label: t('{n} minutos', { n: 60 }), value: 60 },
      { label: t('{n} minutos', { n: 90 }), value: 90 },
      { label: t('No fim deste vídeo'), value: -1, checked: sleepAt === -1 },
    ];
    menu(t('Dormir') + (left ? ' · ' + t('faltam {n} min', { n: left }) : ''), opts2, {
      onPick: (v) => {
        clearTimeout(sleepTimer);
        sleepTimer = null;
        sleepAt = 0;
        sleepBtn.classList.remove('on');
        if (!v) return toast(t('Timer desligado'));
        sleepBtn.classList.add('on');
        if (v === -1) {
          sleepAt = -1;
          return toast(t('O vídeo para no fim deste episódio'));
        }
        sleepAt = Date.now() + v * 60000;
        sleepTimer = setTimeout(sleepNow, v * 60000);
        toast(t('O vídeo para em {n} minutos', { n: v }));
      },
    });
  }

  // ---------- Chapters (Matroska files) ----------
  let chapterList = null;
  function chaptersMenu() {
    const forUrl = mediaUrl;
    const open = (list) => {
      if (!list.length) return toast(t('Este arquivo não tem capítulos.'));
      const now = videoEl.currentTime || 0;
      let cur = 0;
      list.forEach((c, i) => c.start <= now + 0.5 && (cur = i));
      menu(
        t('Capítulos'),
        list.map((c, i) => ({ label: (c.title || t('Capítulo {n}', { n: i + 1 })), sub: fmtTime(c.start), value: i, checked: i === cur })),
        {
          onPick: (i) => {
            videoEl.currentTime = Math.max(0, list[i].start);
            showControls();
          },
        }
      );
    };
    if (chapterList && chapterList.url === forUrl) return open(chapterList.list);
    toast(t('Procurando capítulos...'));
    chapters.load(forUrl).then((list) => {
      if (!alive || forUrl !== mediaUrl) return;
      chapterList = { url: forUrl, list: list };
      open(list);
    });
  }

  // ---------- Now playing on the phone remote ----------
  function sendNowPlaying() {
    const d = videoEl.duration;
    phone.nowPlaying({
      title: meta.name || '',
      episode: opts.isSeries ? epLabel(video.season, video.episode) + (video.name || video.title ? ' · ' + (video.name || video.title) : '') : '',
      poster: meta.poster || '',
      position: Math.floor(videoEl.currentTime || 0),
      duration: d > 0 && isFinite(d) ? Math.floor(d) : 0,
      paused: videoEl.paused,
    });
  }
  phone.onSeek((sec) => {
    if (!alive || !(videoEl.duration > 0)) return;
    videoEl.currentTime = Math.max(0, Math.min(sec, videoEl.duration - 2));
    showControls();
    sendNowPlaying();
  });
  ['play', 'pause', 'seeked', 'loadedmetadata'].forEach((ev) => videoEl.addEventListener(ev, sendNowPlaying));
  const nowTimer = setInterval(() => alive && !videoEl.paused && sendNowPlaying(), 15000);
  // Watch time for "My stats" and the Kids mode daily limit, every 10 s of playback.
  let lockShown = false;
  const timeTimer = setInterval(() => {
    if (!alive || videoEl.paused || isLive) return;
    watchtime.add(meta, 10);
    if (!lockShown && watchtime.kidsLimitReached()) kidsLock();
  }, 10000);
  function kidsLock() {
    lockShown = true;
    videoEl.pause();
    const pin = store.settings().kidsPin;
    toast(t('Acabou o tempo de hoje ({n} min).', { n: watchtime.kidsLimitMin() }), 6000);
    if (!pin) {
      router.pop();
      return;
    }
    pinDialog(t('Acabou o tempo de hoje. PIN dos pais para +30 min'), (v) => {
      if (v !== pin) return false;
      watchtime.kidsAddBonus(30);
      lockShown = false;
      videoEl.play();
      return true;
    }, t('PIN errado'));
  }

  // ---------- Up next ----------
  // Starts at the credits (the outro segment, when known) or UP_NEXT_SECONDS before the end.
  const UP_NEXT_SECONDS = 25;
  const UP_NEXT_COUNT = Math.max(3, +settings.upNextSeconds || 10); // Settings → Playback
  let upNextTimer = null;
  let upNextLeft = 0;
  let upNextCancelled = false;

  function upNextStart() {
    const outro = segments.find((s) => s.type === 'outro');
    const d = videoEl.duration;
    return outro ? outro.start : d - UP_NEXT_SECONDS;
  }

  // A film: at the credits, the next one of its saga (no countdown: a new film is your choice).
  function checkNextFilm() {
    if (filmCardShown || upNextCancelled || !nextFilm || seekTarget !== null || videoEl.paused) return;
    const d = videoEl.duration;
    if (!(d > 1200) || !isFinite(d)) return;
    const outro = segments.find((s) => s.type === 'outro');
    if (videoEl.currentTime < (outro ? outro.start : d - Math.max(180, d * 0.06))) return;
    showFilmCard();
  }
  function showFilmCard() {
    filmCardShown = true;
    hideSkip();
    upNextLabel.textContent = t('Próximo filme da saga');
    upNextTitle.textContent = nextFilm.name + (nextFilm.year ? ' (' + nextFilm.year + ')' : '');
    upNextCount.textContent = '';
    upNextBox.classList.add('show');
    nav.focus(upNextPlay, { noScroll: true });
  }

  function checkUpNext() {
    if (!opts.isSeries) return checkNextFilm();
    if (upNextTimer || upNextCancelled || !opts.isSeries || seekTarget !== null || videoEl.paused || settings.autoNext === false || sleepAt === -1) return;
    const d = videoEl.duration;
    const nv = nextVideo();
    if (!nv || !(d > 300) || !isFinite(d) || videoEl.currentTime < upNextStart()) return;
    hideSkip();
    upNextTitle.textContent = epLabel(nv.season, nv.episode) + (nv.name || nv.title ? ' · ' + (nv.name || nv.title) : '');
    upNextLeft = UP_NEXT_COUNT;
    upNextCount.textContent = t('Começa em {n}s', { n: upNextLeft });
    upNextBox.classList.add('show');
    nav.focus(upNextPlay, { noScroll: true });
    upNextTimer = setInterval(() => {
      upNextLeft--;
      upNextCount.textContent = t('Começa em {n}s', { n: upNextLeft });
      if (upNextLeft <= 0) upNextGo();
    }, 1000);
  }

  function upNextStop(cancelled) {
    clearInterval(upNextTimer);
    upNextTimer = null;
    upNextBox.classList.remove('show');
    if (cancelled) {
      upNextCancelled = true;
      nav.focus(bar, { noScroll: true });
    }
  }

  function upNextGo() {
    if (!opts.isSeries && nextFilm) {
      upNextStop(false);
      saveProgress();
      watched.record(video.id, 1);
      tracker.onStop(frac());
      const nf = nextFilm;
      router.pop();
      return openDetails('movie', nf.imdb, { autoStreams: true });
    }
    upNextStop(false);
    watched.record(video.id, 1); // reached the credits
    upNextCancelled = false;
    playNext();
  }

  // ---------- Subtitle sync shortcut ----------
  // Channel up/down (or yellow/blue, or the phone remote) move add-on subtitles by SUB_STEP
  // seconds while playing; the value is remembered per episode/film.
  const SUB_STEP = 0.25;
  const SUB_DELAYS = 'subDelays';
  // The old automatic sync could save wrong delays: they are cleared once more.
  if (!store.get('subDelaysFixed2', false)) {
    store.set(SUB_DELAYS, {});
    store.set('subDelaysFixed2', true);
  }

  function savedDelay() {
    return (store.get(SUB_DELAYS, {}) || {})[video.id] || 0;
  }

  function rememberDelay(v) {
    const all = store.get(SUB_DELAYS, {}) || {};
    delete all[video.id];
    if (v) all[video.id] = v;
    const keys = Object.keys(all);
    if (keys.length > 200) delete all[keys[0]]; // oldest first (insertion order)
    store.set(SUB_DELAYS, all);
  }

  function setSubDelay(v) {
    v = Math.round(Math.max(-30, Math.min(30, v)) * 100) / 100;
    renderer.setOffset(v);
    rememberDelay(v);
    return v;
  }

  function nudgeSubs(dir) {
    if (currentSub.kind === 'off') return toast(t('Ligue uma legenda primeiro.'));
    if (currentSub.kind === 'embedded') return toast(t('O ajuste funciona com legendas de addons (OpenSubtitles etc.).'), 4000);
    const v = setSubDelay(renderer.offset() + dir * SUB_STEP);
    toast(t('Atraso da legenda: {n}s', { n: (v > 0 ? '+' : '') + v.toFixed(2) }) + '  ·  ' + (v < 0 ? t('Legenda aparece antes') : v > 0 ? t('Legenda aparece depois') : t('Sem ajuste')), 1800);
  }
  videoEl.addEventListener('error', () => {
    const err = videoEl.error;
    log.warn('Erro de vídeo', err && err.code, err && err.message, mediaUrl);
    if (!alive) return;
    // AVPlay itself unusable on this TV (not just this file): use the browser player from now on.
    if (videoEl.isAVPlay && !videoEl.isMpv && !hasPlayed && err && /^open:/.test(err.message || '')) {
      store.saveSettings({ playerEngine: 'html5' });
      toast(t('Usando o player do navegador nesta TV.'));
      router.pop();
      openPlayer(Object.assign({}, opts, { stream: stream, video: video, startTime: pendingStart }));
      return;
    }
    // Smart Choice: before giving up, try its next-best source.
    if (!hasPlayed && opts.fallbacks && opts.fallbacks.length) {
      stream = opts.fallbacks.shift();
      toast(t('Essa fonte não tocou. Tentando outra...'));
      triedTranscode = false;
      autoDone = { sub: false, audio: false };
      start();
      return;
    }
    if (!triedTranscode && server.isAvailable()) {
      fail(t('A TV não conseguiu tocar este arquivo diretamente.'), true);
    } else fail(t('A TV não conseguiu tocar este arquivo (formato ou codec não suportado).'));
  });

  // ---------- Pular abertura / recapitulação / encerramento ----------
  let segments = [];
  let segmentsLoaded = false;
  let activeSeg = null;
  const doneSegs = {};

  function loadSegments() {
    if (segmentsLoaded || store.settings().skipMode === 'off') return;
    segmentsLoaded = true;
    const forVideo = video;
    skip
      .getSegments(meta, video, videoEl.duration)
      .then((list) => {
        if (alive && forVideo === video) segments = list;
      })
      .catch(() => {});
  }

  function segLabel(seg) {
    if (seg.type === 'intro') return t('Pular abertura');
    if (seg.type === 'recap') return t('Pular recapitulação');
    return opts.isSeries && nextVideo() ? t('Próximo episódio') : t('Pular encerramento');
  }

  function segKey(seg) {
    return video.id + ':' + seg.type + ':' + seg.start;
  }

  function checkSkip() {
    if (!segments.length || seekTarget !== null) return;
    const pos = videoEl.currentTime;
    const seg = segments.find((x) => pos >= x.start && pos < x.end - 0.5) || null;
    if (seg !== activeSeg) {
      activeSeg = seg;
      if (!seg || doneSegs[segKey(seg)]) {
        hideSkip();
        if (seg) activeSeg = null;
        return;
      }
      // Auto mode skips intros and recaps; the credits of a series are left to the Up next card.
      if (store.settings().skipMode === 'auto' && !(seg.type === 'outro' && opts.isSeries && nextVideo())) {
        doSkip();
        return;
      }
      skipBtn.innerHTML = '<span class="ico">⏭</span>' + segLabel(seg);
      skipBox.classList.add('show');
      if (controlsOn) nav.focus(skipBtn, { noScroll: true });
    }
    if (activeSeg) skipFill.style.width = Math.max(0, Math.min(100, ((pos - activeSeg.start) / (activeSeg.end - activeSeg.start)) * 100)) + '%';
  }

  function hideSkip() {
    skipBox.classList.remove('show');
    if (nav.current() === skipBtn) nav.focus(bar, { noScroll: true });
  }

  function dismissSkip() {
    if (activeSeg) doneSegs[segKey(activeSeg)] = true;
    activeSeg = null;
    hideSkip();
  }

  function doSkip() {
    const seg = activeSeg;
    if (!seg) return;
    doneSegs[segKey(seg)] = true;
    activeSeg = null;
    hideSkip();
    if (seg.type === 'outro' && opts.isSeries && nextVideo()) {
      playNext();
      return;
    }
    const d = videoEl.duration;
    try {
      videoEl.currentTime = Math.min(seg.end, isFinite(d) ? d - 1 : seg.end);
    } catch (e) {
      /* ignore */
    }
    if (store.settings().skipMode === 'auto') toast(seg.type === 'intro' ? t('Abertura pulada') : seg.type === 'recap' ? t('Recapitulação pulada') : t('Encerramento pulado'));
  }

  // ---------- Diagnóstico e recuperação de travamentos ----------
  function bufferedInfo() {
    try {
      const b = videoEl.buffered;
      const out = [];
      for (let i = 0; i < b.length; i++) out.push(b.start(i).toFixed(0) + '-' + b.end(i).toFixed(0));
      return out.join(',');
    } catch (e) {
      return '?';
    }
  }

  function diag(ev) {
    log.info(
      'video',
      ev,
      't=' + videoEl.currentTime.toFixed(1),
      'dur=' + (isFinite(videoEl.duration) ? videoEl.duration.toFixed(0) : '?'),
      'ready=' + videoEl.readyState,
      'net=' + videoEl.networkState,
      'buf=' + bufferedInfo()
    );
  }
  ['waiting', 'stalled', 'suspend', 'abort', 'emptied', 'seeking', 'seeked', 'ended', 'loadeddata'].forEach((ev) =>
    videoEl.addEventListener(ev, () => diag(ev))
  );

  // O player do webOS às vezes para de pedir dados no meio de arquivos longos via HTTP
  // e fica "carregando" para sempre. Se o tempo não anda por 15s sem pausa, reabre o stream no mesmo ponto.
  let lastT = -1;
  let hasPlayed = false; // só vigia depois que o vídeo começou (o torrent pode demorar a iniciar)
  let gaveUp = false;
  let autoResume = false;
  videoEl.addEventListener('seeked', () => {
    if (autoResume) {
      autoResume = false;
      const p = videoEl.play();
      if (p && p.catch) p.catch(() => {});
    }
  });

  function stuckMenu(pos) {
    showSpinner(false);
    menu(
      t('O vídeo parou de carregar'),
      [
        { label: t('Tentar de novo'), sub: t('Reabre o vídeo em {time}', { time: fmtTime(pos) }), value: 'retry', checked: true },
        { label: t('Escolher outra fonte'), value: 'src' },
        { label: t('Voltar'), value: 'back' },
      ],
      {
        center: true,
        onPick: (v) => {
          if (v === 'retry') {
            gaveUp = false;
            recoveries = 0;
            reopenAt(pos);
          } else if (v === 'src') sourcesMenu();
          else router.pop();
        },
      }
    );
  }

  // Memória: fecha apps pesados que o webOS deixa em segundo plano (ex.: Netflix ~80 MB)
  // e pede para a tela inicial soltar as fileiras enquanto o vídeo toca.
  function freeBackgroundMemory() {
    closeHeavyBackgroundApps().then((closed) => closed.length && log.info('Apps fechados em segundo plano: ' + closed.join(', ')));
    const home = router.tabView('home');
    if (home && home.freeMemory) home.freeMemory();
  }
  let stuckSince = 0;
  let recoveries = 0;
  let lastRecoveryAt = 0;
  function watchdog() {
    if (!alive || gaveUp || !hasPlayed || !mediaUrl || videoEl.paused || seekTarget !== null || videoEl.ended) {
      stuckSince = 0;
      return;
    }
    const pos = videoEl.currentTime;
    if (Math.abs(pos - lastT) > 0.05) {
      lastT = pos;
      stuckSince = 0;
      if (Date.now() - lastRecoveryAt > 120000) recoveries = 0;
      return;
    }
    if (!stuckSince) {
      stuckSince = Date.now();
      return;
    }
    const stuckFor = Date.now() - stuckSince;
    if (stuckFor > 15000) {
      stuckSince = 0;
      if (recoveries >= 3) {
        diag('travado-desisti');
        gaveUp = true; // para de vigiar até o usuário escolher (antes reabria o aviso sem parar)
        stuckMenu(pos);
        return;
      }
      recoveries++;
      lastRecoveryAt = Date.now();
      diag('travado-recuperando#' + recoveries);
      reopenAt(pos);
    }
  }

  function reopenAt(pos) {
    showSpinner(true);
    toast(t('Reconectando ao vídeo...'));
    pendingStart = Math.max(0, pos - 1) * 1000;
    const src = videoEl.currentSrc || mediaUrl;
    try {
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.load();
    } catch (e) {
      /* ignore */
    }
    // Reabre do zero: o ponto certo é aplicado no loadedmetadata e o play vem depois do seek.
    setTimeout(() => {
      if (!alive) return;
      hasPlayed = false;
      videoEl.autoplay = true;
      videoEl.src = src;
      nativeOffDone = false;
      // Legenda embutida nativa precisa ser reaplicada no novo mediaId.
      if (currentSub.kind === 'embedded' && !currentSub.extracted) {
        const idx = currentSub.index;
        setTimeout(() => alive && selectEmbeddedSub(idx), 2500);
      }
    }, 300);
  }

  function fail(text, offerTranscode) {
    if (!alive) return;
    lastFail = { text: text, offer: offerTranscode };
    showSpinner(false);
    const box = h('div', null, [text, h('small', { text: t('Tente outra fonte (de preferência MP4/MKV com H.264 ou HEVC e áudio AAC/AC3).') })]);
    clear(msgEl);
    msgEl.appendChild(box);
    const opts2 = [{ label: t('Escolher outra fonte'), value: 'src' }];
    if (offerTranscode) opts2.unshift({ label: t('Converter no PC (experimental)'), sub: t('O servidor converte para HLS que a TV aceita'), value: 'hls' });
    opts2.push({ label: t('Voltar'), value: 'back' });
    menu(t('Problema na reprodução'), opts2, {
      center: true,
      onPick: (v) => {
        lastFail = null;
        if (v === 'hls') transcode();
        else if (v === 'src') sourcesMenu();
        else router.pop();
      },
    });
  }

  function transcode() {
    triedTranscode = true;
    const base = server.baseUrl();
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const q = ['mediaURL=' + encodeURIComponent(mediaUrl)];
    ['h264', 'h265', 'hevc'].forEach((c) => q.push('videoCodecs=' + c));
    ['aac', 'mp3', 'ac3', 'eac3'].forEach((c) => q.push('audioCodecs=' + c));
    q.push('maxAudioChannels=6');
    const url = base + 'hlsv2/' + id + '/master.m3u8?' + q.join('&');
    pendingStart = videoEl.currentTime * 1000 || pendingStart;
    showSpinner(true);
    message('');
    log.info('Transcodificando', url);
    videoEl.src = url;
    videoEl.load();
    videoEl.play();
  }

  // ---------- Controles ----------
  function togglePlay() {
    if (videoEl.paused) videoEl.play();
    else videoEl.pause();
    showControls();
  }

  function updatePlayBtn() {
    playBtn.innerHTML = videoEl.paused ? '<span class="ico">▶</span>' + t('Tocar') : '<span class="ico">❚❚</span>' + t('Pausar');
  }

  function updateTimes() {
    const d = videoEl.duration;
    const pos = seekTarget !== null ? seekTarget : videoEl.currentTime;
    const pct = d > 0 && isFinite(d) ? Math.min(100, (pos / d) * 100) : 0;
    posEl.style.width = pct + '%';
    knobEl.style.left = pct + '%';
    seekLabel.style.left = pct + '%';
    curTimeEl.textContent = fmtTime(pos);
    durEl.textContent = isFinite(d) ? fmtTime(d) : '--:--';
    try {
      const b = videoEl.buffered;
      for (let i = 0; i < b.length; i++) {
        if (b.start(i) <= videoEl.currentTime + 1 && b.end(i) >= videoEl.currentTime) {
          bufEl.style.width = (d > 0 ? Math.min(100, (b.end(i) / d) * 100) : 0) + '%';
        }
      }
    } catch (e) {
      /* ignore */
    }
    updateClock();
  }

  // Clock + end time (player-clock-eta of Kai); drawn only when the minute changes.
  // clockMode: always | controls (only while the controls/seek bar are up) | off.
  function clockMode() {
    const m = store.settings().clockMode;
    if (m === 'always' || m === 'controls' || m === 'off') return m;
    return settings.playerClock === false ? 'off' : 'always';
  }
  function clockMenu() {
    const cur = clockMode();
    const list = [
      { label: t('Sempre visível'), value: 'always' },
      { label: t('Só ao avançar ou voltar'), value: 'controls' },
      { label: t('Escondido'), value: 'off' },
    ];
    menu(t('Hora e "Termina às"'), list.map((x) => Object.assign({ checked: x.value === cur }, x)), {
      onPick: (v) => {
        store.saveSettings({ clockMode: v });
        updateClock();
      },
    });
  }
  let clockKey = '';
  function updateClock() {
    const mode = clockMode();
    clockBtn.classList.toggle('on', mode !== 'off');
    if (mode === 'off' || (mode === 'controls' && !controlsOn)) {
      clockEl.style.display = 'none';
      return;
    }
    clockEl.style.display = '';
    const now = new Date();
    const d = videoEl.duration;
    const end = d > 0 && isFinite(d) ? new Date(now.getTime() + Math.max(0, d - videoEl.currentTime) * 1000) : null;
    const text = timeHM(now) + (end ? '|' + timeHM(end) : '');
    if (text === clockKey) return;
    clockKey = text;
    clear(clockEl);
    clockEl.appendChild(document.createTextNode(timeHM(now)));
    if (end) clockEl.appendChild(h('small', { text: t('Termina às {time}', { time: timeHM(end) }) }));
  }

  function showControls(focusEl) {
    if (!controlsOn) {
      controlsOn = true;
      el.classList.add('controls-on');
      updateTimes();
      updatePlayBtn();
      if (!nav.current() || !overlay.contains(nav.current())) nav.focus(focusEl || bar);
    } else if (focusEl) nav.focus(focusEl);
    scheduleHide();
  }

  function hideControls() {
    controlsOn = false;
    el.classList.remove('controls-on');
    clearTimeout(hideTimer);
    updateClock();
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!videoEl.paused && seekTarget === null && nav.topLayer() && nav.topLayer().root === el) hideControls();
    }, HIDE_MS);
  }

  function showSpinner(on) {
    spinner.style.display = on ? '' : 'none';
  }

  function message(text) {
    msgEl.textContent = text;
  }

  // Busca acumulada: segurar a seta acelera (10s → 30s → 60s).
  function seekBy(dir) {
    const d = videoEl.duration;
    if (!(d > 0) || !isFinite(d)) return;
    if (seekTarget === null) {
      seekTarget = videoEl.currentTime;
      seekRepeats = 0;
    }
    seekRepeats++;
    // Step from Settings → Player (1, 3, 5 or 10 s); holding the key still speeds up.
    const base = +settings.seekStep || 10;
    const step = seekRepeats > 20 ? 60 : seekRepeats > 10 ? 30 : seekRepeats > 5 ? Math.max(base, 10) : base;
    seekTarget = Math.max(0, Math.min(d - 2, seekTarget + dir * step));
    bar.classList.add('seeking');
    seekLabel.textContent = fmtTime(seekTarget);
    showControls(bar);
    updateTimes();
    clearTimeout(seekCommitTimer);
    seekCommitTimer = setTimeout(commitSeek, 700);
  }

  function commitSeek() {
    if (seekTarget === null) return;
    try {
      videoEl.currentTime = seekTarget;
    } catch (e) {
      /* ignore */
    }
    seekTarget = null;
    bar.classList.remove('seeking');
    if (videoEl.paused) videoEl.play();
    scheduleHide();
  }

  function cancelSeek() {
    clearTimeout(seekCommitTimer);
    seekTarget = null;
    bar.classList.remove('seeking');
    updateTimes();
  }

  // ---------- Faixas ----------
  function mediaId() {
    const id = String(videoEl.mediaId || '').trim();
    return id && id !== '<invalid mediaId>' ? id : null;
  }

  function selectEmbeddedAudio(index, silent) {
    if (videoEl.isAVPlay) {
      if (videoEl.selectAudio(index)) {
        currentAudio = index;
        if (!silent) toast(t('Áudio: {lang}', { lang: audioName(index) }));
      } else toast(t('Troca de áudio indisponível agora.'));
      return;
    }
    const native = videoEl.audioTracks;
    if (native && native.length > index) {
      for (let i = 0; i < native.length; i++) native[i].enabled = i === index;
      currentAudio = index;
      // The TV's player keeps the old track's buffered audio: a tiny seek flushes it so the new one is heard now.
      try {
        if (!videoEl.paused) videoEl.currentTime = Math.max(0, videoEl.currentTime - 0.2);
      } catch (e) {
        /* ignore */
      }
      return;
    }
    const id = mediaId();
    if (!id || !hasLuna()) return toast(avvideo.available() ? t('Troca de áudio indisponível agora.') : t('Para trocar o áudio, o app precisa do player da Samsung (AVPlay), que não carregou. Veja Ajustes → Reprodução.'), 6000);
    luna('luna://com.webos.media', 'selectTrack', { mediaId: id, type: 'audio', index: index })
      .then(() => (currentAudio = index))
      .catch((e) => toast(t('Falha ao trocar áudio: {msg}', { msg: e.message })));
  }

  // O player da TV às vezes liga sozinho a legenda padrão do MKV; desliga assim que houver mediaId.
  let nativeOffDone = false;
  function nativeSubsOff() {
    const id = mediaId();
    if (!id || !hasLuna()) return;
    nativeOffDone = true;
    luna('luna://com.webos.media', 'setSubtitleEnable', { mediaId: id, enable: false }).catch(() => {});
  }

  // Legenda embutida: se o arquivo já está 100% no PC, o servidor extrai a faixa (WebVTT, blocos
  // de 10s) e o app desenha no estilo Kai, sem os códigos ASS crus ({\an8}) do player da TV.
  // Com o torrent ainda baixando, não extrai: o ffmpeg leria o arquivo e roubaria a prioridade do download.
  function selectEmbeddedSub(index) {
    renderer.clear();
    server.streamProgress(mediaUrl).then((p) => {
      if (!alive) return;
      if (p !== null && p >= 0.999) extractedSub(index);
      else nativeEmbeddedSub(index);
    });
  }

  function extractedSub(index) {
    nativeSubsOff();
    const cs = { kind: 'embedded', index: index, extracted: true, sid: 'kai' + Math.random().toString(36).slice(2), segs: {}, cues: [], busy: false };
    currentSub = cs;
    ensureSegments();
  }

  function ensureSegments() {
    const cs = currentSub;
    if (!cs.extracted || cs.busy || !alive) return;
    const n = Math.floor(videoEl.currentTime / 10) + 1;
    const k = !cs.segs[n] ? n : !cs.segs[n + 1] ? n + 1 : 0;
    if (!k) return;
    cs.segs[k] = 'loading';
    cs.busy = true; // um bloco por vez
    const url = server.baseUrl() + 'hlsv2/' + cs.sid + '/subtitle' + cs.index + '/segment' + k + '.vtt?mediaURL=' + encodeURIComponent(mediaUrl);
    getText(url, { timeout: 30000, quiet: true })
      .then((txt) => {
        if (currentSub !== cs) return;
        const seen = {};
        cs.cues.forEach((c) => (seen[c.start + '|' + c.text] = true));
        subs.parse(txt).forEach((c) => {
          if (!seen[c.start + '|' + c.text]) cs.cues.push(c);
        });
        cs.cues.sort((a, b) => a.start - b.start);
        renderer.set(cs.cues);
        renderer.update(videoEl.currentTime);
      })
      .catch(() => delete cs.segs[k])
      .then(() => (cs.busy = false));
  }

  function nativeEmbeddedSub(index) {
    const id = mediaId();
    if (!id || !hasLuna()) {
      // mediaId pode demorar a existir logo após abrir o vídeo.
      setTimeout(() => alive && mediaId() && nativeEmbeddedSub(index), 1200);
      return;
    }
    substyle.applyNative(id, store.settings());
    luna('luna://com.webos.media', 'setSubtitleEnable', { mediaId: id, enable: true })
      .then(() => luna('luna://com.webos.media', 'selectTrack', { mediaId: id, type: 'text', index: index }))
      .then(() => {
        currentSub = { kind: 'embedded', index: index };
      })
      .catch((e) => toast(t('Falha na legenda embutida: {msg}', { msg: e.message })));
  }

  function nthIndex(str, pat, n) {
    let i = -1;
    while (n-- > 0 && (i = str.indexOf(pat, i + 1)) !== -1) {}
    return i;
  }

  // Cleans what the Samsung player gives for ASS/SSA/SRT: tags, line breaks, or a whole "Dialogue:" line.
  function cleanAvText(raw) {
    if (!raw) return '';
    let x = '';
    if (typeof raw === 'object' && raw !== null) {
      x = String(raw.text || raw.subtitle || raw.data || '').trim();
    } else {
      x = String(raw || '').trim();
    }
    if (!x) return '';
    if (/^\s*\{.*\}\s*$/.test(x)) {
      try {
        const parsed = JSON.parse(x);
        if (parsed && (parsed.text || parsed.subtitle || parsed.data)) {
          x = String(parsed.text || parsed.subtitle || parsed.data).trim();
        }
      } catch (e) {}
    }
    if (/^Dialogue:\s*/i.test(x)) {
      x = x.replace(/^Dialogue:\s*/i, '');
      const idx9 = nthIndex(x, ',', 9);
      if (idx9 >= 0) x = x.slice(idx9 + 1);
      else {
        const idx8 = nthIndex(x, ',', 8);
        if (idx8 >= 0) x = x.slice(idx8 + 1);
      }
    } else if (/^\d+,\d*,/i.test(x)) {
      // Raw Matroska ASS packet: ReadOrder, Layer, Style, Name, MarginL, MarginR, MarginV, Effect, Text
      const idx8 = nthIndex(x, ',', 8);
      if (idx8 >= 0) x = x.slice(idx8 + 1);
    }
    return x
      .replace(/^\d+\s*\r?\n/gm, '')
      .replace(/\d+:\d+:\d+[,.]\d+\s*-->\s*\d+:\d+:\d+[,.]\d+[^\r\n]*\r?\n?/g, '')
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\[Nn]/g, '\n')
      .replace(/\\h/g, ' ')
      .replace(/\r/g, '')
      .trim();
  }

  function selectAvText(index) {
    disableEmbeddedSubs();
    renderer.clear();
    renderer.setOffset(0);
    currentSub = { kind: 'avtext', index: index };
    videoEl.onSubtitle((s) => {
      if (currentSub.kind !== 'avtext') return;
      const text = cleanAvText(s.text);
      const now = videoEl.currentTime || 0;
      if (!text) {
        renderer.clear();
        return;
      }
      const durSec = s.duration > 100 ? s.duration / 1000 : (s.duration > 0 ? s.duration : 3);
      renderer.add({ start: now, end: now + Math.max(1.5, durSec), text: subs.sanitize(text) });
      renderer.update(now);
    });
    if (!videoEl.selectText(index)) toast(t('Não foi possível ligar esta legenda.'));
  }

  function disableEmbeddedSubs() {
    if (videoEl.isAVPlay && currentSub.kind === 'avtext') videoEl.disableText();
    const id = mediaId();
    if (id && hasLuna() && currentSub.kind === 'embedded' && !currentSub.extracted) {
      luna('luna://com.webos.media', 'setSubtitleEnable', { mediaId: id, enable: false }).catch(() => {});
    }
  }

  let currentCues = null;
  function selectAddonSub(s, silent) {
    disableEmbeddedSubs();
    currentSub = { kind: 'addon', id: s.id || s.url };
    renderer.setOffset(savedDelay());
    subs
      .load(s.url, server.subtitlesProxy(s.url))
      .then((cues) => {
        if (!alive || currentSub.id !== (s.id || s.url)) return;
        currentCues = cues;
        renderer.set(cues);
        // Automatic sync (like Nuvio): lined up with the film's own subtitle timing; applied only when sure.
        // A delay you set by hand for this film wins.
        if (settings.subAutoSync !== false && !savedDelay()) fileSync(true);
        if (!silent) toast(t('Legenda: {lang}', { lang: langName(s.lang) }));
      })
      .catch(() => toast(t('Não foi possível baixar a legenda.')));
  }

  // Menus de faixas: lê as faixas embutidas só agora, quando o usuário pede.
  function withTracks(open) {
    if (embedded || !server.isAvailable()) return open();
    toast(t('Lendo as faixas do arquivo...'), 2500);
    loadEmbeddedTracks().then(() => alive && open());
  }

  function audioMenu() {
    if (videoEl.isAVPlay && videoEl.audioTrackList().length) return openAudioMenu();
    withTracks(openAudioMenu);
  }

  function audioName(i) {
    const av = videoEl.isAVPlay ? videoEl.audioTrackList() : [];
    const tr = av[i] || (embedded && embedded.audio[i]);
    return tr ? trackName(tr.language || tr.lang, tr.label, i) : '#' + (i + 1);
  }

  function openAudioMenu() {
    const native = videoEl.audioTracks;
    const av = videoEl.isAVPlay ? videoEl.audioTrackList() : [];
    let list = [];
    if (av.length) {
      list = av.map((tr, i) => {
        const info = embedded && embedded.audio[i];
        return {
          label: trackName((info && info.lang) || tr.language, [info && info.label, tr.label].filter(Boolean).join(' '), i) + (info && info.label ? ' · ' + info.label : tr.label ? ' · ' + tr.label : ''),
          sub: [(info && info.codec) || tr.codec, tr.channels || (info && info.channels) ? t('{n} canais', { n: tr.channels || info.channels }) : ''].filter(Boolean).join(' · '),
          value: i,
          checked: tr.enabled,
        };
      });
    } else if (native && native.length) {
      for (let i = 0; i < native.length; i++) {
        list.push({ label: trackName(native[i].language, native[i].label, i) + (native[i].label ? ' · ' + native[i].label : ''), value: i, checked: native[i].enabled });
      }
    } else if (embedded && embedded.audio.length) {
      list = embedded.audio.map((tr, i) => ({
        label: trackName(tr.lang, tr.label, i) + (tr.label ? ' · ' + tr.label : ''),
        sub: [tr.codec, tr.channels ? t('{n} canais', { n: tr.channels }) : ''].filter(Boolean).join(' · '),
        value: i,
        checked: currentAudio === null ? i === 0 : currentAudio === i,
      }));
    }
    menu(t('Áudio'), list, {
      empty: server.isAvailable() || videoEl.isAVPlay ? t('Só uma faixa de áudio.') : t('Para listar as faixas, conecte o servidor do PC em Ajustes.'),
      onPick: (i) => {
        selectEmbeddedAudio(i);
        const av = videoEl.isAVPlay ? videoEl.audioTrackList() : [];
        const tr = (embedded && embedded.audio[i]) || av[i] || (native && native[i]);
        rememberTrack('audio', tr && (tr.lang || tr.language));
      },
    });
  }

  function subsMenu() {
    withTracks(openSubsMenu);
  }

  function openSubsMenu() {
    const opts2 = [{ label: t('Desligada'), value: { kind: 'off' }, checked: currentSub.kind === 'off' }];
    // Samsung player: the file's own text tracks, drawn by the app (works without the PC server).
    const avText = videoEl.isAVPlay ? videoEl.textTrackList() : [];
    avText.forEach((tr, i) => {
      const info = embedded && embedded.subs.length === avText.length ? embedded.subs[i] : null;
      const codec = (info && info.codec) || tr.codec || '';
      if (/PGS|VOBSUB|DVD/i.test(codec)) return; // picture subtitles can't be drawn as text
      const rawLang = (info && info.lang) || tr.language || '';
      const rawLabel = (info && info.label) || tr.label || '';
      const detected = detectLang(rawLang, rawLabel);
      let title = '';
      if (detected && detected !== 'und') {
        const lName = langName(detected);
        title = lName + (rawLabel && !rawLabel.toLowerCase().includes(lName.toLowerCase()) ? ' · ' + rawLabel : '');
      } else if (rawLabel) {
        title = rawLabel;
      } else {
        title = t('Faixa {n}', { n: i + 1 });
      }
      opts2.push({
        label: title,
        sub: t('Embutida no arquivo') + (codec ? ' · ' + codec : ''),
        value: { kind: 'avtext', index: i },
        checked: currentSub.kind === 'avtext' && currentSub.index === i,
      });
    });
    if (!avText.length && embedded && embedded.subs.length) {
      embedded.subs.forEach((tr, i) => {
        if (/PGS|VOBSUB|DVD/i.test(tr.codec || '')) return;
        const detected = detectLang(tr.lang, tr.label);
        let title = '';
        if (detected && detected !== 'und') {
          const lName = langName(detected);
          title = lName + (tr.label && !tr.label.toLowerCase().includes(lName.toLowerCase()) ? ' · ' + tr.label : '');
        } else if (tr.label) {
          title = tr.label;
        } else {
          title = t('Faixa {n}', { n: i + 1 });
        }
        opts2.push({
          label: title,
          sub: t('Embutida no arquivo') + (tr.codec ? ' · ' + tr.codec : ''),
          value: { kind: 'embedded', index: i },
          checked: currentSub.kind === 'embedded' && currentSub.index === i,
        });
      });
    }
    const pref = (settings.subtitleLangs || []).map((x) => x.toLowerCase());
    const sorted = (addonSubs || []).slice().sort((a, b) => {
      const ia = pref.indexOf(String(a.lang).toLowerCase());
      const ib = pref.indexOf(String(b.lang).toLowerCase());
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    sorted.slice(0, 60).forEach((s) =>
      opts2.push({
        label: langName(s.lang),
        sub: s.addon || 'Addon',
        value: { kind: 'addon', sub: s },
        checked: currentSub.kind === 'addon' && currentSub.id === (s.id || s.url),
      })
    );
    if (currentSub.kind === 'addon') {
      opts2.push({ label: '🔄 ' + t('Sincronizar com o filme'), sub: autoSyncedId === currentSub.id ? t('Sincronizada automaticamente') : t('Usa o tempo da legenda que vem dentro do arquivo'), value: { kind: 'autosync' } });
      if (syncedBefore !== null) opts2.push({ label: '↩ ' + t('Desfazer sincronização'), sub: t('Volta ao atraso de antes'), value: { kind: 'undosync' } });
    }
    opts2.push({ label: t('Atraso da legenda: {n}s', { n: renderer.offset().toFixed(1) }), sub: t('Ajustar sincronia'), value: { kind: 'delay' } });
    opts2.push({ label: t('Tamanho: {n}%', { n: store.settings().subtitleSize || 100 }), value: { kind: 'size' } });
    menu(t('Legendas'), opts2, {
      empty: addonSubs === null ? t('Carregando legendas...') : t('Nenhuma legenda.'),
      onPick: (v) => {
        if (v.kind === 'off' || v.kind === 'embedded' || v.kind === 'addon' || v.kind === 'avtext') autoDone.sub = true;
        if (v.kind === 'off') rememberTrack('sub', 'off');
        else if (v.kind === 'addon') rememberTrack('sub', v.sub.lang);
        else if (v.kind === 'embedded') rememberTrack('sub', embedded.subs[v.index] && embedded.subs[v.index].lang);
        else if (v.kind === 'avtext') rememberTrack('sub', avText[v.index] && avText[v.index].language);
        if (v.kind === 'off') {
          disableEmbeddedSubs();
          renderer.clear();
          currentSub = { kind: 'off' };
        } else if (v.kind === 'embedded') selectEmbeddedSub(v.index);
        else if (v.kind === 'avtext') selectAvText(v.index);
        else if (v.kind === 'addon') selectAddonSub(v.sub);
        else if (v.kind === 'delay') delayMenu();
        else if (v.kind === 'autosync') fileSync(false);
        else if (v.kind === 'undosync') undoSync();
        else if (v.kind === 'size') sizeMenu();
      },
    });
  }

  function delayMenu() {
    const vals = [-5, -3, -2, -1, -0.5, -0.25, 0, 0.25, 0.5, 1, 2, 3, 5];
    menu(
      t('Atraso da legenda'),
      vals.map((v) => ({ label: (v > 0 ? '+' : '') + v + 's', sub: v < 0 ? t('Legenda aparece antes') : v > 0 ? t('Legenda aparece depois') : t('Sem ajuste'), value: v, checked: renderer.offset() === v })),
      { onPick: (v) => setSubDelay(v) }
    );
  }

  // ---- Automatic subtitle sync (like Nuvio) ----
  // The TV service reads the timing of every line of the film's own subtitle from the video file's
  // index (MKV), and the add-on subtitle is lined up with it: one shift for the whole film, and a
  // stretch when it was made for another frame rate. Nothing changes unless the match is clear.
  let syncedBefore = null;
  let autoSyncedId = '';
  let timeline = null; // { url, data } for this file
  const LANG3 = { en: 'eng', ar: 'ara', pt: 'por', es: 'spa', fr: 'fre', de: 'ger', it: 'ita', tr: 'tur', ru: 'rus', ja: 'jpn', ko: 'kor', zh: 'chi' };
  const sameLang = (a, b) => {
    const x = String(a || '').toLowerCase().split('-')[0];
    const y = String(b || '').toLowerCase().split('-')[0];
    return !!x && !!y && (x === y || LANG3[x] === y || LANG3[y] === x || (x === 'fre' && y === 'fra') || (x === 'ger' && y === 'deu'));
  };
  function fileTimeline() {
    const urls = [stream && stream.url, mediaUrl].filter((u, i, a) => /^https?:\/\//i.test(u || '') && a.indexOf(u) === i);
    if (!urls.length) return Promise.reject(new Error('no link'));
    if (timeline && urls.indexOf(timeline.url) >= 0) return Promise.resolve(timeline.data);
    const tryAt = (i) =>
      getJSON('http://127.0.0.1:8095/api/subtimeline?url=' + encodeURIComponent(urls[i]), { timeout: 45000, quiet: true }).then((r) => {
        if (r && r.tracks && r.tracks.length) {
          timeline = { url: urls[i], data: r };
          return r;
        }
        if (i + 1 < urls.length) return tryAt(i + 1);
        throw new Error((r && r.error) || 'no timeline');
      });
    return tryAt(0);
  }
  function undoSync() {
    if (syncedBefore === null) return toast(t('Nada para desfazer.'));
    if (currentCues) renderer.set(currentCues);
    const v = setSubDelay(syncedBefore);
    syncedBefore = null;
    autoSyncedId = '';
    toast(t('Atraso da legenda: {n}s', { n: (v > 0 ? '+' : '') + v.toFixed(2) }));
  }
  // quiet: started by the app when a subtitle is loaded (a message only when it worked).
  function fileSync(quiet) {
    if (currentSub.kind !== 'addon' || !currentCues || !currentCues.length) return quiet ? null : toast(t('Ligue uma legenda de addon primeiro.'));
    const mine = currentSub.id;
    const cues = currentCues;
    const lang = ((addonSubs || []).find((x) => (x.id || x.url) === mine) || {}).lang;
    if (!quiet) toast(t('Sincronizando com o filme...'), 3000);
    fileTimeline()
      .then((tl) => {
        if (!alive || currentSub.id !== mine) return;
        // The film's subtitle in the same language first (most alike), then the others.
        const tracks = tl.tracks.slice().sort((a, b) => (sameLang(b.lang, lang) ? 1 : 0) - (sameLang(a.lang, lang) ? 1 : 0) || (a.forced ? 1 : 0) - (b.forced ? 1 : 0));
        let best = null;
        tracks.slice(0, 4).forEach((tr) => {
          if (best) return;
          const r = align(tr.cues, cues);
          if (r && r.score > 0) best = r;
        });
        if (!best) return !quiet && toast(t('Não deu para sincronizar com segurança: a legenda não bate com a do filme. Tente outra legenda.'), 6000);
        syncedBefore = renderer.offset();
        if (best.scale !== 1) renderer.set(rescale(cues, best.scale));
        // Applied, not saved: it is worked out again each time (a delay you set by hand is saved).
        renderer.setOffset(Math.round(best.offset * 100) / 100);
        autoSyncedId = mine;
        const v = renderer.offset();
        if (Math.abs(v) < 0.15 && best.scale === 1) return !quiet && toast(t('A legenda já está sincronizada com o filme.'), 4000);
        toast(t('Legenda sincronizada com o filme: {n}s', { n: (v > 0 ? '+' : '') + v.toFixed(2) }) + (best.scale !== 1 ? ' · ' + t('taxa de quadros corrigida') : ''), 4500);
      })
      .catch((e) => {
        if (quiet || !alive) return;
        const m = String((e && e.message) || '');
        toast(
          /Matroska|no index|index|no text subtitles|no subtitle/i.test(m)
            ? t('Este arquivo não traz legenda própria para comparar. Ajuste o atraso à mão.')
            : /no link/.test(m)
              ? t('A sincronização automática funciona com arquivos tocados por link.')
              : t('Não consegui ler o arquivo agora.'),
          6000
        );
      });
  }

  function sizeMenu() {
    const vals = [70, 85, 100, 115, 130, 150];
    const cur = store.settings().subtitleSize || 100;
    menu(
      t('Tamanho da legenda'),
      vals.map((v) => ({ label: v + '%', value: v, checked: v === cur })),
      {
        onPick: (v) => {
          const next = store.saveSettings({ subtitleSize: v });
          substyle.apply(subsEl, next);
          if (currentSub.kind === 'embedded') substyle.applyNative(mediaId(), next);
        },
      }
    );
  }

  function sourcesMenu() {
    const list = (opts.streams || []).map((s, i) => ({
      label: ((s.name || s.addon || '') + '').replace(/\n/g, ' '),
      sub: ((s.title || s.description || '') + '').replace(/\n/g, ' · '),
      value: i,
      checked: s === stream,
    }));
    menu(t('Fontes'), list, {
      onPick: (i) => {
        const s = opts.streams[i];
        if (!s || s === stream) return;
        if (server.needsServer(s) && !server.isAvailable()) return toast(t('Essa fonte precisa do servidor do PC.'));
        saveProgress();
        pendingStart = videoEl.currentTime * 1000;
        stream = s;
        triedTranscode = false;
        autoDone = { sub: false, audio: false };
        start();
      },
    });
  }

  // Próximo episódio: mantém o mesmo "bingeGroup" (mesma qualidade/fonte) quando possível.
  function playNext() {
    const nv = nextVideo();
    if (!nv) return;
    saveProgress();
    tracker.onStop(frac());
    const group = stream.behaviorHints && stream.behaviorHints.bingeGroup;
    showSpinner(true);
    message(t('Procurando o próximo episódio...'));
    addons.fetchStreams(meta.type, nv.id).then((list) => {
      if (!alive) return;
      const match = group ? list.find((s) => s.behaviorHints && s.behaviorHints.bingeGroup === group) : null;
      if (match && (!server.needsServer(match) || server.isAvailable())) {
        video = nv;
        stream = match;
        opts.streams = list;
        pendingStart = 0;
        triedTranscode = false;
        autoDone = { sub: false, audio: false };
        start();
      } else {
        router.pop();
        openDetails(meta.type, meta.id, { videoId: nv.id, autoStreams: true });
      }
    });
  }

  // ---------- Progresso ----------
  function saveProgress() {
    const d = videoEl.duration;
    if (!(d > 0) || !isFinite(d) || !videoEl.currentTime) return;
    const delta = watchedDelta;
    watchedDelta = 0;
    if (meta.id === 'dev' || isLive) return; // test / live TV: the library is not touched
    watched.record(video.id, videoEl.currentTime / d);
    tracker.onProgress(videoEl.currentTime / d);
    stremio.saveProgress(meta, video.id, videoEl.currentTime * 1000, d * 1000, delta);
  }

  // ---------- Teclas ----------
  function onKey(e) {
    const k = e.keyCode;
    const cur = nav.current();
    if (upNextTimer && (k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE)) {
      upNextStop(true);
      return true;
    }
    if (upNextTimer && cur && upNextBox.contains(cur)) return false; // arrows/OK on the card
    if (postPlayOn) {
      if (k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE) {
        router.pop();
        return true;
      }
      return false; // the cards and Close button take the arrows/OK
    }
    if (k === KEY.CH_UP || k === KEY.YELLOW) {
      nudgeSubs(1);
      return true;
    }
    if (k === KEY.CH_DOWN || k === KEY.BLUE) {
      nudgeSubs(-1);
      return true;
    }
    switch (k) {
      case KEY.PLAY:
        videoEl.play();
        showControls();
        return true;
      case KEY.PAUSE:
        videoEl.pause();
        return true;
      case KEY.PLAYPAUSE:
        togglePlay();
        return true;
      case KEY.STOP:
        close();
        return true;
      case KEY.FF:
        seekBy(1);
        return true;
      case KEY.RW:
        seekBy(-1);
        return true;
      case KEY.BACK:
      case KEY.ESC:
      case KEY.BACKSPACE:
        if (seekTarget !== null) cancelSeek();
        else if (activeSeg && !controlsOn) dismissSkip();
        else if (controlsOn && !videoEl.paused) hideControls();
        else close();
        return true;
    }
    if (!controlsOn && activeSeg) {
      if (k === KEY.ENTER) {
        doSkip();
        return true;
      }
    }
    // Skip button on screen: Up always lands on it (from the hidden controls, the seek bar or the
    // buttons), instead of having to walk right along the button row.
    if (activeSeg && k === KEY.UP && cur !== skipBtn) {
      showControls(skipBtn);
      nav.focus(skipBtn, { noScroll: true });
      return true;
    }
    if (!controlsOn) {
      if (k === KEY.LEFT) seekBy(-1);
      else if (k === KEY.RIGHT) seekBy(1);
      else if (k === KEY.ENTER) togglePlay();
      else if (k === KEY.DOWN) showControls(playBtn);
      else showControls(bar);
      return true;
    }
    scheduleHide();
    if (cur === bar) {
      if (k === KEY.LEFT) {
        seekBy(-1);
        return true;
      }
      if (k === KEY.RIGHT) {
        seekBy(1);
        return true;
      }
      if (k === KEY.UP) {
        hideControls();
        return true;
      }
    }
    return false;
  }

  function close() {
    saveProgress();
    router.pop();
  }

  view = {
    el: el,
    onKey: onKey,
    onShow: () => {
      if (!ticker) {
        start();
        ticker = setInterval(() => {
          if (controlsOn) updateTimes();
          renderer.update(videoEl.currentTime);
          checkSkip();
          updateClock();
          if (!nativeOffDone && !(currentSub.kind === 'embedded' && !currentSub.extracted)) nativeSubsOff();
          if (currentSub.extracted) ensureSegments();
        }, 250);
        saveTimer = setInterval(() => {
          if (!videoEl.paused) saveProgress();
        }, SAVE_MS);
        watchTimer = setInterval(watchdog, 2000);
        // Build de desenvolvimento: estado do buffer a cada 10s no log remoto.
        if (__KAI_DEVLOG__) statusTimer = setInterval(() => !videoEl.paused && diag('status'), 10000);
      }
      showControls(bar);
      if (!lockShown && watchtime.kidsLimitReached()) setTimeout(kidsLock, 300);
    },
    onBack: () => {
      close();
      return true;
    },
    destroy: () => {
      alive = false;
      closeMenus();
      clearInterval(timeTimer);
      // Rate after watching: a film watched to the end (once per film).
      try {
        const d = videoEl.duration;
        if (!opts.isSeries && !isLive && d > 0 && videoEl.currentTime / d >= 0.9) setTimeout(() => askRating(meta), 500);
      } catch (e) {
        /* ignore */
      }
      clearTimeout(sleepTimer);
      clearInterval(statsTimer);
      clearInterval(nowTimer);
      phone.onSeek(null);
      phone.nowPlaying(null);
      clearInterval(ticker);
      clearInterval(saveTimer);
      clearInterval(watchTimer);
      clearInterval(statusTimer);
      clearTimeout(hideTimer);
      clearTimeout(seekCommitTimer);
      disableEmbeddedSubs();
      tracker.stop();
      try {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch (e) {
        /* ignore */
      }
      if (videoEl.isAVPlay) {
        videoEl.destroy();
        document.documentElement.classList.remove('av-playing');
      }
    },
  };
  const baseShow = view.onShow;
  view.onShow = function () {
    baseShow.apply(this, arguments);
    if (lastFail && alive && !openMenus.length) setTimeout(() => lastFail && fail(lastFail.text, lastFail.offer), 300);
  };
  view.onHide = closeMenus;
  return view;
}
