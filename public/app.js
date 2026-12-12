// Deck Board — app do celular.
import { createTouchpad } from './touchpad.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Paleta pensada para funcionar nos dois temas; as duas primeiras são os destaques do lucasemanuel.com.br.
const COLORS = ['#ffbb00', '#a63a1e', '#ff8a3d', '#e5484d', '#ff6b9a', '#9b7bff', '#4c8dff', '#2bb3c0', '#3ecf8e', '#8f9ba8'];
const MEDIA_KEYS = new Set(['playpause', 'play', 'next', 'nexttrack', 'prev', 'previous', 'prevtrack', 'stop', 'mediastop',
  'volumeup', 'volup', 'volumedown', 'voldown', 'mute', 'volumemute']);
const EMOJIS = ['⏯️', '⏭️', '⏮️', '🔊', '🔉', '🔇', '🎵', '🎧', '🎙️', '📷', '🖥️', '💻', '🌐', '📁', '📝', '📋', '✂️', '💾',
  '🔍', '⚙️', '🔒', '🌙', '⏻', '🚀', '⭐', '🔥', '💬', '📧', '📅', '🎮', '🎬', '📺', '🧮', '🗂️', '✅', '❌', '➕', '🔄'];
const KEY_CHIPS = ['ctrl', 'shift', 'alt', 'win', 'enter', 'esc', 'tab', 'space', 'f5', 'playpause', 'next', 'prev', 'volumeup', 'volumedown', 'mute'];

const state = {
  token: localStorage.getItem('deck-token') || '',
  config: null,
  page: Number(localStorage.getItem('deck-page')) || 0,
  editing: false,
  edit: null, // { pageIdx, btnIdx } — btnIdx = -1 para botão novo
  online: false,
  view: localStorage.getItem('deck-view') === 'touchpad' ? 'touchpad' : 'deck',
};

// ---------- API ----------

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: { 'x-deck-token': state.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { showLogin('Senha de pareamento inválida. Escaneie o QR code de novo.'); throw new Error(data.error); }
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

const saveConfig = () => api('/api/config', { method: 'PUT', body: state.config }).then((r) => { rememberConfig(); return r; });

// ---------- avisos ----------

let toastTimer;
function toast(msg, isError = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('err', isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, isError ? 4000 : 2000);
}

function confirmDialog(text) {
  return new Promise((resolve) => {
    const dlg = $('#confirm');
    $('#confirm-text').textContent = text;
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes'), { once: true });
    dlg.showModal();
  });
}

const vibrate = (ms) => { try { navigator.vibrate?.(ms); } catch {} };

// ---------- pareamento ----------

function showLogin(message = '') {
  touchpad.show(false);
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#login-error').textContent = message;
}

const isLocalhost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

/** No próprio notebook o servidor entrega a senha: entra sem QR code. */
async function tryLocalPair() {
  if (!isLocalhost) return false;
  try {
    const r = await fetch('/api/local-pair', { cache: 'no-store' });
    if (!r.ok) return false;
    const { token } = await r.json();
    if (!token) return false;
    state.token = token;
    localStorage.setItem('deck-token', token);
    return true;
  } catch {
    return false;
  }
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!$('#login-token').value.trim()) {
    $('#login-error').textContent = 'Digite a senha de pareamento que aparece no notebook.';
    $('#login-token').focus();
    return;
  }
  state.token = $('#login-token').value.trim().toLowerCase();
  localStorage.setItem('deck-token', state.token);
  await start();
  suggestInstall();
  updateWakeLock();
});

// Os botões ficam guardados no celular: o app abre na hora, mesmo com o notebook desligado.
const CONFIG_CACHE = 'deck-config';
function cachedConfig() {
  try { return JSON.parse(localStorage.getItem(CONFIG_CACHE)); } catch { return null; }
}
function rememberConfig() {
  try { localStorage.setItem(CONFIG_CACHE, JSON.stringify(state.config)); } catch {}
}

function showApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  render();
}

async function loadConfig() {
  state.config = await api('/api/config');
  state.fresh = true;
  rememberConfig();
  showApp();
}

