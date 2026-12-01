// Ajustes: conta, servidor do PC, Hero Banner, tema OLED, legendas, addons e depuração.
import * as blocked from '../lib/blocked.js';
import * as watchtime from '../lib/watchtime.js';
import { h, clear, loadVisibleImages } from '../lib/dom.js';
import * as nav from '../lib/nav.js';
import * as extras from '../api/extras.js';
import * as store from '../lib/store.js';
import { log } from '../lib/log.js';
import { deviceInfo } from '../lib/luna.js';
import * as substyle from '../lib/substyle.js';
import * as update from '../api/update.js';
import * as stremio from '../api/stremio.js';
import * as server from '../api/server.js';
import * as addons from '../api/addons.js';
import * as hero from '../api/hero.js';
import { topbar, toast, menu, confirmDialog, refreshProfileChips } from '../ui.js';
import * as router from '../router.js';
import { openLogin } from './login.js';
import { avatar, switchProfile, createProfile, checkPin, pinDialog, showPicker, avatarFiles, avatarUrl, avatarGroups } from './profiles.js';
import { t } from '../lib/i18n.js';
import * as phone from '../lib/phone.js';
import * as backup from '../lib/backup.js';
import * as theme from '../lib/theme.js';
import * as tracker from '../api/tracker.js';
import * as avvideo from '../lib/avvideo.js';
import { isAndroid, isDesktop } from '../lib/platform.js';
import * as skip from '../api/skip.js';
import { openTrackLink } from './trackLink.js';
import { openDeviceLink } from './deviceLink.js';
import * as debrid from '../api/debrid.js';
import * as mediaserver from '../api/mediaserver.js';
import * as homeRows from '../lib/homeRows.js';
import * as mdblistRows from '../api/mdblistRows.js';
import * as badges from '../lib/badges.js';
import * as speedtest from '../lib/speedtest.js';
import { CW_SORTS } from './home.js';
import { promptText } from '../ui.js';
import * as kids from '../lib/kids.js';

// Languages for automatic subtitle and audio picks (codes as add-ons and the TV report them).
const LANGS = [
  ['Árabe', ['ara', 'ar']],
  ['Inglês', ['eng', 'en']],
  ['Francês', ['fre', 'fra', 'fr']],
  ['Espanhol', ['spa', 'es']],
  ['Turco', ['tur', 'tr']],
  ['Persa', ['per', 'fas', 'fa']],
  ['Urdu', ['urd', 'ur']],
  ['Hindi', ['hin', 'hi']],
  ['Russo', ['rus', 'ru']],
  ['Alemão', ['ger', 'deu', 'de']],
  ['Italiano', ['ita', 'it']],
  ['Português', ['por', 'pob', 'pt']],
  ['Japonês', ['jpn', 'ja']],
  ['Coreano', ['kor', 'ko']],
  ['Chinês', ['chi', 'zho', 'zh']],
  ['Indonésio', ['ind', 'id']],
  ['Malaio', ['may', 'msa', 'ms']],
  ['Ucraniano', ['ukr', 'uk']],
  ['Polonês', ['pol', 'pl']],
  ['Holandês', ['dut', 'nld', 'nl']],
  ['Grego', ['gre', 'ell', 'el']],
  ['Sueco', ['swe', 'sv']],
  ['Vietnamita', ['vie', 'vi']],
  ['Tailandês', ['tha', 'th']],
  ['Hebraico', ['heb', 'he']],
  ['Romeno', ['ron', 'rum', 'ro']],
  ['Húngaro', ['hun', 'hu']],
  ['Tcheco', ['ces', 'cze', 'cs']],
  ['Filipino', ['fil', 'tgl', 'tl']],
];
const SUB_LANGS = LANGS.map((l) => ({ label: l[0], value: l[1] })).concat([{ label: 'Nenhum (não ligar sozinho)', value: [] }]);
const AUDIO_LANGS = [{ label: 'Original do arquivo', value: [] }].concat(LANGS.map((l) => ({ label: l[0], value: l[1] })));

// Addons úteis que o app aproveita (Anime Kitsu: catálogos de anime e IDs do calendário/AniSkip).
const RECOMMENDED = [
  { id: 'community.anime.kitsu', name: 'Anime Kitsu', url: 'https://anime-kitsu.strem.fun/manifest.json', desc: 'Catálogos e detalhes de animes (usado pelo calendário)' },
  { id: 'org.stremio.opensubtitlesv3', name: 'OpenSubtitles v3', url: 'https://opensubtitles-v3.strem.io/manifest.json', desc: 'Legendas em português para quase tudo' },
];

// Grid of profile pictures in a modal (the first tile = no picture, the initial letter).
function avatarPicker(current, onPick) {
  const grid = h('div.av-grid', { 'data-scroll-y': '', 'data-pad-y': '120', 'data-group': '' });
  const box = h('div.modal-box.av-box', null, [h('h3', { text: t('Foto do perfil') }), grid]);
  const modal = h('div.modal', null, box);
  document.getElementById('app').appendChild(modal);
  const close = () => {
    nav.popLayer(layer);
    if (modal.parentNode) modal.parentNode.removeChild(modal);
  };
  const pick = (f) => {
    close();
    onPick(f);
  };
  grid.appendChild(h('div.av-tile.none', { focusable: true, cls: current ? '' : 'checked', 'data-autofocus': current ? null : '', onSelect: () => pick('') }, 'Aa'));
  avatarGroups().forEach((g) => {
    grid.appendChild(h('div.av-sec', { text: t(g.label) }));
    g.files.forEach((f) => {
      const im = h('img', { alt: '' });
      im.setAttribute('data-lazy', avatarUrl(f));
      grid.appendChild(h('div.av-tile', { focusable: true, cls: f === current ? 'checked' : '', 'data-autofocus': f === current ? '' : null, onSelect: () => pick(f) }, im));
    });
  });
  const layer = nav.pushLayer(modal, { onBack: () => close() });
  nav.focusFirst(modal);
  loadVisibleImages(modal, 600);
  grid.__onScroll = () => loadVisibleImages(modal, 600);
}