async function start() {
  if (!state.config && cachedConfig()) {
    state.config = cachedConfig();
    showApp();
  }
  try {
    await loadConfig();
  } catch (err) {
    if (!state.token) return;
    const msg = err.message === 'Failed to fetch' || !err.message
      ? 'Não consegui falar com o notebook. O Deck Board está aberto lá e na mesma rede Wi-Fi?'
      : err.message;
    if ($('#app').hidden) showLogin(msg);
  }
  ping();
}

// ---------- desenho ----------

function columns() {
  const base = Number(state.config.settings?.columns) || 4;
  return innerWidth > innerHeight ? base * 2 : base; // deitado: o dobro de colunas
}

function render() {
  const { pages } = state.config;
  if (!pages.length) pages.push({ id: uid(), name: 'Página 1', buttons: [] });
  state.page = Math.max(0, Math.min(state.page, pages.length - 1));
  localStorage.setItem('deck-page', state.page);

  const padMode = state.view === 'touchpad';
  if (padMode) state.editing = false;
  localStorage.setItem('deck-view', state.view);
  $('#touchpad').hidden = !padMode;
  $('#grid').hidden = padMode;
  $('#dots').hidden = padMode;
  $('#btn-edit').hidden = padMode;
  $('#btn-touchpad').classList.toggle('active', padMode);
  $('#btn-touchpad').setAttribute('aria-pressed', String(padMode));
  touchpad.show(padMode && !$('#app').hidden);

  document.documentElement.style.setProperty('--cols', columns());
  $('#grid').classList.toggle('dense', columns() > 4);
  document.body.classList.toggle('editing', state.editing);
  $('#btn-edit').classList.toggle('active', state.editing);
  $('#edit-bar').hidden = !state.editing;
  $('#cols').value = String(state.config.settings?.columns || 4);

  // abas
  const tabs = $('#tabs');
  tabs.replaceChildren(...pages.map((p, i) => {
    const t = document.createElement('button');
    t.className = 'tab' + (i === state.page && !padMode ? ' active' : '');
    t.textContent = p.name;
    t.onclick = () => { state.page = i; state.view = 'deck'; render(); };
    return t;
  }));
  tabs.children[state.page]?.scrollIntoView({ inline: 'nearest', block: 'nearest' });

  // botões
  const page = pages[state.page];
  const grid = $('#grid');
  const keys = page.buttons.map((b, i) => keyElement(b, i));
  if (state.editing) {
    const add = document.createElement('button');
    add.className = 'key add';
    add.innerHTML = '<span class="key-icon">+</span><span class="key-label">Novo botão</span>';
    add.onclick = () => openEditor(state.page, -1);
    keys.push(add);
  } else if (!keys.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'Página vazia. Toque em ✏️ para adicionar botões.';
    keys.push(empty);
  }
  grid.replaceChildren(...keys);

  $('#dots').replaceChildren(...pages.map((_, i) => {
    const d = document.createElement('span');
    if (i === state.page) d.className = 'active';
    return d;
  }));
}

/** Texto curto do atalho mostrado embaixo do nome (só para atalhos de teclado, não mídia). */
function keyHint(action) {
  if (!action || action.type !== 'hotkey' || !action.keys) return '';
  const keys = String(action.keys).toLowerCase();
  return MEDIA_KEYS.has(keys) ? '' : keys;
}

function fillKey(el, b) {
  el.style.setProperty('--c', b.color || COLORS[0]);
  el.querySelector('.key-icon').textContent = b.icon || '';
  el.querySelector('.key-label').textContent = b.label || '';
  const hint = el.querySelector('.key-hint');
  if (hint) hint.textContent = keyHint(b.action);
}

function keyElement(b, index) {
  const el = document.createElement('button');
  el.className = 'key';
  el.innerHTML = '<span class="key-icon"></span><span class="key-label"></span><span class="key-hint"></span>';
  fillKey(el, b);

  let repeatTimer;
  const stopRepeat = () => { clearTimeout(repeatTimer); clearInterval(repeatTimer); };

  el.addEventListener('click', () => {
    if (state.editing) return openEditor(state.page, index);
    if (!b.repeat) press(b, el);
  });

  if (b.repeat) {
    el.addEventListener('pointerdown', () => {
      if (state.editing) return;
      press(b, el);
      repeatTimer = setTimeout(() => { repeatTimer = setInterval(() => press(b, el, true), 140); }, 420);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => el.addEventListener(ev, stopRepeat));
  }
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  return el;
}

async function press(b, el, quiet = false) {
  if (b.confirm && !(await confirmDialog(`${b.icon || ''} ${b.label || 'Executar'}?`))) return;
  if (!quiet) vibrate(12);
  await run(b.action, el);
}

async function run(action, el) {
  el?.classList.remove('ok', 'err');
  try {
    const r = await api('/api/run', { method: 'POST', body: { action } });
    if (!r.ok) throw new Error(r.error);
    setOnline(true);
    if (el) { void el.offsetWidth; el.classList.add('ok'); }
    return true;
  } catch (err) {
    if (el) { void el.offsetWidth; el.classList.add('err'); }
    vibrate([40, 60, 40]);
    toast(err.message === 'Failed to fetch' ? 'Sem conexão com o notebook' : err.message, true);
    return false;
  }
}

// ---------- conexão ----------

function setOnline(on) {
  state.online = on;
  $('#status').classList.toggle('on', on);
  $('#status').classList.toggle('off', !on);
  $('#status-text').textContent = on ? 'conectado' : 'offline';
}

let pingTimer;
async function ping() {
  clearTimeout(pingTimer);
  try {
    const r = await api('/api/ping');
    setOnline(true);
    $('#status').title = 'Conectado a ' + r.host;
    if (!state.fresh) await loadConfig(); // abriu offline: pega os botões atualizados
  } catch {
    setOnline(false);
  }
  pingTimer = setTimeout(ping, 4000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.config) ping(); });

// ---------- gestos e topo ----------

let touch;
$('#grid').addEventListener('touchstart', (e) => { touch = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
$('#grid').addEventListener('touchend', (e) => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.x;
  const dy = e.changedTouches[0].clientY - touch.y;
  touch = null;
  if (Math.abs(dx) < 70 || Math.abs(dy) > 50) return;
  const next = state.page + (dx < 0 ? 1 : -1);
  if (next >= 0 && next < state.config.pages.length) { state.page = next; render(); }
});

addEventListener('resize', () => state.config && render());

$('#btn-edit').onclick = () => { state.editing = !state.editing; render(); };

const touchpad = createTouchpad({ getToken: () => state.token, toast, vibrate });
$('#btn-touchpad').onclick = () => {
  state.view = state.view === 'touchpad' ? 'deck' : 'touchpad';
  render();
};

// Menu de tema: Claro / Escuro / Sistema (mesmo comportamento do lucasemanuel.com.br)
const themeMenu = $('#theme-menu');
function syncThemeMenu() {
  const choice = window.deckTheme?.choice() || 'system';
  $$('[data-theme-choice]', themeMenu).forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeChoice === choice)));
  const names = { light: 'Tema claro', dark: 'Tema escuro', system: 'Tema do sistema' };
  $('#btn-theme').setAttribute('aria-label', names[choice]);
  $('#btn-theme').title = names[choice];
}
function toggleThemeMenu(open = themeMenu.hidden) {
  themeMenu.hidden = !open;
  $('#btn-theme').setAttribute('aria-expanded', String(open));
  if (open) { syncThemeMenu(); themeMenu.querySelector('[aria-checked="true"]')?.focus(); }
}
$('#btn-theme').onclick = (e) => { e.stopPropagation(); toggleThemeMenu(); };
themeMenu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-theme-choice]');
  if (!b) return;
  window.deckTheme?.set(b.dataset.themeChoice);
  toggleThemeMenu(false);
  $('#btn-theme').focus();
});
document.addEventListener('click', (e) => { if (!themeMenu.hidden && !e.target.closest('.theme-switch')) toggleThemeMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !themeMenu.hidden) { toggleThemeMenu(false); $('#btn-theme').focus(); } });
document.addEventListener('deck-theme', syncThemeMenu);
syncThemeMenu();

$('#btn-fullscreen').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => toast('Tela cheia não suportada neste navegador'));
};

// ---------- barra de edição ----------