export function SettingsView() {
  const DESK = isDesktop();
  const el = h('div.view');
  const scroller = h('div.scroll-y', { 'data-scroll-y': '' });
  const bar = topbar('settings', router.goTab);
  const body = h('div.settings');
  // Two panes (like Nuvio): the categories stay on the side, the chosen one opens beside them.
  const rail = h('div.set-rail', { 'data-group': '' });
  scroller.appendChild(bar);
  scroller.appendChild(body);
  el.appendChild(scroller);
  el.appendChild(rail);

  let device = '';
  deviceInfo()
    .then((d) => {
      device = [d.modelName, d.firmwareVersion, d.sdkVersion ? 'webOS ' + d.sdkVersion : ''].filter(Boolean).join(' · ');
    })
    .catch(() => {});

  function row(label, sub, value, onSelect, extra) {
    return h('div.set-row', { focusable: true, onSelect: onSelect }, [
      h('div.label', null, [label, sub ? h('small', { text: sub }) : null]),
      extra || h('div.value', { text: value || '' }),
    ]);
  }

  function checkForUpdate() {
    toast(t('Procurando atualização...'));
    update
      .check()
      .then((info) => {
        if (!info) return toast(t('Você já tem a versão mais nova.'));
        confirmDialog(
          t('Atualização disponível ({date}): {msg}', { date: shortDate(info.date), msg: info.message || '' }),
          t('Atualizar agora'),
          () => {
            toast(t('Atualizando... o app vai recarregar.'), 60000);
            update.apply(info).then((ok) => {
              if (!ok) toast(t('A atualização ainda está chegando. Tente de novo em alguns minutos.'), 6000);
            });
          }
        );
      })
      .catch((e) => toast(t('Não foi possível verificar: {msg}', { msg: e.message }), 5000));
  }

  function shortDate(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function installFromUrl(url, name) {
    if (!stremio.isLoggedIn()) return toast(t('Entre na conta primeiro'));
    confirmDialog(t('Instalar {name} na sua conta Stremio?', { name: name }), t('Instalar'), () => {
      toast(t('Instalando...'));
      stremio
        .installAddon(url)
        .then((m) => addons.load(true).then(() => m))
        .then((m) => {
          router.dropTab('home');
          toast(t('{name} instalado na sua conta', { name: m.name || 'Addon' }));
          render();
        })
        .catch((e) => toast(t('Não foi possível instalar: {msg}', { msg: e.message }), 5000));
    });
  }

  function toggle(on) {
    return h('div.toggle', { cls: on ? 'on' : '' }, h('i'));
  }

  let page = 'c-account';
  let focusContent = false; // move the focus into the content after the next render

  function keyInput(title, sub, key, placeholder) {
    const s = store.settings();
    const input = h('input.input', { type: 'text', value: s[key] || '', placeholder: placeholder });
    input.__submit = (v) => {
      const patch = {};
      patch[key] = v.trim();
      store.saveSettings(patch);
      toast(v.trim() ? t('Chave salva') : t('Chave removida'));
      render();
    };
    return h('div.set-row', { focusable: true, onSelect: () => nav.select(input) }, [h('div.label', null, [title, h('small', { text: sub })]), input]);
  }

  // Sub-pages go back to their group; groups go back to the main list.
  const PARENT = { backup: 'c-about', tracking: 'c-integrations', skip: 'c-integrations', debrid: 'c-integrations', servers: 'c-integrations', home: 'c-appearance', badges: 'c-playback', stats: 'c-account', hidden: 'c-account' };
  // Backup: saved on the TV (survives a reinstall) and to the phone with a QR.
  // My stats: watch time this week / month, top genres and titles (this profile).
  function renderStats() {
    pageHeader(t('Minhas estatísticas'));
    const sm = watchtime.summary();
    const hm = (sec) => {
      const m = Math.round(sec / 60);
      return m >= 60 ? t('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }) : t('{m} min', { m: m });
    };
    body.appendChild(row(t('Hoje'), '', hm(sm.today), null));
    body.appendChild(row(t('Últimos 7 dias'), '', hm(sm.week), null));
    body.appendChild(row(t('Este mês'), '', hm(sm.month), null));
    body.appendChild(row(t('Desde o começo'), t('{n} dias com algo assistido', { n: sm.days }), hm(sm.total), null));
    if (sm.genres.length) {
      body.appendChild(h('div.set-section', { text: t('Gêneros que você mais vê') }));
      sm.genres.forEach((g, i) => body.appendChild(row((i + 1) + '. ' + g.k, '', hm(g.v), null)));
    }
    if (sm.titles.length) {
      body.appendChild(h('div.set-section', { text: t('Mais assistidos') }));
      sm.titles.forEach((x, i) => body.appendChild(row((i + 1) + '. ' + (x.o.name || x.k), x.o.type === 'series' ? t('Série') : t('Filme'), hm(x.v), null)));
    }
    if (!sm.total) body.appendChild(h('div.hint', { text: t('Ainda não tem nada aqui: assista algo e volte.') }));
    body.appendChild(
      row(t('Zerar estatísticas'), '', '', () =>
        confirmDialog(t('Apagar as estatísticas deste perfil?'), t('Apagar'), () => {
          watchtime.reset();
          render();
        })
      )
    );
  }

  // Hidden titles: press one to show it again (asks the Kids mode PIN when there is one).
  function renderHidden() {
    pageHeader(t('Títulos escondidos'));
    const l = blocked.list();
    if (!l.length) body.appendChild(h('div.hint', { text: t('Nada escondido. Use o botão Esconder na página de um título.') }));
    l.forEach((x) =>
      body.appendChild(
        row(x.name, x.type === 'series' ? t('Série') : x.type === 'movie' ? t('Filme') : '', t('Mostrar de novo'), () => {
          const pin = store.settings().kidsPin;
          const undo = () => {
            blocked.unblock(x.id);
            router.dropTab('home');
            toast(t('{name} voltou para as listas', { name: x.name }));
            render();
          };
          if (!pin) return undo();
          pinDialog(t('PIN do modo infantil'), (v) => {
            if (v !== pin) return false;
            undo();
            return true;
          }, t('PIN errado'));
        })
      )
    );
  }

  function renderBackup() {
    pageHeader(t('Cópia de segurança'));
    body.appendChild(
      h('div.hint', {
        text: t('Guarda os perfis, as chaves, as fontes, onde você parou na leitura e no áudio, as marcações, as fontes de TV ao vivo e as configurações. Fica numa pasta da TV que a reinstalação não apaga, e uma cópia nova é feita sozinha uma vez por dia.'),
      })
    );
    const lastB = backup.lastAt();
    const saveRow = row('💾 ' + t('Salvar uma cópia agora'), lastB ? t('Última: {date}', { date: new Date(lastB).toLocaleString() }) : t('Ainda não há cópia'), '', () => {
      saveRow.querySelector('.value').textContent = t('Salvando...');
      backup
        .save()
        .then((r) => {
          toast(r.onTv ? t('Cópia salva na TV ({n} itens).', { n: r.count }) : t('Cópia guardada até a TV desligar. Baixe no celular para não perder.'), 6000);
          render();
        })
        .catch(() => {
          toast(t('O serviço da TV não está rodando. Feche o app e abra de novo.'), 6000);
          render();
        });
    });
    body.appendChild(saveRow);
    // Import: a file from the phone or the PC (same Wi-Fi), through the backup page.
    body.appendChild(row('📲 ' + t('Importar do celular ou do PC'), t('Escolha o arquivo stremio7m-backup.json e envie para esta TV'), '', () => importQr()));
    const tvRow = row('↩️ ' + t('Restaurar a cópia da TV'), t('Procurando...'), '', () => {
      backup.onTv().then((b) => {
        if (!b) return toast(t('Não há cópia na TV.'), 5000);
        confirmDialog(t('Restaurar a cópia de {date}? Substitui as configurações desta TV.', { date: new Date(b.at).toLocaleString() }), t('Restaurar'), () => {
          backup.apply(b);
          toast(t('Restaurado. Reiniciando...'));
        });
      });
    });
    body.appendChild(tvRow);
    backup.onTv().then((b) => {
      const sm = tvRow.querySelector('small');
      if (sm) sm.textContent = b ? t('Cópia de {date}', { date: new Date(b.at).toLocaleString() }) : t('Não há cópia na TV.');
    });
    // Is it really in the TV's storage (or only in memory until the TV turns off)?
    const where = h('div.hint');
    body.appendChild(where);
    backup.info().then((i) => {
      if (!i || !i.at) return;
      where.textContent = i.file ? '✅ ' + t('Guardada no armazenamento da TV (não se perde ao reinstalar).') : '⚠️ ' + t('Só na memória até a TV desligar: baixe no celular antes de reinstalar.');
      if (i.prevAt)
        body.insertBefore(
          row('⏮ ' + t('Restaurar a cópia anterior'), t('Cópia de {date}', { date: new Date(i.prevAt).toLocaleString() }), '', () =>
            backup.previousOnTv().then((b) => {
              if (!b) return toast(t('Não há cópia na TV.'), 5000);
              confirmDialog(t('Restaurar a cópia de {date}? Substitui as configurações desta TV.', { date: new Date(b.at).toLocaleString() }), t('Restaurar'), () => {
                backup.apply(b);
                toast(t('Restaurado. Reiniciando...'));
              });
            })
          ),
          where
        );
    });
    // The phone: download the file, or send one back.
    const box = h('div.set-row.phone-remote', { focusable: true }, h('div.phone-sub', { text: t('Carregando...') }));
    body.appendChild(box);
    phone.info().then((i) => {
      clear(box);
      const url = phone.backupUrl(i);
      if (!url) return box.appendChild(h('div.phone-sub', { text: t('O serviço da TV não está rodando. Feche o app e abra de novo.') }));
      box.appendChild(h('img.phone-qr', { src: phone.qrImage(url, 300), alt: '' }));
      box.appendChild(
        h('div.phone-text', null, [
          h('div.phone-title', { text: t('No celular') }),
          h('div.phone-sub', { text: t('Aponte a câmera: baixe a cópia para o celular, ou mande uma de volta para esta TV.') }),
          h('div.phone-url', { text: 'http://' + i.ip + ':' + i.port + '/backup' }),
          h('div.phone-sub', { text: t('PIN: {pin}', { pin: i.pin }) }),
        ])
      );
    });
  }

  function importQr() {
    phone.info().then((i) => {
      const url = phone.backupUrl(i);
      if (!url) return toast(t('O serviço da TV não está rodando. Feche o app e abra de novo.'), 5000);
      const close = h('div.btn.primary', { focusable: true, 'data-autofocus': '', text: t('Fechar'), onSelect: () => done() });
      const box = h('div.modal-box.center.qr-modal', null, [
        h('h3', { text: t('Importar do celular ou do PC') }),
        h('img.phone-qr', { src: phone.qrImage(url, 320), alt: '' }),
        h('div.modal-text', { text: t('1. Celular: aponte a câmera. PC: abra {url} e digite o PIN {pin}.', { url: 'http://' + i.ip + ':' + i.port + '/backup', pin: i.pin }) }),
        h('div.modal-text', { text: t('2. Em "Devolver uma cópia", escolha o arquivo stremio7m-backup.json (o maior) e toque em Enviar.') }),
        h('div.modal-text', { text: t('3. Aqui na TV, confirme Restaurar.') }),
        h('div.modal-actions', null, close),
      ]);
      const modal = h('div.modal', null, box);
      document.getElementById('app').appendChild(modal);
      const layer = nav.pushLayer(modal, { onBack: () => done() });
      nav.focusFirst(modal);
      function done() {
        nav.popLayer(layer);
        if (modal.parentNode) modal.parentNode.removeChild(modal);
      }
    });
  }

  function openPage(name, focus) {
    page = name;
    if (DESK && name.indexOf('c-') === 0) {
      const g = DGROUPS.find((x) => x.id === sub);
      if (!g || g.src !== name) sub = (DGROUPS.find((x) => x.src === name) || DGROUPS[0]).id;
    }
    focusContent = focus !== false;
    render();
    scroller.scrollTop = 0;
  }
  function goMain() {
    openPage(PARENT[page] || page);
  }

  function pageHeader(title) {
    if (PARENT[page]) body.appendChild(row('‹ ' + t('Voltar'), '', '', () => goMain()));
    body.appendChild(h('div.set-title', { text: title }));
  }

  // QR that opens the key setup page on the phone (keys travel over the home Wi-Fi to this TV only).
  function phoneSetupBox() {
    const box = h('div.set-row.phone-remote', { focusable: true }, h('div.phone-sub', { text: t('Carregando...') }));
    phone.info().then((i) => {
      clear(box);
      const url = phone.setupUrl(i);
      if (!url) {
        box.appendChild(h('div.phone-sub', { text: t('O serviço da TV não está rodando. Feche o app e abra de novo.') }));
        return;
      }
      box.appendChild(h('img.phone-qr', { src: phone.qrImage(url, 300), alt: '' }));
      box.appendChild(
        h('div.phone-text', null, [
          h('div.phone-title', { text: t('Coloque as chaves pelo celular') }),
          h('div.phone-sub', { text: t('Aponte a câmera para o código, cole as chaves e toque em Enviar. Elas ficam só nesta TV.') }),
          h('div.phone-url', { text: 'http://' + i.ip + ':' + i.port + '/setup' }),
          h('div.phone-sub', { text: t('PIN: {pin}', { pin: i.pin }) }),
        ])
      );
    });
    return box;
  }

  // One service's key from the phone: a QR that opens the setup page on just that service.
  function keyQr(key, name) {
    phone.info().then((i) => {
      const url = phone.setupUrl(i);
      if (!url) return toast(t('O serviço da TV não está rodando. Feche o app e abra de novo.'), 5000);
      const close = h('div.btn.primary', { focusable: true, 'data-autofocus': '', text: t('Fechar'), onSelect: () => done() });
      const box = h('div.modal-box.center.qr-modal', null, [
        h('h3', { text: name }),
        h('img.phone-qr', { src: phone.qrImage(url + '&only=' + key, 320), alt: '' }),
        h('div.modal-text', { text: t('Aponte a câmera: abra a página da chave, copie, cole e envie.') }),
        h('div.modal-actions', null, close),
      ]);
      const modal = h('div.modal', null, box);
      document.getElementById('app').appendChild(modal);
      const layer = nav.pushLayer(modal, { onBack: () => done() });
      nav.focusFirst(modal);
      // Closes by itself once the key arrives.
      const watch = setInterval(() => (store.settings()[key] || '').trim() && done(), 1500);
      function done() {
        clearInterval(watch);
        nav.popLayer(layer);
        if (modal.parentNode) modal.parentNode.removeChild(modal);
        render();
      }
    });
  }
  function phoneKeyRow(key, name) {
    return row('📱 ' + t('{name} pelo celular', { name: name }), t('QR que abre direto a página da chave'), '', () => keyQr(key, name));
  }

  function accountCard(p) {
    const name = p === 'trakt' ? 'Trakt' : 'Simkl';
    const acc = tracker.account(p);
    const on = tracker.isConnected(p);
    const state = on ? (acc && acc.user ? t('Conectado: {user}', { user: acc.user }) : t('Conectado')) : tracker.needsReconnect(p) ? t('Reconectar') : t('Desconectado');
    const sub = p === 'trakt' ? t('Sincroniza assistidos, progresso e Continuar assistindo com o Trakt') : t('Sincroniza assistidos e progresso com o Simkl');
    const card = row(name, sub, state, () => {
      if (on) {
        menu(name, [{ label: t('Sincronizar agora'), value: 'sync' }, { label: t('Desconectar'), value: 'off' }], {
          onPick: (v) => {
            if (v === 'sync') {
              toast(t('Sincronizando...'));
              tracker.syncNow().then(() => {
                router.dropTab('home');
                toast(t('Sincronizado'));
              });
            } else {
              tracker.disconnect(p);
              toast(t('{name} desconectado', { name: name }));
              render();
            }
          },
        });
        return;
      }
      if (!tracker.hasKeys(p)) return toast(t('Primeiro coloque as chaves pelo celular: aponte a câmera para o QR desta página.'), 6000);
      openTrackLink(p, () => render());
    });
    card.classList.add('acct-card', 'acct-' + p);
    if (on) card.classList.add('acct-on');
    return card;
  }

  function renderTracking(s) {
    pageHeader(t('Rastreamento (Trakt e Simkl)'));
    body.appendChild(h('div.set-section', { text: t('Contas conectadas') }));
    tracker.PROVIDERS.forEach((p) => body.appendChild(accountCard(p)));
    if (!tracker.hasKeys('trakt') || !tracker.hasKeys('simkl')) {
      body.appendChild(h('div.set-section', { text: t('Chaves pelo celular') }));
      body.appendChild(phoneSetupBox());
    }
    // With the app's own keys in the build, linking is just "scan and sign in"; own keys stay optional.
    const builtIn = tracker.hasBuiltInKeys('trakt') && tracker.hasBuiltInKeys('simkl');
    if (builtIn) body.appendChild(h('div.set-section', { text: t('Chaves próprias (opcional)') }));
    body.appendChild(keyInput(t('Trakt Client ID'), t('Crie um app grátis em trakt.tv/oauth/applications (Redirect: urn:ietf:wg:oauth:2.0:oob)'), 'traktClientId', 'Client ID'));
    body.appendChild(keyInput(t('Trakt Client Secret'), t('Opcional: só apps antigos do Trakt têm'), 'traktClientSecret', 'Client Secret'));
    body.appendChild(keyInput(t('Simkl Client ID'), t('Crie um app grátis em simkl.com/settings/developer'), 'simklClientId', 'Client ID'));

    body.appendChild(h('div.set-section', { text: t('Fontes') }));
    const SRC = [
      { id: 'both', label: t('Trakt e Simkl') },
      { id: 'trakt', label: 'Trakt' },
      { id: 'simkl', label: 'Simkl' },
    ];
    const srcRow = (title, sub, key) => {
      const cur = SRC.find((x) => x.id === s[key]) || SRC[0];
      body.appendChild(
        row(title, sub, cur.label, () =>
          menu(title, SRC.map((x) => ({ label: x.label, value: x.id, checked: x.id === cur.id })), {
            onPick: (v) => {
              const patch = {};
              patch[key] = v;
              store.saveSettings(patch);
              render();
            },
          })
        )
      );
    };
    srcRow(t('Fonte da biblioteca'), t('De onde vêm os assistidos e o Continuar assistindo'), 'librarySource');
    srcRow(t('Fonte do progresso'), t('Para onde o progresso de reprodução é enviado'), 'progressSource');

    body.appendChild(h('div.set-section', { text: t('Recursos do Trakt') }));
    body.appendChild(
      row(t('Sincronizar agora'), t('Atualiza assistidos e Continuar assistindo'), '', () => {
        if (!tracker.connected().length) return toast(t('Conecte uma conta primeiro'));
        toast(t('Sincronizando...'));
        tracker.syncNow().then(() => {
          router.dropTab('home');
          toast(t('Sincronizado'));
        });
      })
    );
  }

  function renderSkip(s) {
    pageHeader(t('Pular trechos'));
    const flip = (title, sub, on, apply) =>
      body.appendChild(
        row(title, sub, '', () => {
          apply(!on);
          render();
        }, toggle(on))
      );
    const skipOn = s.skipMode !== 'off';
    flip(t('Pular abertura'), t('IntroDB (séries e filmes) — introdb.app'), skipOn, (v) => store.saveSettings({ skipMode: v ? (s.skipAuto === false ? 'prompt' : 'auto') : 'off' }));
    if (skipOn) {
      flip(t('Pular automaticamente'), t('Desligado: mostra o botão "Pular"'), s.skipMode === 'auto', (v) => store.saveSettings({ skipMode: v ? 'auto' : 'prompt', skipAuto: v }));
    }
    body.appendChild(h('div.set-section', { text: t('Animes') }));
    flip(t('Anime Skip'), t('Anime-Skip (anime-skip.com) e AniSkip: abertura e encerramento de animes'), s.animeSkip !== false, (v) => store.saveSettings({ animeSkip: v }));
    body.appendChild(keyInput(t('AnimeSkip Client ID'), t('Sua chave do anime-skip.com (fica só nesta TV)'), 'animeSkipClientId', 'Client ID'));
    body.appendChild(phoneKeyRow('animeSkipClientId', 'Anime-Skip'));
    flip(t('Marcar episódios filler'), t('animefillerlist.com e MyAnimeList: marca filler e misto na lista de episódios'), s.animeFiller !== false, (v) => store.saveSettings({ animeFiller: v }));
    if (s.animeFiller !== false)
      flip(t('Esconder e pular filler'), t('Tira os episódios só de filler da lista e pula eles no próximo episódio'), s.hideFiller === true, (v) => store.saveSettings({ hideFiller: v }));
    body.appendChild(h('div.set-section', { text: t('Diagnóstico') }));
    const testRow = row(t('Testar o pulo de abertura'), t('Pede ao IntroDB a abertura de WandaVision T1E1 e diz por qual caminho funcionou'), '', () => {
      const v = testRow.querySelector('.value');
      v.textContent = t('Testando...');
      skip.selfTest().then((how) => {
        const msg = {
          direct: t('Funciona (direto)'),
          tv: t('Funciona (pelo serviço da TV)'),
          pc: t('Funciona (pelo servidor do PC)'),
          none: t('Não funciona: o serviço da TV não respondeu. Feche o app e abra de novo pelo TizenBrew.'),
        }[how];
        v.textContent = how === 'none' ? '✕' : '✓';
        toast(msg, 8000);
      });
    });
    body.appendChild(testRow);
  }

  function renderDebrid(s) {
    pageHeader(t('Debrid'));
    body.appendChild(h('div.hint', { style: { padding: '0 4px 14px' }, text: t('Toca fontes torrent pela sua conta debrid, sem o servidor do PC. Cada um usa a própria chave, que fica só nesta TV.') }));
    const act = debrid.active();
    const anyKey = debrid.PROVIDERS.some((p) => (s[p.key] || '').trim());
    body.appendChild(
      row(t('Usar debrid'), anyKey ? (act ? t('Usando {name}', { name: act.name }) : t('Desligado')) : t('Preencha uma chave abaixo'), '', () => {
        store.saveSettings({ debridEnabled: s.debridEnabled === false });
        render();
      }, toggle(anyKey && s.debridEnabled !== false))
    );
    const cur = debrid.PROVIDERS.find((p) => p.id === s.debridProvider) || debrid.PROVIDERS[0];
    body.appendChild(
      row(t('Serviço preferido'), t('Usado quando há mais de uma chave'), cur.name, () =>
        menu(t('Serviço preferido'), debrid.PROVIDERS.map((p) => ({ label: p.name, value: p.id, checked: p.id === cur.id })), {
          onPick: (v) => {
            store.saveSettings({ debridProvider: v });
            render();
          },
        })
      )
    );
    body.appendChild(h('div.set-section', { text: t('Entrar com QR (sem chave)') }));
    debrid.PROVIDERS.filter((p) => debrid.canSignIn(p.id)).forEach((p) =>
      body.appendChild(
        row(t('Entrar no {name}', { name: p.name }), t('Aponte o celular para o QR e entre na sua conta'), (s[p.key] || '').trim() ? t('Conectado') : '', () =>
          openDeviceLink(debrid.signInFlow(p.id), () => render())
        )
      )
    );
    body.appendChild(h('div.set-section', { text: t('Ou cole a chave') }));
    debrid.PROVIDERS.forEach((p) => {
      body.appendChild(keyInput(p.name, t('Sua chave de API em {site}', { site: p.site }), p.key, 'API key'));
      if (!debrid.canSignIn(p.id)) body.appendChild(phoneKeyRow(p.key, p.name));
      if ((s[p.key] || '').trim())
        body.appendChild(
          row(t('Testar {name}', { name: p.name }), '', '', () => {
            toast(t('Testando...'));
            debrid
              .testKey(p.id, s[p.key].trim())
              .then((who) => toast(t('{name} OK: {user}', { name: p.name, user: who }), 5000))
              .catch((e) => toast(t('{name} recusou a chave: {msg}', { name: p.name, msg: e.message }), 6000));
          })
        );
    });
  }

  function renderHomePage(s) {
    pageHeader(t('Tela inicial'));
    const LAYOUTS = [
      { id: 'collections', label: 'Coleções (Kaptain)' },
      { id: 'both', label: 'Coleções e addons' },
      { id: 'addons', label: 'Só os catálogos dos addons' },
    ];
    const lay = LAYOUTS.find((x) => x.id === (s.homeLayout || 'collections')) || LAYOUTS[0];
    body.appendChild(
      row(t('Conteúdo da tela inicial'), t('Coleções prontas (filmes, séries, atores, estúdios...) ou os catálogos dos seus addons'), t(lay.label), () =>
        menu(t('Conteúdo da tela inicial'), LAYOUTS.map((x) => ({ label: t(x.label), value: x.id, checked: x.id === lay.id })), {
          onPick: (v) => {
            store.saveSettings({ homeLayout: v });
            router.dropTab('home');
            render();
          },
        })
      )
    );
    const cur = CW_SORTS.find((x) => x.id === s.cwSort) || CW_SORTS[0];
    body.appendChild(
      row(t('Ordem do Continuar assistindo'), '', t(cur.label), () =>
        menu(t('Ordem do Continuar assistindo'), CW_SORTS.map((x) => ({ label: t(x.label), value: x.id, checked: x.id === cur.id })), {
          onPick: (v) => {
            store.saveSettings({ cwSort: v });
            router.dropTab('home');
            render();
          },
        })
      )
    );

    // ---- MDBList lists as rows ----
    body.appendChild(h('div.set-section', { text: t('Listas do MDBList') }));
    if (!mdblistRows.hasKey()) {
      body.appendChild(h('div.hint', { style: { padding: '0 4px 10px' }, text: t('Coloque sua chave MDBList em Ajustes → Metadados extras para usar listas.') }));
    } else {
      const saveRows = (list) => {
        mdblistRows.setRows(list);
        router.dropTab('home');
        render();
      };
      body.appendChild(
        row(t('Minhas listas'), t('Escolha quais das suas listas aparecem na tela inicial'), '', () => {
          toast(t('Carregando...'));
          mdblistRows
            .myLists()
            .then((lists) => {
              const chosen = mdblistRows.rows();
              menu(t('Minhas listas'), lists.map((l) => ({ label: l.name, sub: t('{n} títulos', { n: l.items }), value: l, checked: chosen.some((c) => c.id === l.id) })), {
                empty: t('Você ainda não tem listas no MDBList.'),
                onPick: (l) => {
                  const cur2 = mdblistRows.rows();
                  const on = cur2.some((c) => c.id === l.id);
                  saveRows(on ? cur2.filter((c) => c.id !== l.id) : cur2.concat([{ id: l.id, name: l.name }]));
                },
              });
            })
            .catch((e) => toast(t('Erro: {msg}', { msg: e.message }), 5000));
        })
      );
      body.appendChild(
        row(t('Adicionar lista pública'), t('Ex.: usuario/nome-da-lista ou o link do mdblist.com'), '', () =>
          promptText(t('Adicionar lista pública'), '', 'user/list', (text) =>
            mdblistRows
              .findList(text)
              .then((l) => {
                const cur2 = mdblistRows.rows();
                if (!cur2.some((c) => c.id === l.id)) saveRows(cur2.concat([l]));
                toast(t('Lista "{name}" adicionada', { name: l.name }));
              })
              .catch(() => toast(t('Lista não encontrada'), 5000))
          )
        )
      );
    }

    // ---- Rows: order and hidden ----
    body.appendChild(h('div.set-section', { text: t('Fileiras') }));
    body.appendChild(h('div.hint', { style: { padding: '0 4px 10px' }, text: t('OK numa fileira: subir, descer ou esconder.') }));
    const wl = tracker.watchlistEntry();
    const all = (wl ? [wl] : []).concat(addons.boardCatalogs(), mdblistRows.boardEntries());
    homeRows.sort(all).forEach((e) => {
      const hidden = homeRows.isHidden(e);
      const name = e.catalog.name || e.catalog.id;
      const kind = e.fetch ? '' : ({ movie: t('Filmes'), series: t('Séries'), anime: t('Animes') }[e.catalog.type] || e.catalog.type) + ' · ';
      body.appendChild(
        row((hidden ? '⊘ ' : '') + name, kind + (e.addon.manifest.name || ''), hidden ? t('Escondida') : t('Visível'), () =>
          menu(name, [
            { label: '▲ ' + t('Subir'), value: -1 },
            { label: '▼ ' + t('Descer'), value: 1 },
            { label: hidden ? t('Mostrar') : t('Esconder'), value: 0 },
          ], {
            onPick: (v) => {
              if (v === 0) homeRows.toggleHidden(e);
              else homeRows.move(all, e, v);
              router.dropTab('home');
              render();
            },
          })
        )
      );
    });
    body.appendChild(
      row(t('Restaurar ordem padrão'), '', '', () => {
        homeRows.reset();
        router.dropTab('home');
        toast(t('Ordem padrão restaurada'));
        render();
      })
    );
  }

  function renderBadges(s) {
    pageHeader(t('Selos das fontes'));
    const cur = badges.streamBadgeSettings();
    badges.KINDS.forEach((k) =>
      body.appendChild(
        row(t(k.label), '', '', () => {
          badges.setBadge(k.id, !cur[k.id]);
          render();
        }, toggle(cur[k.id]))
      )
    );
  }

  // Draft for the media server login (the password is never saved).
  const msDraft = { providerId: 'jellyfin', address: '', user: '', pass: '' };

  function draftInput(title, sub, field, placeholder, type) {
    const input = h('input.input', { type: type || 'text', value: msDraft[field], placeholder: placeholder });
    input.__submit = (v) => {
      msDraft[field] = v.trim();
      render();
    };
    return h('div.set-row', { focusable: true, onSelect: () => nav.select(input) }, [h('div.label', null, [title, sub ? h('small', { text: sub }) : null]), input]);
  }

  function renderServers(s) {
    pageHeader(t('Servidores de mídia (Jellyfin e Emby)'));
    body.appendChild(h('div.hint', { style: { padding: '0 4px 14px' }, text: t('Os filmes e séries do seu servidor aparecem como fonte, junto com os addons.') }));
    const c = mediaserver.connection();
    if (c) {
      const kindName = (mediaserver.KINDS.find((k) => k.id === c.providerId) || {}).name || '';
      const card = row(c.name, kindName + ' · ' + c.address, t('Conectado: {user}', { user: c.user }), () =>
        menu(c.name, [{ label: t('Desconectar'), value: 'off' }], {
          onPick: () => {
            mediaserver.disconnect();
            router.dropTab('home');
            toast(t('{name} desconectado', { name: c.name }));
            render();
          },
        })
      );
      card.classList.add('acct-card');
      if (s.mediaServerEnabled !== false) card.classList.add('acct-on');
      body.appendChild(card);
      body.appendChild(
        row(t('Mostrar como fonte'), t('Lista os arquivos do servidor nas fontes'), '', () => {
          store.saveSettings({ mediaServerEnabled: s.mediaServerEnabled === false });
          render();
        }, toggle(s.mediaServerEnabled !== false))
      );
      return;
    }
    const kind = mediaserver.KINDS.find((k) => k.id === msDraft.providerId) || mediaserver.KINDS[0];
    body.appendChild(
      row(t('Tipo de servidor'), '', kind.name, () =>
        menu(t('Tipo de servidor'), mediaserver.KINDS.map((k) => ({ label: k.name, value: k.id, checked: k.id === kind.id })), {
          onPick: (v) => {
            msDraft.providerId = v;
            render();
          },
        })
      )
    );
    body.appendChild(draftInput(t('Endereço do servidor'), t('Ex.: 192.168.0.20:8096'), 'address', 'http://IP:8096'));
    if (kind.id === 'jellyfin')
      body.appendChild(
        row('⚡ ' + t('Entrar com Quick Connect'), t('Sem senha: aprove um código no Jellyfin do celular'), '', () => {
          if (!msDraft.address) return toast(t('Preencha o endereço do servidor primeiro'));
          openDeviceLink(mediaserver.quickConnectFlow(msDraft.address), () => {
            router.dropTab('home');
            render();
          });
        })
      );
    body.appendChild(draftInput(t('Usuário'), '', 'user', t('Usuário')));
    body.appendChild(draftInput(t('Senha'), t('Usada só para entrar; não fica salva'), 'pass', '••••', 'password'));
    body.appendChild(
      row(t('Conectar'), '', '', () => {
        if (!msDraft.address || !msDraft.user) return toast(t('Preencha o endereço e o usuário'));
        toast(t('Conectando...'));
        mediaserver
          .connect(msDraft.providerId, msDraft.address, msDraft.user, msDraft.pass)
          .then((conn) => {
            msDraft.pass = '';
            router.dropTab('home');
            toast(t('Conectado a {name}', { name: conn.name }));
            render();
          })
          .catch((e) => toast(t('Não foi possível conectar: {msg}', { msg: e.message }), 6000));
      })
    );
  }

  const GROUPS = [
    { id: 'c-account', icon: '👤', label: 'Conta e perfis', sub: 'Idioma, perfis, conta Stremio, controle pelo celular' },
    { id: 'c-playback', icon: '▶', label: 'Reprodução', sub: 'Servidor do PC, player, próximo episódio, selos das fontes' },
    { id: 'c-subs', icon: '💬', label: 'Legendas e áudio', sub: 'Idiomas, SubDL, aparência da legenda' },
    { id: 'c-appearance', icon: '🎨', label: 'Aparência', sub: 'Tema, tela inicial, modo ambiente, proteção de tela' },
    { id: 'c-integrations', icon: '🔗', label: 'Integrações', sub: 'Trakt, Simkl, pular trechos, debrid, Jellyfin, chaves, addons' },
    { id: 'c-about', icon: 'ⓘ', label: 'Sobre', sub: 'Atualizações, teste de internet, log' },
  ];

  // PC app: the six TV categories split into smaller pages, one topic each (like the Apple TV /
  // Harbor settings). Each takes some sections of a TV category (`src`); '' = the rows before its
  // first section, 'LANG' = the language section. Everything else (rows, actions) is the TV's own.
  const SVG = (d) => '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const DGROUPS = [
    { id: 'd-account', src: 'c-account', sections: ['Conta Stremio', 'Controle pelo celular'], label: 'Conta', icon: SVG('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>') },
    { id: 'd-profiles', src: 'c-account', sections: ['Perfil'], label: 'Perfis', icon: SVG('<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 3.5a4 4 0 0 1 0 8"/><path d="M22 21a7 7 0 0 0-4-6.3"/>') },
    { id: 'd-kids', src: 'c-account', sections: ['Modo infantil'], label: 'Modo infantil', icon: SVG('<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01M15 9h.01"/>') },
    { id: 'd-language', src: 'c-account', sections: ['LANG'], label: 'Idioma', icon: SVG('<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15 15 0 0 1 0 20a15 15 0 0 1 0-20"/>') },
    { id: 'd-look', src: 'c-appearance', sections: ['Cores e formas', 'Tamanho e brilho'], label: 'Aparência', icon: SVG('<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 10c0-4.4-4.5-8-10-8z"/>') },
    { id: 'd-home', src: 'c-appearance', sections: ['Tela inicial', ''], label: 'Tela inicial', icon: SVG('<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>') },
    { id: 'd-player', src: 'c-playback', sections: ['Player'], label: 'Reprodução', icon: SVG('<circle cx="12" cy="12" r="10"/><path d="M10 8l6 4-6 4z"/>') },
    { id: 'd-subs', src: 'c-subs', sections: ['Legendas e áudio', 'Aparência da legenda'], label: 'Legendas e áudio', icon: SVG('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h4M14 15h3M7 11h2M12 11h5"/>') },
    { id: 'd-server', src: 'c-playback', sections: ['Servidor de streaming (PC)'], label: 'Servidor de streaming', icon: SVG('<rect x="3" y="3" width="18" height="8" rx="2"/><rect x="3" y="13" width="18" height="8" rx="2"/><path d="M7 7h.01M7 17h.01"/>') },
    { id: 'd-services', src: 'c-integrations', sections: ['Integrações', 'Chaves pelo celular'], label: 'Serviços conectados', icon: SVG('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>') },
    { id: 'd-addons', src: 'c-integrations', sections: ['Addons', 'Metadados extras (opcional)'], label: 'Addons e metadados', icon: SVG('<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>') },
    { id: 'd-perf', src: 'c-appearance', sections: ['Desempenho'], label: 'Desempenho', icon: SVG('<path d="M12 14l4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/>') },
    { id: 'd-about', src: 'c-about', sections: ['', 'Sobre e depuração', 'Atualizações'], label: 'Sobre', icon: SVG('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>') },
  ];
  let sub = DESK ? 'd-account' : '';

  // PC app: keep only the chosen page's sections of the TV category just drawn.
  function trimToSub() {
    if (!DESK || page.indexOf('c-') !== 0) return;
    const g = DGROUPS.find((x) => x.id === sub && x.src === page);
    if (!g) return;
    const want = g.sections.map((k) => (k === '' ? '' : k === 'LANG' ? 'Language / اللغة' : t(k)));
    let cur = '';
    Array.prototype.slice.call(body.children).forEach((n) => {
      if (n.classList.contains('set-title')) {
        n.textContent = t(g.label);
        return;
      }
      if (n.classList.contains('set-section')) cur = n.textContent;
      if (want.indexOf(cur) < 0) body.removeChild(n);
      // A section named like the page (or the only one) needs no header of its own.
      else if (n.classList.contains('set-section') && (cur === t(g.label) || want.length === 1)) body.removeChild(n);
    });
  }

  // The rail is built once; a render only moves the "active" mark. Rebuilding it removed the
  // item that had the focus, so the remote seemed stuck.
  let railTimer = null;
  const railItems = (DESK ? DGROUPS : GROUPS).map((g) => {
    const el = h(
      'div.rail-item',
      {
        focusable: true,
        onSelect: () => {
          clearTimeout(railTimer);
          if (DESK) sub = g.id;
          openPage(DESK ? g.src : g.id, true);
        },
        // Resting on a category shows it; passing over quickly does nothing (keeps the TV fast).
        onFocus: () => {
          clearTimeout(railTimer);
          railTimer = setTimeout(() => {
            if (nav.current() !== el) return;
            if (DESK) {
              if (g.id === sub && g.src === (PARENT[page] || page)) return;
              sub = g.id;
              openPage(g.src, false);
            } else if (g.id !== (PARENT[page] || page)) openPage(g.id, false);
          }, 350);
        },
      },
      DESK
        ? [h('span.rail-ico', { html: g.icon }), h('span.rail-text', { text: t(g.label) })]
        : [h('span.rail-ico', { text: g.icon }), h('span.rail-text', null, [t(g.label), h('small', { text: t(g.sub) })])]
    );
    el.__group = g.id;
    rail.appendChild(el);
    return el;
  });

  function renderRail() {
    const current = PARENT[page] || page;
    railItems.forEach((el) => {
      const on = DESK ? el.__group === sub && current === (DGROUPS.find((x) => x.id === sub) || {}).src : el.__group === current;
      el.classList.toggle('active', on);
      if (on) rail.__last = el; // coming back to the rail lands on the open category
    });
  }

  function render() {
    const s = store.settings();
    const keep = nav.current();
    const keepIndex = keep && body.contains(keep) ? Array.prototype.indexOf.call(body.querySelectorAll('.set-row'), keep) : -1;
    const wantFocus = focusContent;
    focusContent = false;
    theme.applyLook(s);
    clear(body);
    renderRail();
    const placeFocus = () => {
      trimToSub();
      const rows = body.querySelectorAll('.set-row');
      if (keepIndex >= 0 && rows[keepIndex]) nav.focus(rows[keepIndex]);
      else if (wantFocus && rows[0]) nav.focus(rows[PARENT[page] ? 1 : 0] || rows[0]);
    };
    if (page.indexOf('c-') !== 0) {
      if (page === 'tracking') renderTracking(s);
      else if (page === 'debrid') renderDebrid(s);
      else if (page === 'servers') renderServers(s);
      else if (page === 'home') renderHomePage(s);
      else if (page === 'badges') renderBadges(s);
      else if (page === 'backup') renderBackup();
      else if (page === 'stats') renderStats();
      else if (page === 'hidden') renderHidden();
      else renderSkip(s);
      placeFocus();
      return;
    }

    const GROUP = GROUPS.find((g) => g.id === page);
    pageHeader(t(GROUP.label));
    // Shared by the subtitle and player groups.
    const choose = (title, sub, list, key, value, label) =>
      body.appendChild(
        row(title, sub, t(String(label)), () =>
          menu(title, list.map((x) => ({ label: t(String(x.label)), value: x.id, checked: x.id === value })), {
            onPick: (v) => {
              const patch = {};
              patch[key] = v;
              store.saveSettings(patch);
              render();
            },
          })
        )
      );

    if (page === 'c-account') {
      // ---- Idioma do app (vale para a TV inteira; o nome fica bilíngue para quem não lê o atual) ----
      const LANGS = [
        { id: 'auto', label: t('Automático (idioma da TV)') },
        { id: 'ar', label: 'العربية (Arabic)' },
        { id: 'en', label: 'English' },
        { id: 'es', label: 'Español (Spanish)' },
        { id: 'fr', label: 'Français (French)' },
        { id: 'de', label: 'Deutsch (German)' },
        { id: 'it', label: 'Italiano (Italian)' },
        { id: 'pt', label: 'Português (Portuguese)' },
        { id: 'tr', label: 'Türkçe (Turkish)' },
        { id: 'ru', label: 'Русский (Russian)' },
        { id: 'ja', label: '日本語 (Japanese)' },
        { id: 'ko', label: '한국어 (Korean)' },
        { id: 'pl', label: 'Polski (Polish)' },
        { id: 'nl', label: 'Nederlands (Dutch)' },
        { id: 'sv', label: 'Svenska (Swedish)' },
        { id: 'el', label: 'Ελληνικά (Greek)' },
        { id: 'cs', label: 'Čeština (Czech)' },
        { id: 'hu', label: 'Magyar (Hungarian)' },
        { id: 'ro', label: 'Română (Romanian)' },
        { id: 'uk', label: 'Українська (Ukrainian)' },
      ];
      body.appendChild(h('div.set-section', { text: 'Language / اللغة' }));
      body.appendChild(
        row('Language / اللغة', '', (LANGS.find((l) => l.id === s.language) || LANGS[0]).label, () =>
          menu('Language / اللغة', LANGS.map((l) => ({ label: l.label, value: l.id, checked: l.id === s.language })), {
            onPick: (v) => {
              if (v === s.language) return;
              store.saveSettings({ language: v });
              window.location.reload(); // recarrega para todas as telas mudarem de idioma
            },
          })
        )
      );

      // ---- Modo infantil (vale para a TV inteira; PIN opcional para desligar) ----
      body.appendChild(h('div.set-section', { text: t('Modo infantil') }));
      const askKidsPin = (ok) => {
        const pin = store.settings().kidsPin;
        if (!pin) return ok();
        pinDialog(t('PIN do modo infantil'), (v) => {
          if (v !== pin) return false;
          ok();
          return true;
        }, t('PIN errado'));
      };
      body.appendChild(
        row(
          t('Modo infantil'),
          t('O app mostra só desenhos e títulos para família; mangás, quadrinhos, livros e TV ao vivo somem'),
          '',
          () => {
            if (s.kidsMode === true) {
              askKidsPin(() => {
                store.saveSettings({ kidsMode: false });
                window.location.reload();
              });
              return;
            }
            confirmDialog(t('Ligar o modo infantil? O app vai recarregar.'), t('Ligar'), () => {
              store.saveSettings({ kidsMode: true });
              window.location.reload();
            });
          },
          toggle(s.kidsMode === true)
        )
      );
      body.appendChild(
        row(t('PIN do modo infantil'), s.kidsPin ? t('Pede o PIN para desligar o modo infantil') : t('Sem PIN: qualquer um desliga'), s.kidsPin ? '🔒 ' + t('Ligado') : t('Desligado'), () => {
          const setNew = () =>
            pinDialog(t('Novo PIN (4 a 8 números)'), (pin) => {
              if (!/^\d{4,8}$/.test(pin)) return false;
              store.saveSettings({ kidsPin: pin });
              toast(t('PIN salvo'));
              render();
              return true;
            }, t('Use de 4 a 8 números.'));
          if (!s.kidsPin) return setNew();
          menu(t('PIN do modo infantil'), [{ label: t('Trocar o PIN'), value: 'change' }, { label: t('Tirar o PIN'), value: 'off' }], {
            onPick: (v) =>
              askKidsPin(() => {
                if (v === 'change') return setNew();
                store.saveSettings({ kidsPin: '' });
                toast(t('PIN removido'));
                render();
              }),
          });
        })
      );
      const LIMITS = [0, 30, 60, 90, 120, 180];
      const lim = +s.kidsLimitMin || 0;
      body.appendChild(
        row(
          t('Tempo por dia'),
          lim ? t('Usado hoje: {n} min. Depois pede o PIN (+30 min).', { n: watchtime.kidsUsedMin() }) : t('Limite diário de tela no modo infantil'),
          lim ? t('{n} min', { n: lim }) : t('Sem limite'),
          () => {
            if (!s.kidsPin) return toast(t('Coloque um PIN do modo infantil primeiro.'), 4000);
            askKidsPin(() =>
              menu(t('Tempo por dia'), LIMITS.map((n) => ({ label: n ? t('{n} min', { n: n }) : t('Sem limite'), value: n, checked: n === lim })), {
                onPick: (v) => {
                  store.saveSettings({ kidsLimitMin: v });
                  render();
                },
              })
            );
          }
        )
      );
      body.appendChild(
        row(t('Botão Esconder nos títulos'), t('Mostra o botão 🚫 Esconder na página de cada título (pede confirmação)'), '', () => {
          store.saveSettings({ hideButton: store.settings().hideButton !== true });
          render();
        }, toggle(s.hideButton === true))
      );
      body.appendChild(row(t('Títulos escondidos'), t('Os que você escondeu pelo botão Esconder'), String(blocked.list().length), () => openPage('hidden')));
      const AGE_OPTS = [7, 10, 13];
      body.appendChild(
        row(t('Idade máxima'), t('Usa a classificação etária do TMDB (precisa da chave TMDB)'), t('Até {n} anos', { n: kids.maxAge() }), () =>
          menu(t('Idade máxima'), AGE_OPTS.map((n) => ({ label: t('Até {n} anos', { n: n }), value: n, checked: n === kids.maxAge() })), {
            onPick: (v) => {
              const apply = () => {
                store.saveSettings({ kidsMaxAge: v });
                render();
              };
              if (s.kidsMode === true) askKidsPin(apply);
              else apply();
            },
          })
        )
      );

      // ---- Perfil (cada perfil tem sua conta Stremio, histórico e preferências) ----
      const prof = store.activeProfile();
      const allProfiles = store.profiles();
      body.appendChild(h('div.set-section', { text: t('Perfil') }));
      const nameInput = h('input.input', { type: 'text', value: prof.name });
      nameInput.__submit = (v) => {
        const name = v.trim();
        if (!name) return;
        store.updateProfile(prof.id, { name: name });
        refreshProfileChips();
        toast(t('Nome do perfil salvo'));
        render();
      };
      body.appendChild(
        h('div.set-row', { focusable: true, onSelect: () => nav.select(nameInput) }, [
          h('div.label', null, [avatar(prof, 'small'), ' ' + t('Nome do perfil'), h('small', { text: t('Este perfil usa a conta Stremio abaixo') })]),
          nameInput,
        ])
      );
      body.appendChild(
        row(t('Foto do perfil'), t('{n} imagens para escolher', { n: avatarFiles().length }), '', () =>
          avatarPicker(prof.avatar, (file) => {
            store.updateProfile(prof.id, { avatar: file || '' });
            refreshProfileChips();
            render();
          }),
          avatar(prof, 'small')
        )
      );
      body.appendChild(
        row(t('Cor do perfil'), '', '', () =>
          menu(
            t('Cor do perfil'),
            store.COLORS.map((c, i) => ({ label: [t('Roxo'), t('Rosa'), t('Verde-água'), t('Laranja'), t('Azul'), t('Vermelho'), t('Verde'), t('Cinza')][i], value: c, checked: c === prof.color })),
            {
              onPick: (c) => {
                store.updateProfile(prof.id, { color: c });
                refreshProfileChips();
                render();
              },
            }
          ),
          h('div.avatar.small', { style: { backgroundColor: prof.color }, text: ' ' })
        )
      );
      if (allProfiles.length > 1) {
        body.appendChild(
          row(t('Trocar de perfil'), t('{n} perfis nesta TV', { n: allProfiles.length }), '', () =>
            menu(
              t('Trocar de perfil'),
              allProfiles.map((p) => ({ label: p.name, value: p.id, checked: p.id === prof.id })),
              { onPick: (id) => id !== prof.id && switchProfile(id) }
            )
          )
        );
      }
      // PIN lock: asked when opening or switching to this profile.
      body.appendChild(
        row(t('Trancar com PIN'), prof.pin ? t('Pede o PIN para abrir este perfil') : t('Ex.: só os pais abrem este perfil'), prof.pin ? '🔒 ' + t('Ligado') : t('Desligado'), () => {
          const setNew = () =>
            pinDialog(t('Novo PIN (4 a 8 números)'), (pin) => {
              if (!/^\d{4,8}$/.test(pin)) return false;
              store.updateProfile(prof.id, { pin: pin });
              toast(t('PIN salvo'));
              render();
              return true;
            }, t('Use de 4 a 8 números.'));
          if (!prof.pin) return setNew();
          menu(t('Trancar com PIN'), [{ label: t('Trocar o PIN'), value: 'change' }, { label: t('Tirar o PIN'), value: 'off' }], {
            onPick: (v) =>
              checkPin(prof, () => {
                if (v === 'change') return setNew();
                store.updateProfile(prof.id, { pin: '' });
                toast(t('PIN removido'));
                render();
              }),
          });
        })
      );
      // Perfil infantil
      body.appendChild(
        row(
          t('Perfil infantil'),
          t('Destaca o perfil para crianças e família'),
          prof.isKids ? '🧒 ' + t('Ligado') : t('Desligado'),
          () => {
            store.updateProfile(prof.id, { isKids: !prof.isKids });
            render();
          }
        )
      );
      body.appendChild(row(t('Minhas estatísticas'), t('Quanto você assistiu, gêneros e títulos favoritos'), '', () => openPage('stats')));
      body.appendChild(row(t('Adicionar perfil'), t('Para outra pessoa, com outra conta Stremio'), '', () => createProfile()));
      if (allProfiles.length > 1) {
        body.appendChild(
          row(t('Copiar ajustes de outro perfil'), t('Legendas, aparência, tela inicial e coleções (a conta não é copiada)'), '', () =>
            menu(t('Copiar ajustes de'), allProfiles.filter((p) => p.id !== prof.id).map((p) => ({ label: p.name, value: p.id })), {
              onPick: (id) => {
                const from = allProfiles.find((p) => p.id === id);
                confirmDialog(t('Trocar os ajustes de "{to}" pelos de "{from}"?', { to: prof.name, from: from.name }), t('Copiar'), () => {
                  store.copySettingsFrom(id);
                  theme.apply(store.settings().themePicked ? store.settings().theme : 'graphite');
                  document.body.classList.toggle('oled', !!store.settings().oled);
                  router.dropTab('home');
                  toast(t('Ajustes copiados de {name}', { name: from.name }));
                  render();
                });
              },
            })
          )
        );
      }
      body.appendChild(
        row(t('Perguntar "Quem está assistindo?" ao abrir'), t('Mostra a tela de escolher ou criar perfil ao abrir o app'), '', () => {
          store.saveSettings({ askProfile: store.settings().askProfile === false });
          render();
        }, toggle(s.askProfile !== false))
      );
      body.appendChild(
        row(t('Escolher perfil agora'), t('Abre a tela "Quem está assistindo?"'), '', () => {
          showPicker(() => render());
        })
      );
      if (allProfiles.length > 1) {
        body.appendChild(
          row(t('Apagar este perfil'), t('Remove deste aparelho a conta e as preferências do perfil (a conta Stremio continua existindo)'), '', () =>
            confirmDialog(t('Apagar o perfil "{name}" desta TV?', { name: prof.name }), t('Apagar'), () => {
              store.removeProfile(prof.id);
              switchProfile(store.activeProfile().id);
            })
          )
        );
      }

      body.appendChild(h('div.set-section', { text: t('Conta Stremio') }));
      if (stremio.isLoggedIn()) {
        const u = stremio.user();
        body.appendChild(row(t('Conectado'), t('Addons e biblioteca sincronizados com a conta'), (u && u.email) || t('conta Stremio'), null));
        body.appendChild(
          row(t('Atualizar addons e biblioteca'), t('Busca de novo a lista de addons instalados'), '', () => {
            Promise.all([addons.load(true), stremio.getLibrary()])
              .then(() => {
                toast(t('Atualizado'));
                router.dropTab('home');
              })
              .catch((e) => toast(t('Erro: {msg}', { msg: e.message })));
          })
        );
        body.appendChild(
          row(t('Sair da conta'), '', '', () =>
            confirmDialog(t('Sair da conta Stremio?'), t('Sair'), () => {
              stremio.logout();
              addons.load(true).then(() => {
                router.dropTab('home');
                render();
              });
            })
          )
        );
      } else {
        body.appendChild(
          row(t('Entrar na conta'), t('Traz seus addons (Torrentio, debrid...) e a biblioteca'), '', () =>
            openLogin(() => {
              Promise.all([stremio.refreshUser().catch(() => {}), addons.load(true), stremio.getLibrary()]).then(() => {
                router.dropTab('home');
                render();
              });
            })
          )
        );
      }

      // ---- Phone remote: QR code that opens the remote page with the PIN already filled in ----
      body.appendChild(h('div.set-section', { text: t('Controle pelo celular') }));
      const phoneBox = h('div.set-row.phone-remote', { focusable: true }, h('div.phone-sub', { text: t('Carregando...') }));
      body.appendChild(phoneBox);
      phone.info().then((i) => {
        clear(phoneBox);
        if (!i) {
          phoneBox.appendChild(h('div.phone-sub', { text: t('O controle pelo celular não está rodando. Feche o app e abra de novo pelo TizenBrew.') }));
          return;
        }
        phoneBox.appendChild(h('img.phone-qr', { src: phone.qrImage(i.url, 300), alt: '' }));
        phoneBox.appendChild(
          h('div.phone-text', null, [
            h('div.phone-title', { text: t('Aponte a câmera do celular para o código') }),
            h('div.phone-sub', { text: t('Ou abra no navegador do celular (mesmo Wi-Fi):') }),
            h('div.phone-url', { text: 'http://' + i.ip + ':' + i.port }),
            h('div.phone-sub', { text: t('PIN: {pin}', { pin: i.pin }) }),
          ])
        );
      });

    }

    if (page === 'c-appearance') {
      body.appendChild(
        row(t('Perguntar se quer continuar'), t('Ao abrir o app, um cartão no canto pergunta se quer voltar ao último título (some em 12 s)'), '', () => {
          store.saveSettings({ resumePrompt: store.settings().resumePrompt === false });
          render();
        }, toggle(s.resumePrompt !== false))
      );
      body.appendChild(h('div.set-section', { text: t('Tamanho e brilho') }));
      const SCALES = [85, 90, 100, 110, 120].map((n) => ({ id: n, label: n + '%' }));
      const scCur = SCALES.find((x) => x.id === (+s.uiScale || 100)) || SCALES[2];
      body.appendChild(
        row(t('Tamanho da interface'), t('Menor cabe mais coisas na tela; maior fica mais fácil de ler'), scCur.label, () =>
          menu(t('Tamanho da interface'), SCALES.map((x) => ({ label: x.label, value: x.id, checked: x.id === scCur.id })), {
            onPick: (v) => {
              store.saveSettings({ uiScale: v });
              theme.applyLook(store.settings());
              render();
            },
          })
        )
      );
      body.appendChild(
        row(t('Brilho nos pôsteres'), t('Um brilho com as cores do pôster em volta do título escolhido'), '', () => {
          store.saveSettings({ posterGlow: store.settings().posterGlow !== true });
          theme.applyLook(store.settings());
          render();
        }, toggle(s.posterGlow === true))
      );
      body.appendChild(h('div.set-section', { text: t('Cores e formas') }));
      // The two main looks: navy blue (the default) and pure black.
      const bgNow = s.bgStyle || (s.oled ? 'oled' : 'default');
      const looks = [
        { id: 'navy', label: t('Azul-marinho (principal)'), sub: t('Fundo azul-escuro com destaques azuis') },
        { id: 'black', label: t('Preto'), sub: t('Fundo preto puro, bom para telas OLED') },
      ];
      const lookNow = (!s.themePicked || s.theme === 'graphite') && bgNow === 'oled' ? 'black' : (!s.themePicked || s.theme === 'graphite') && bgNow === 'default' ? 'navy' : '';
      body.appendChild(
        row(t('Tema'), t('Azul-marinho ou preto'), lookNow ? (looks.find((x) => x.id === lookNow) || {}).label : t('Personalizado'), () =>
          menu(t('Tema'), looks.map((x) => ({ label: x.label, sub: x.sub, value: x.id, checked: x.id === lookNow })), {
            onPick: (v) => {
              store.saveSettings({ theme: 'graphite', themePicked: false, bgStyle: v === 'black' ? 'oled' : 'default', oled: v === 'black' });
              theme.apply('graphite');
              theme.applyLook(store.settings());
              render();
            },
          })
        )
      );
      const curTheme = theme.THEMES.find((x) => x.id === (s.themePicked ? s.theme : 'graphite')) || theme.THEMES[0];
      body.appendChild(
        row(t('Cor do app'), t('Cor de destaque de botões, foco e barras'), t(curTheme.label), () =>
          menu(
            t('Cor do app'),
            theme.themesHere().map((x) => ({ label: (x.grad ? '◐ ' : '● ') + t(x.label), value: x.id, checked: x.id === curTheme.id })),
            {
              onPick: (v) => {
                store.saveSettings({ theme: v, themePicked: true });
                theme.apply(v);
                render();
              },
            }
          ),
          h('div.swatch', { style: { backgroundColor: curTheme.main } })
        )
      );
      const lookChoose = (title, sub, list, key, dflt) => {
        const cur = list.find((x) => x.id === s[key]) || list.find((x) => x.id === dflt);
        choose(title, sub, list, key, cur.id, cur.label);
      };
      const bg = s.bgStyle || (s.oled ? 'oled' : 'default');
      body.appendChild(
        row(t('Fundo'), t('Escuro, preto puro ou com brilho da cor'), t((theme.BACKGROUNDS.find((x) => x.id === bg) || theme.BACKGROUNDS[0]).label), () =>
          menu(t('Fundo'), theme.BACKGROUNDS.map((x) => ({ label: t(x.label), value: x.id, checked: x.id === bg })), {
            onPick: (v) => {
              store.saveSettings({ bgStyle: v, oled: v === 'oled' });
              render();
            },
          })
        )
      );
      lookChoose(t('Formato dos cartões'), t('Cantos dos pôsteres e botões'), theme.SHAPES, 'cardShape', 'rounded');
      lookChoose(t('Tamanho dos pôsteres'), t('Mais pôsteres por linha ou pôsteres maiores'), theme.SIZES, 'cardSize', 'medium');
      lookChoose(t('Estilo do foco'), t('Como o item selecionado aparece'), theme.FOCUS, 'focusStyle', 'glow');
      lookChoose(t('Fonte do app'), t('Letra dos menus e textos'), theme.FONTS, 'appFont', 'samsung');

      body.appendChild(h('div.set-section', { text: t('Tela inicial') }));
      const heroName = t((hero.SOURCES.find((x) => x.id === s.heroSource) || hero.SOURCES[0]).name);
      body.appendChild(
        row(t('Hero Banner'), t('Destaques no topo da tela inicial'), heroName, () =>
          menu(
            t('Fonte do Hero Banner'),
            hero.SOURCES.map((x) => ({ label: t(x.name), value: x.id, checked: x.id === s.heroSource })),
            {
              onPick: (v) => {
                store.saveSettings({ heroSource: v });
                router.dropTab('home');
                render();
              },
            }
          )
        )
      );
      body.appendChild(
        row(t('Modo ambiente'), t('O trailer toca sem som atrás do Hero Banner (mais pesado na TV)'), '', () => {
          store.saveSettings({ ambientMode: !store.settings().ambientMode });
          router.dropTab('home');
          render();
        }, toggle(!!s.ambientMode))
      );
      body.appendChild(
        row(t('Região'), t('Para "Disponível em" (serviços de streaming) nos detalhes'), extras.region(), () =>
          menu(t('Região'), extras.REGIONS.map((r) => ({ label: r, value: r, checked: r === extras.region() })), {
            onPick: (r) => {
              store.saveSettings({ region: r });
              render();
            },
          })
        )
      );
      body.appendChild(
        row(t('Formato da hora'), t('Relógio e "Termina às" no vídeo'), s.clock24 === true ? t('24 horas') : t('12 horas (AM/PM)'), () => {
          store.saveSettings({ clock24: !(store.settings().clock24 === true) });
          render();
        })
      );
      body.appendChild(
        row(t('Aba Animes'), t('Temporada, estúdios e gêneros de anime (AniList)'), '', () => {
          store.saveSettings({ animeTab: store.settings().animeTab === false });
          window.location.reload(); // the top bar of every tab changes
        }, toggle(s.animeTab !== false))
      );
      body.appendChild(row(t('Fileiras e Continuar assistindo'), t('Ordem das fileiras, listas do MDBList e Continuar assistindo'), '›', () => openPage('home')));
      body.appendChild(
        row(t('Buscas recentes'), t('Mostra as últimas buscas na tela de busca'), '', () => {
          store.saveSettings({ searchHistory: store.settings().searchHistory === false });
          render();
        }, toggle(s.searchHistory !== false))
      );
      body.appendChild(
        row(t('Sem spoilers'), t('Desfoca a imagem e o resumo dos episódios que você ainda não viu'), '', () => {
          store.saveSettings({ spoilerBlur: store.settings().spoilerBlur === false });
          render();
        }, toggle(s.spoilerBlur !== false))
      );
      body.appendChild(
        row(t('Sons da interface'), t('Um som curto ao mover e ao apertar OK'), '', () => {
          store.saveSettings({ uiSounds: store.settings().uiSounds === false });
          render();
        }, toggle(s.uiSounds !== false))
      );
      const SS = [0, 5, 10, 15, 30].map((m) => ({ id: m, label: m ? t('Depois de {n} min', { n: m }) : t('Desligada') }));
      const ssCur = SS.find((x) => x.id === (+s.screensaver || 0)) || SS[0];
      body.appendChild(
        row(t('Proteção de tela'), t('Fundos de filmes e o relógio quando a TV fica parada'), ssCur.label, () =>
          menu(t('Proteção de tela'), SS.map((x) => ({ label: x.label, value: x.id, checked: x.id === ssCur.id })), {
            onPick: (v) => {
              store.saveSettings({ screensaver: v });
              render();
            },
          })
        )
      );
      body.appendChild(
        row(t('Proteção contra burn-in (OLED)'), t('Tela preta pura com relógio móvel após 90s pausado para proteger painéis OLED'), '', () => {
          store.saveSettings({ oledProtection: !store.settings().oledProtection });
          render();
        }, toggle(!!s.oledProtection))
      );

      body.appendChild(h('div.set-section', { text: t('Desempenho') }));
      body.appendChild(
        row(t('Modo desempenho'), t('Mais rápido na TV: sem animações, sem Novos episódios e sem sincronizar em segundo plano'), '', () => {
          const on = store.settings().perfMode === false;
          store.saveSettings({ perfMode: on });
          document.body.classList.toggle('perf', on);
          router.dropTab('home'); // rebuilt with or without the extras
          render();
        }, toggle(store.settings().perfMode !== false))
      );
      body.appendChild(
        row(t('Rolagem animada'), t('Mais bonita, porém mais pesada na TV'), '', () => {
          const on = !store.settings().smoothScroll;
          store.saveSettings({ smoothScroll: on });
          nav.setSmooth(on);
          render();
        }, toggle(s.smoothScroll))
      );
    }

    if (page === 'c-subs') {
      body.appendChild(h('div.set-section', { text: t('Legendas e áudio') }));
      body.appendChild(
        row(t('Lembrar por série'), t('A legenda e o áudio que você escolher valem para os outros episódios'), '', () => {
          store.saveSettings({ rememberTracks: store.settings().rememberTracks === false });
          render();
        }, toggle(s.rememberTracks !== false))
      );
      body.appendChild(keyInput(t('Chave SubDL'), t('Legendas em árabe do subdl.com (crie a chave grátis em subdl.com/panel/api)'), 'subdlKey', 'API key'));
      body.appendChild(phoneKeyRow('subdlKey', 'SubDL'));
      const subName = (SUB_LANGS.find((x) => JSON.stringify(x.value) === JSON.stringify(s.subtitleLangs)) || { label: (s.subtitleLangs || []).join(', ') }).label;
      body.appendChild(
        row(t('Idioma da legenda'), t('Escolhida sozinha ao abrir o vídeo'), t(subName), () =>
          menu(t('Idioma da legenda'), SUB_LANGS.map((x) => ({ label: t(x.label), value: x.value, checked: x.label === subName })), {
            onPick: (v) => {
              store.saveSettings({ subtitleLangs: v });
              render();
            },
          })
        )
      );
      body.appendChild(
        row(t('Ligar legenda automaticamente'), t('Se o áudio não estiver no seu idioma'), '', () => {
          store.saveSettings({ subtitlesAuto: !store.settings().subtitlesAuto });
          render();
        }, toggle(s.subtitlesAuto))
      );
      const audName = (AUDIO_LANGS.find((x) => JSON.stringify(x.value) === JSON.stringify(s.audioLangs)) || AUDIO_LANGS[0]).label;
      body.appendChild(
        row(t('Áudio preferido'), isDesktop() || (avvideo.available() && s.playerEngine !== 'html5') ? t('Escolhido sozinho ao abrir o vídeo') : t('Precisa do servidor do PC para ler as faixas'), t(audName), () =>
          menu(t('Áudio preferido'), AUDIO_LANGS.map((x) => ({ label: t(x.label), value: x.value, checked: x.label === audName })), {
            onPick: (v) => {
              store.saveSettings({ audioLangs: v });
              render();
            },
          })
        )
      );

      // ---- Aparência da legenda (padrão Kai: Nata Sans, negrito, contorno fino + sombra) ----
      body.appendChild(h('div.set-section', { text: t('Aparência da legenda') }));
      const preview = h('div.subs', null, h('span', { html: t('Oi. Meu nome é Peter Parker.') + '\n<i>' + t('Você não lembra de mim...') + '</i>' }));
      substyle.apply(preview, s);
      body.appendChild(h('div.sub-preview', null, preview));
      const lb = substyle.labels(s);
      choose(t('Fonte'), t('Vale para legendas de addons (OpenSubtitles etc.)'), substyle.FONTS, 'subtitleFont', s.subtitleFont, lb.font);
      choose(t('Estilo'), t('Contorno, sombra ou caixa de fundo'), substyle.STYLES, 'subtitleStyle', s.subtitleStyle, lb.style);
      choose(t('Cor do texto'), '', substyle.COLORS, 'subtitleColor', s.subtitleColor, lb.color);
      choose(
        t('Tamanho'),
        '',
        substyle.SIZES.map((v) => ({ id: v, label: v + '%' })),
        'subtitleSize',
        s.subtitleSize || 100,
        (s.subtitleSize || 100) + '%'
      );
      choose(t('Posição'), t('Distância da borda de baixo'), substyle.POSITIONS, 'subtitlePosition', s.subtitlePosition, lb.position);
      body.appendChild(
        row(t('Negrito'), t('O Kai usa negrito'), '', () => {
          store.saveSettings({ subtitleBold: store.settings().subtitleBold === false });
          render();
        }, toggle(s.subtitleBold !== false))
      );
      body.appendChild(
        h('div.hint', { style: { padding: '6px 4px 0' }, text: t('Legendas embutidas no arquivo são desenhadas pela própria TV: só cor, tamanho, posição e caixa se aplicam a elas.') })
      );

    }

    if (page === 'c-playback') {
      body.appendChild(h('div.set-section', { text: t('Player') }));
      body.appendChild(
        row(t('Escolha inteligente'), t('Assistir já toca a melhor fonte; o botão Fontes mostra a lista'), '', () => {
          store.saveSettings({ smartChoice: store.settings().smartChoice === false });
          render();
        }, toggle(s.smartChoice !== false))
      );
      body.appendChild(
        row(t('Próximo episódio automático'), t('Contagem regressiva nos créditos e toca o próximo'), '', () => {
          store.saveSettings({ autoNext: store.settings().autoNext === false });
          render();
        }, toggle(s.autoNext !== false))
      );
      if (s.autoNext !== false) {
        const UN = [5, 10, 15, 20].map((n) => ({ id: n, label: t('{n} segundos', { n: n }) }));
        const unCur = UN.find((x) => x.id === (+s.upNextSeconds || 10)) || UN[1];
        choose(t('Contagem regressiva'), t('Quanto tempo o aviso do próximo episódio espera'), UN, 'upNextSeconds', unCur.id, unCur.label);
      }
      // On the PC the player is always mpv (audio and subtitle tracks switch there too).
      if (isDesktop()) body.appendChild(row(t('Player de vídeo'), t('No PC o vídeo toca no mpv: troca de áudio e legendas embutidas funcionam'), 'mpv', null));
      // Android TV has no Samsung player: the browser's is the only one there.
      else if (!isAndroid())
        choose(
          t('Player de vídeo'),
          t('O player da Samsung troca a faixa de áudio; o do navegador é o antigo'),
          [
            { id: 'auto', label: avvideo.available() ? t('Samsung (AVPlay)') : t('Samsung (AVPlay) · indisponível nesta TV') },
            { id: 'html5', label: t('Navegador (HTML5)') },
          ],
          'playerEngine',
          s.playerEngine === 'html5' ? 'html5' : 'auto',
          s.playerEngine === 'html5' ? t('Navegador (HTML5)') : avvideo.available() ? t('Samsung (AVPlay)') : t('Samsung (AVPlay) · indisponível nesta TV')
        );
      // Tells the user plainly when the Samsung player could not be loaded (audio can't switch then).
      if (s.playerEngine !== 'html5' && !avvideo.available() && !isAndroid() && !isDesktop())
        body.appendChild(
          h('div.hint.warn-hint', {
            text: t('O player da Samsung (AVPlay) não carregou nesta TV, então o app usa o do navegador e não consegue trocar o áudio. Feche o app e abra de novo pelo TizenBrew; se continuar, avise.'),
          })
        );

      body.appendChild(
        row(t('Pedir nota no fim do filme'), t('Uma nota de 1 a 10 (vai também para o Trakt/Simkl)'), '', () => {
          store.saveSettings({ askRating: store.settings().askRating === false });
          render();
        }, toggle(s.askRating !== false))
      );
      body.appendChild(
        row(t('Dublagem árabe primeiro'), t('Fontes dubladas ou com áudio em árabe sobem na lista e na escolha inteligente'), '', () => {
          store.saveSettings({ preferArabicDub: store.settings().preferArabicDub !== true });
          render();
        }, toggle(s.preferArabicDub === true))
      );
      body.appendChild(
        row(t('Trocar de fonte sozinho'), t('Se a fonte escolhida não tocar, tenta as próximas da lista'), '', () => {
          store.saveSettings({ autoFallback: store.settings().autoFallback !== true });
          render();
        }, toggle(s.autoFallback === true))
      );
      const STEPS = [1, 3, 5, 10].map((n) => ({ id: n, label: t('{n} segundos', { n: n }) }));
      const stCur = STEPS.find((x) => x.id === (+s.seekStep || 10)) || STEPS[3];
      choose(t('Passo ao avançar e voltar'), t('Quanto cada toque nas setas pula; segurar a tecla acelera'), STEPS, 'seekStep', stCur.id, stCur.label);
      const NIGHT = [
        { id: 'off', label: t('Desligado') },
        { id: 'dim', label: t('Escurecer') },
        { id: 'warm', label: t('Luz quente') },
        { id: 'both', label: t('Quente e escuro') },
      ];
      const nCur = NIGHT.find((x) => x.id === (s.nightFilter || 'off')) || NIGHT[0];
      choose(t('Filtro noturno'), t('Uma camada escura ou quente por cima do vídeo, para assistir à noite'), NIGHT, 'nightFilter', nCur.id, nCur.label);
      if (nCur.id !== 'off') {
        const NS = [15, 30, 45, 60].map((n) => ({ id: n, label: n + '%' }));
        const nsCur = NS.find((x) => x.id === (+s.nightStrength || 30)) || NS[1];
        choose(t('Força do filtro'), '', NS, 'nightStrength', nsCur.id, nsCur.label);
      }
      body.appendChild(
        row(t('Sugestões no fim'), t('Ao terminar um filme, mostra "Mais como este"'), '', () => {
          store.saveSettings({ postPlay: store.settings().postPlay === false });
          render();
        }, toggle(s.postPlay !== false))
      );
      body.appendChild(
        row(t('Próximo filme da saga'), t('Nos créditos, oferece o filme seguinte da coleção (com chave TMDB)'), '', () => {
          store.saveSettings({ nextInSaga: store.settings().nextInSaga === false });
          render();
        }, toggle(s.nextInSaga !== false))
      );
      body.appendChild(
        row(t('Aviso de idade'), t('No começo do filme: a classificação e o porquê (com o guia dos pais ligado)'), '', () => {
          store.saveSettings({ ageNotice: store.settings().ageNotice === false });
          render();
        }, toggle(s.ageNotice !== false))
      );
      body.appendChild(
        row(t('Selos das fontes'), t('Qualidade, HDR, áudio, idioma, tamanho...'), '', () => openPage('badges'))
      );

    }

    if (page === 'c-playback') {
      body.appendChild(h('div.set-section', { text: t('Servidor de streaming (PC)') }));
      const st = server.lastStatus();
      const stText = !s.serverUrl ? t('não configurado') : st.ok && st.url === server.baseUrl() ? t('conectado ✓') : t('sem resposta');
      const urlInput = h('input.input', { type: 'text', value: s.serverUrl || '', placeholder: 'ex.: 192.168.0.10' });
      urlInput.__submit = (v) => {
        store.saveSettings({ serverUrl: v.trim() });
        server.check().then((r) => {
          toast(r.ok ? t('Servidor conectado') : t('Servidor não respondeu em {url}', { url: server.baseUrl() }));
          render();
        });
      };
      body.appendChild(
        h('div.set-row', { focusable: true, onSelect: () => nav.select(urlInput) }, [
          h('div.label', null, [t('Endereço do PC'), h('small', { text: t('Rode o stremio-service no PC (porta 11470). Status: {s}', { s: stText }) })]),
          urlInput,
        ])
      );
      body.appendChild(
        row(t('Procurar na rede'), t('Varre a rede local atrás do servidor'), '', () => {
          toast(t('Procurando servidor na rede...'), 20000);
          server
            .scan()
            .then((ip) => {
              if (!ip) return toast(t('Nenhum servidor encontrado. Ele está aberto no PC?'));
              store.saveSettings({ serverUrl: ip });
              return server.check().then(() => {
                toast(t('Servidor encontrado em {ip}', { ip: ip }));
                render();
              });
            })
            .catch((e) => toast(t('Falha na busca: {msg}', { msg: e.message })));
        })
      );
      body.appendChild(
        row(t('Testar conexão'), '', '', () =>
          server.check().then((r) => {
            toast(r.ok ? t('Servidor OK') + (r.version ? ' (v' + r.version + ')' : '') : t('Sem resposta de {url}', { url: server.baseUrl() || '-' }));
            render();
          })
        )
      );

    }

    if (page === 'c-integrations') {
      body.appendChild(h('div.set-section', { text: t('Chaves pelo celular') }));
      body.appendChild(phoneSetupBox());
      body.appendChild(h('div.set-section', { text: t('Integrações') }));
      body.appendChild(
        row(t('Rastreamento (Trakt e Simkl)'), t('Contas, fontes e recursos do Trakt'), tracker.connected().length ? t('Conectado') : t('Desconectado'), () => openPage('tracking'))
      );
      body.appendChild(
        row(t('Pular trechos'), t('Abertura, recapitulação e encerramento'), s.skipMode === 'off' ? t('Desligado') : t('Ligado'), () => openPage('skip'))
      );

      body.appendChild(
        row(t('Debrid'), 'Real-Debrid · TorBox · Premiumize', debrid.active() ? debrid.active().name : t('Desligado'), () => openPage('debrid'))
      );
      body.appendChild(
        row(t('Servidores de mídia (Jellyfin e Emby)'), t('Seu próprio servidor como fonte'), mediaserver.enabled() ? mediaserver.connection().name : t('Desconectado'), () => openPage('servers'))
      );

      // ---- Metadados (opcional, como no Kai) ----
      body.appendChild(h('div.set-section', { text: t('Metadados extras (opcional)') }));
      const keyRow = (title, sub, key, placeholder) => {
        const input = h('input.input', { type: 'text', value: s[key] || '', placeholder: placeholder });
        input.__submit = (v) => {
          const patch = {};
          patch[key] = v.trim();
          store.saveSettings(patch);
          toast(v.trim() ? t('Chave salva') : t('Chave removida'));
          render();
        };
        body.appendChild(
          h('div.set-row', { focusable: true, onSelect: () => nav.select(input) }, [
            h('div.label', null, [title, h('small', { text: sub })]),
            input,
          ])
        );
      };
      keyRow(t('Chave TMDB'), t('Descrições em árabe, perfis de atores, calendário de filmes, logos e elenco com fotos (grátis em themoviedb.org)'), 'tmdbKey', 'API key (v3)');
      body.appendChild(phoneKeyRow('tmdbKey', 'TMDB'));
      keyRow(t('Chave MDBList'), t('Notas do Rotten Tomatoes, Metacritic, Trakt e Letterboxd (grátis em mdblist.com)'), 'mdblistKey', 'API key');
      body.appendChild(phoneKeyRow('mdblistKey', 'MDBList'));
      keyRow(t('Chave RPDB'), t('Pôsteres com as notas desenhadas (ratingposterdb.com)'), 'rpdbKey', 'API key');
      body.appendChild(phoneKeyRow('rpdbKey', 'RPDB'));
      keyRow(t('Chave OMDb'), t('Prêmios (Oscar, Emmy...) na página do título (grátis em omdbapi.com)'), 'omdbKey', 'API key');
      body.appendChild(phoneKeyRow('omdbKey', 'OMDb'));
      keyRow(t('Chave ComicVine'), t('Catálogo da aba Quadrinhos: capas, edições e personagens (grátis em comicvine.gamespot.com/api)'), 'comicvineKey', 'API key');
      body.appendChild(phoneKeyRow('comicvineKey', 'ComicVine'));
      body.appendChild(
        row(t('Guia para os pais'), t('Violência, palavrões e cenas fortes na página do título (IMDb via tiffara.com)'), '', () => {
          store.saveSettings({ parentalGuide: !store.settings().parentalGuide });
          render();
        }, toggle(!!s.parentalGuide))
      );

      body.appendChild(h('div.set-section', { text: t('Addons') }));
      const list = addons.list();
      body.appendChild(
        row(t('Addons ativos'), stremio.isLoggedIn() ? t('Gerencie pela sua conta em web.stremio.com') : t('Sem conta: Cinemeta, OpenSubtitles e os adicionados aqui'), t('{n} addon(s)', { n: list.length }), () =>
          menu(t('Addons ativos'), list.map((a) => ({ label: a.manifest.name || a.manifest.id, sub: a.transportUrl })), {})
        )
      );
      // Addons recomendados (só aparecem se ainda não estiverem instalados).
      RECOMMENDED.filter((r) => !list.some((a) => a.transportUrl === r.url || (a.manifest && a.manifest.id === r.id))).forEach((r) =>
        body.appendChild(row(t('Instalar {name}', { name: r.name }), t(r.desc), '', () => installFromUrl(r.url, r.name)))
      );
      const addInput = h('input.input', { type: 'text', placeholder: 'https://.../manifest.json' });
      addInput.__submit = (v) => {
        const u = v.trim();
        if (!/^https?:\/\/.+manifest\.json/.test(u)) return toast(t('Cole a URL do manifest.json do addon'));
        if (stremio.isLoggedIn()) return installFromUrl(u, t('o addon'));
        const cur = store.settings().localAddons || [];
        store.saveSettings({ localAddons: cur.concat([u]) });
        addons.load(true).then(() => {
          router.dropTab('home');
          toast(t('Addon adicionado'));
          render();
        });
      };
      body.appendChild(
        h('div.set-row', { focusable: true, onSelect: () => nav.select(addInput) }, [
          h('div.label', null, [t('Adicionar addon por URL'), h('small', { text: stremio.isLoggedIn() ? t('Instala na sua conta Stremio') : t('Fica só nesta TV') })]),
          addInput,
        ])
      );

    }

    if (page === 'c-about') {
      const lastB = backup.lastAt();
      body.appendChild(row('💾 ' + t('Cópia de segurança'), t('Guarda tudo para voltar depois de reinstalar'), lastB ? new Date(lastB).toLocaleDateString() : t('Nunca'), () => openPage('backup')));
      body.appendChild(h('div.set-section', { text: t('Sobre e depuração') }));
      const logInput = h('input.input', { type: 'text', value: s.devlogUrl || '', placeholder: 'http://IP-DO-PC:8099/log' });
      logInput.__submit = (v) => {
        store.saveSettings({ devlogUrl: v.trim() });
        log.setRemote(v.trim());
        log.info(t('Log remoto ligado'));
        toast(v.trim() ? t('Enviando logs para o PC') : t('Log remoto desligado'));
      };
      body.appendChild(
        h('div.set-row', { focusable: true, onSelect: () => nav.select(logInput) }, [
          h('div.label', null, [t('Log remoto'), h('small', { text: t('npm run logs no PC') })]),
          logInput,
        ])
      );
      const netRow = row(t('Testar a internet'), t('Ping e velocidade de download (Cloudflare)'), '', () => {
        const v = netRow.querySelector('.value');
        v.textContent = t('Medindo o ping...');
        speedtest
          .run((step) => (v.textContent = step === 'ping' ? t('Medindo o ping...') : t('Baixando arquivo de teste...')))
          .then((r) => {
            const verdict = r.mbps >= 40 ? t('dá para 4K') : r.mbps >= 15 ? t('bom para 1080p') : r.mbps >= 6 ? t('só 720p com folga') : t('lenta para vídeo');
            v.textContent = r.mbps + ' Mbps · ' + r.pingMs + ' ms';
            toast(t('Internet: {mbps} Mbps, ping {ms} ms ({verdict})', { mbps: r.mbps, ms: r.pingMs, verdict: verdict }), 8000);
          })
          .catch((e) => {
            v.textContent = '';
            toast(t('O teste falhou: {msg}', { msg: e.message }), 5000);
          });
      });
      body.appendChild(netRow);

      body.appendChild(h('div.set-section', { text: t('Atualizações') }));
      body.appendChild(row(t('Versão instalada'), device || 'Stremio Kai', shortDate(update.BUILD), null));
      // The PC app runs the code it was built with: reloading from GitHub (the TV's way) changes
      // nothing there. A new PC version comes as a new Stremio7M-PC.zip.
      if (isDesktop()) {
        body.appendChild(h('div.hint', { style: { padding: '6px 4px 0' }, text: t('No PC, a versão nova vem como um novo Stremio7M-PC.zip: substitua a pasta do app (seus dados ficam).') }));
        placeFocus();
        return;
      }
      const latestRow = row(t('Versão mais nova no GitHub'), update.REPO, t('Verificando...'), () => checkForUpdate());
      body.appendChild(latestRow);
      update
        .latest()
        .then((info) => {
          const v = latestRow.querySelector('.value');
          if (!v) return;
          const newer = info.build && info.build !== update.BUILD && Date.parse(info.build) > Date.parse(update.BUILD);
          v.textContent = shortDate(info.date) + (newer ? '  ·  ' + t('nova!') : '  ·  ' + t('em dia'));
          if (info.message) latestRow.querySelector('.label small').textContent = info.message;
        })
        .catch(() => {
          const v = latestRow.querySelector('.value');
          if (v) v.textContent = t('sem conexão');
        });
      body.appendChild(row(t('Procurar atualização'), t('Baixa a versão nova do GitHub ({repo})', { repo: update.REPO }), '', () => checkForUpdate()));
    }

    placeFocus();
  }

  render();

  return {
    el: el,
    onBack: () => {
      if (!PARENT[page]) return false;
      goMain();
      return true;
    },
    onShow: () => {
      server.check().then(() => render());
    },
    destroy: () => {
      clearTimeout(railTimer);
      if (bar.__destroy) bar.__destroy();
    },
  };
}