$('#cols').onchange = async (e) => {
  state.config.settings = { ...state.config.settings, columns: Number(e.target.value) };
  render();
  await saveConfig().catch((err) => toast(err.message, true));
};

$('#edit-bar').addEventListener('click', async (e) => {
  const cmd = e.target.closest('[data-cmd]')?.dataset.cmd;
  if (!cmd) return;
  const pages = state.config.pages;
  const page = pages[state.page];

  if (cmd === 'add-page') {
    const name = prompt('Nome da nova página:', `Página ${pages.length + 1}`);
    if (!name) return;
    pages.push({ id: uid(), name: name.trim(), buttons: [] });
    state.page = pages.length - 1;
  } else if (cmd === 'rename-page') {
    const name = prompt('Novo nome da página:', page.name);
    if (!name) return;
    page.name = name.trim();
  } else if (cmd === 'page-left' || cmd === 'page-right') {
    const to = state.page + (cmd === 'page-left' ? -1 : 1);
    if (to < 0 || to >= pages.length) return;
    [pages[state.page], pages[to]] = [pages[to], pages[state.page]];
    state.page = to;
  } else if (cmd === 'delete-page') {
    if (pages.length === 1) return toast('Precisa ter pelo menos uma página');
    if (!(await confirmDialog(`Excluir a página "${page.name}" e seus ${page.buttons.length} botões?`))) return;
    pages.splice(state.page, 1);
  } else if (cmd === 'reset') {
    if (!(await confirmDialog('Voltar para os botões padrão? Suas mudanças serão perdidas.'))) return;
    try { state.config = await api('/api/config/reset', { method: 'POST' }); state.page = 0; render(); toast('Botões restaurados'); }
    catch (err) { toast(err.message, true); }
    return;
  } else if (cmd === 'logout') {
    if (!(await confirmDialog('Desparear este celular do notebook?'))) return;
    localStorage.removeItem('deck-token');
    localStorage.removeItem(CONFIG_CACHE);
    state.token = '';
    state.config = null;
    showLogin();
    return;
  }
  render();
  await saveConfig().catch((err) => toast(err.message, true));
});

// ---------- editor de botão ----------

const form = $('#editor-form');
const field = (name) => form.elements[name];

$('#emoji-pick').append(...EMOJIS.map((em) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = em;
  b.onclick = () => { field('icon').value = em; updatePreview(); };
  return b;
}));

$('#key-chips').append(...KEY_CHIPS.map((k) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = k;
  b.onclick = () => {
    const cur = field('keys').value.trim().replace(/\+$/, '');
    field('keys').value = cur ? `${cur}+${k}` : k;
    if (['ctrl', 'shift', 'alt', 'win'].includes(k)) field('keys').value += '+';
    field('keys').focus();
  };
  return b;
}));

let editColor = COLORS[0];
function renderColors() {
  $('#color-pick').replaceChildren(...COLORS.map((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.style.background = c;
    b.className = c === editColor ? 'active' : '';
    b.onclick = () => { editColor = c; renderColors(); updatePreview(); };
    return b;
  }));
}

function showTypeFields() {
  const type = field('type').value;
  $$('fieldset[data-type]', form).forEach((fs) => { fs.hidden = fs.dataset.type !== type; });
}

function updatePreview() {
  fillKey($('#preview'), {
    label: field('label').value,
    icon: field('icon').value,
    color: editColor,
    action: { type: field('type').value, keys: field('keys').value.trim() },
  });
}

function openEditor(pageIdx, btnIdx) {
  const isNew = btnIdx < 0;
  const b = isNew
    ? { label: '', icon: '⭐', color: COLORS[state.config.pages[pageIdx].buttons.length % COLORS.length], action: { type: 'hotkey', keys: '' } }
    : state.config.pages[pageIdx].buttons[btnIdx];
  const a = b.action || {};
  state.edit = { pageIdx, btnIdx };

  form.reset();
  $('#editor-title').textContent = isNew ? 'Novo botão' : 'Editar botão';
  $('#editor-error').textContent = '';
  field('label').value = b.label || '';
  field('icon').value = b.icon || '';
  editColor = b.color || COLORS[0];
  field('type').value = a.type === 'media' ? 'hotkey' : (a.type || 'hotkey');
  field('keys').value = a.keys || '';
  field('target').value = a.target || '';
  field('args').value = a.args || '';
  field('text').value = a.text || '';
  field('enter').checked = !!a.enter;
  field('command').value = a.command && a.type === 'command' ? a.command : '';
  field('shell').value = a.shell || 'powershell';
  field('showWindow').checked = a.hidden === false;
  field('systemCommand').value = a.type === 'system' ? a.command : 'lock';
  field('steps').value = JSON.stringify(a.steps || [], null, 2);
  field('confirm').checked = !!b.confirm;
  field('repeat').checked = !!b.repeat;

  const pageSel = field('page');
  pageSel.replaceChildren(...state.config.pages.map((p, i) => new Option(p.name, i, false, i === pageIdx)));

  $$('[data-cmd=delete], [data-cmd=move-left], [data-cmd=move-right]', form).forEach((x) => { x.hidden = isNew; });
  renderColors();
  showTypeFields();
  updatePreview();
  $('#editor').showModal();
}

function buildAction() {
  const type = field('type').value;
  switch (type) {
    case 'hotkey': {
      const keys = field('keys').value.trim().replace(/\s+/g, '').replace(/\+$/, '');
      if (!keys) throw new Error('Digite as teclas do atalho');
      return { type, keys };
    }
    case 'open': {
      const target = field('target').value.trim();
      if (!target) throw new Error('Informe o que abrir');
      const action = { type, target };
      if (field('args').value.trim()) action.args = field('args').value.trim();
      return action;
    }
    case 'text': {
      const text = field('text').value;
      if (!text) throw new Error('Digite o texto');
      return { type, text, ...(field('enter').checked ? { enter: true } : {}) };
    }
    case 'command': {
      const command = field('command').value.trim();
      if (!command) throw new Error('Digite o comando');
      return { type, command, shell: field('shell').value, ...(field('showWindow').checked ? { hidden: false } : {}) };
    }
    case 'system':
      return { type, command: field('systemCommand').value };
    case 'sequence': {
      let steps;
      try { steps = JSON.parse(field('steps').value); } catch { throw new Error('O JSON dos passos está com erro'); }
      if (!Array.isArray(steps) || !steps.length) throw new Error('A sequência precisa ser uma lista com passos');
      return { type, steps };
    }
  }
  throw new Error('Tipo desconhecido');
}

function buildButton(base = {}) {
  const b = {
    ...base,
    id: base.id || uid(),
    label: field('label').value.trim(),
    icon: field('icon').value.trim(),
    color: editColor,
    action: buildAction(),
  };
  if (field('confirm').checked) b.confirm = true; else delete b.confirm;
  if (field('repeat').checked) b.repeat = true; else delete b.repeat;
  return b;
}

form.addEventListener('submit', (e) => e.preventDefault()); // Enter num campo não fecha o editor

form.addEventListener('input', (e) => {
  if (e.target.name === 'type') showTypeFields();
  updatePreview();
});

form.addEventListener('click', async (e) => {
  const cmd = e.target.closest('[data-cmd]')?.dataset.cmd;
  if (!cmd) return;
  const { pageIdx, btnIdx } = state.edit;
  const buttons = state.config.pages[pageIdx].buttons;
  const err = $('#editor-error');
  err.textContent = '';

  try {
    if (cmd === 'cancel') return $('#editor').close();

    if (cmd === 'test') {
      const ok = await run(buildAction(), $('#preview'));
      if (ok) toast('Funcionou ✅');
      return;
    }

    if (cmd === 'move-left' || cmd === 'move-right') {
      const to = btnIdx + (cmd === 'move-left' ? -1 : 1);
      if (to < 0 || to >= buttons.length) return;
      [buttons[btnIdx], buttons[to]] = [buttons[to], buttons[btnIdx]];
      state.edit.btnIdx = to;
      render();
      await saveConfig();
      return;
    }

    if (cmd === 'delete') {
      if (!(await confirmDialog(`Excluir o botão "${buttons[btnIdx].label}"?`))) return;
      buttons.splice(btnIdx, 1);
    }

    if (cmd === 'save') {
      const button = buildButton(btnIdx >= 0 ? buttons[btnIdx] : {});
      const targetPage = Number(field('page').value);
      if (btnIdx >= 0 && targetPage === pageIdx) {
        buttons[btnIdx] = button;
      } else {
        if (btnIdx >= 0) buttons.splice(btnIdx, 1);
        state.config.pages[targetPage].buttons.push(button);
      }
    }

    await saveConfig();
    $('#editor').close();
    render();
    toast('Salvo');
  } catch (ex) {
    err.textContent = ex.message;
  }
});

function uid() {
  return Math.random().toString(36).slice(2, 9);
}

// ---------- app instalável (PWA) ----------

const isStandalone = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Service worker:', err));
}

// Android/Chrome: botão "Instalar" quando o navegador permite
let installEvent = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  $('#btn-install').hidden = false;
});
$('#btn-install').onclick = async () => {
  if (!installEvent) return;
  installEvent.prompt();
  const { outcome } = await installEvent.userChoice;
  if (outcome === 'accepted') { $('#btn-install').hidden = true; installEvent = null; }
};
addEventListener('appinstalled', () => { $('#btn-install').hidden = true; toast('App instalado! Abra pelo ícone na tela inicial.'); });

function showBanner(text, linkText, href, key) {
  if (localStorage.getItem('deck-banner-' + key)) return;
  $('#banner-text').textContent = text;
  $('#banner-link').textContent = linkText;
  $('#banner-link').href = href;
  $('#banner').hidden = false;
  $('#banner-close').onclick = () => { $('#banner').hidden = true; localStorage.setItem('deck-banner-' + key, '1'); };
}

/** O celular já confia no certificado HTTPS do notebook? */
async function httpsReady(httpsBase) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    await fetch(httpsBase + '/health', { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function suggestInstall() {
  if (isStandalone() || $('#app').hidden) return;
  if (window.isSecureContext) {
    // HTTPS (ou o próprio notebook): já dá para instalar
    if (isIOS) showBanner('Para instalar: toque em Compartilhar ⬆️ e depois em "Adicionar à Tela de Início".', 'Ok', '#', 'ios-hint');
    return;
  }
  // HTTP pela rede: não dá para instalar. Se o certificado já estiver instalado, vai para o HTTPS.
  try {
    const { httpsPort } = await (await fetch('/info.json', { cache: 'no-store' })).json();
    const httpsBase = `https://${location.hostname}:${httpsPort}`;
    if (await httpsReady(httpsBase)) {
      location.replace(`${httpsBase}/?t=${encodeURIComponent(state.token)}`);
      return;
    }
  } catch {}
  showBanner('📲 Quer o Deck Board como app, em tela cheia e com ícone?', 'Instalar', '/instalar.html', 'http-install');
}
$('#banner').addEventListener('click', (e) => {
  if (e.target.id === 'banner-link' && e.target.getAttribute('href') === '#') { e.preventDefault(); $('#banner-close').click(); }
});

// Manter a tela do celular ligada enquanto o deck está aberto
let wakeLock = null;
const wakeWanted = () => localStorage.getItem('deck-wake') !== '0';
async function updateWakeLock() {
  if (!('wakeLock' in navigator)) { $('#wake').closest('label').hidden = true; return; }
  try {
    if (wakeWanted() && !document.hidden && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!wakeWanted() && wakeLock) {
      await wakeLock.release();
    }
  } catch {}
}
$('#wake').checked = wakeWanted();
$('#wake').onchange = (e) => { localStorage.setItem('deck-wake', e.target.checked ? '1' : '0'); updateWakeLock(); };
document.addEventListener('visibilitychange', updateWakeLock);

// ---------- início ----------

const params = new URLSearchParams(location.search);
if (params.get('t')) {
  state.token = params.get('t');
  localStorage.setItem('deck-token', state.token);
  history.replaceState(null, '', location.pathname);
}

(async () => {
  if (!state.token) await tryLocalPair();
  if (!state.token) return showLogin();
  await start();
  // senha antiga (ex.: data/secret.json apagado) no notebook: pega a nova e tenta de novo
  if ($('#app').hidden && (await tryLocalPair())) await start();
  suggestInstall();
  updateWakeLock();
})();
