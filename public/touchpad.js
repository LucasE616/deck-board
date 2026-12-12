// Touchpad: o celular vira um trackpad que controla o mouse do notebook (via WebSocket em /ws).

const $ = (sel) => document.querySelector(sel);

const TAP_MS = 280;        // toque mais rápido que isso vira clique
const TAP_MOVE = 12;       // ...e que se mexeu menos que isso (px)
const HOLD_MS = 450;       // segurar parado por esse tempo começa a arrastar
const WHEEL_PER_PX = 3;    // 40 px de dedo ≈ 1 "dente" da roda (120)
const STRIP_WIDTH = 44;    // faixa de rolagem na borda direita

export function createTouchpad({ getToken, toast, vibrate }) {
  const pad = $('#pad');
  const stateEl = $('#pad-state');

  const prefs = {
    speed: Number(localStorage.getItem('deck-pad-speed')) || 1.4,
    natural: localStorage.getItem('deck-pad-natural') !== '0',
  };
  $('#pad-speed').value = String(prefs.speed);
  $('#pad-natural').checked = prefs.natural;
  $('#pad-speed').oninput = (e) => { prefs.speed = Number(e.target.value); localStorage.setItem('deck-pad-speed', prefs.speed); };
  $('#pad-natural').onchange = (e) => { prefs.natural = e.target.checked; localStorage.setItem('deck-pad-natural', prefs.natural ? '1' : '0'); };

  // ---------- conexão ----------

  let ws = null;
  let ready = false;
  let active = false;
  let retry = 0;
  let retryTimer;

  function setState(text) {
    stateEl.textContent = text;
    stateEl.hidden = !text;
    pad.classList.toggle('offline', !!text);
  }

  function connect() {
    if (!active || ws) return;
    setState(retry ? 'reconectando…' : 'conectando…');
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws = socket;
    socket.onopen = () => socket.send(JSON.stringify({ t: 'auth', token: getToken() }));
    socket.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'ready') { ready = true; retry = 0; setState(''); }
      else if (m.t === 'error') toast(m.error, true);
    };
    socket.onclose = (e) => {
      if (ws !== socket) return;
      ws = null;
      ready = false;
      if (e.code === 4401) { setState('senha inválida: pareie de novo'); return; }
      if (e.code === 4429) { setState('bloqueado por senha errada'); return; }
      if (!active) return;
      setState('sem conexão com o notebook');
      retryTimer = setTimeout(connect, Math.min(4000, 400 * 2 ** retry++));
    };
    socket.onerror = () => {};
  }

  function disconnect() {
    clearTimeout(retryTimer);
    if (ws) {
      const socket = ws;
      ws = null;
      ready = false;
      socket.close(); // o servidor solta qualquer botão que ficou apertado
    }
  }

  const send = (msg) => { if (ready && ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); };

  // ---------- movimento (junta tudo e envia a cada ~12 ms, ≈ 80 vezes por segundo) ----------

  const acc = { x: 0, y: 0, sx: 0, sy: 0 };
  let flushTimer = 0;
  const queueFlush = () => { if (!flushTimer) flushTimer = setTimeout(flush, 12); };
  function flush() {
    clearTimeout(flushTimer);
    flushTimer = 0;
    const dx = Math.trunc(acc.x), dy = Math.trunc(acc.y);
    if (dx || dy) { send({ t: 'move', dx, dy }); acc.x -= dx; acc.y -= dy; }
    const sx = Math.trunc(acc.sx), sy = Math.trunc(acc.sy);
    if (sx || sy) { send({ t: 'scroll', dx: sx, dy: sy }); acc.sx -= sx; acc.sy -= sy; }
  }

  function click(button) {
    send({ t: 'button', b: button, a: 'click' });
    vibrate(8);
    pad.classList.remove('tapped');
    void pad.offsetWidth;
    pad.classList.add('tapped');
  }

  // ---------- gestos ----------

  const pointers = new Map(); // pointerId -> { x, y, t }
  let g = null; // gesto atual: { kind: move|drag|two|strip, start, moved, max, holdTimer }

  const inStrip = (x) => x > pad.getBoundingClientRect().right - STRIP_WIDTH;

  pad.addEventListener('pointerdown', (e) => {
    try { pad.setPointerCapture(e.pointerId); } catch {}
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp });
    const n = pointers.size;

    if (n === 1) {
      g = { kind: inStrip(e.clientX) ? 'strip' : 'move', start: performance.now(), moved: 0, max: 1 };
      if (g.kind === 'move') {
        const gesture = g;
        gesture.holdTimer = setTimeout(() => {
          if (g === gesture && g.kind === 'move' && g.moved < TAP_MOVE && pointers.size === 1) {
            g.kind = 'drag';
            send({ t: 'button', b: 'left', a: 'down' });
            pad.classList.add('dragging');
            vibrate(25);
          }
        }, HOLD_MS);
      }
    } else if (g) {
      clearTimeout(g.holdTimer);
      g.max = Math.max(g.max, n);
      if (g.kind !== 'drag') g.kind = 'two'; // arrastando, o segundo dedo só ajuda a mover
    }
  });

  pad.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || !g) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    const dt = Math.max(1, e.timeStamp - p.t);
    p.x = e.clientX; p.y = e.clientY; p.t = e.timeStamp;
    const dist = Math.hypot(dx, dy);
    g.moved += dist;

    if (g.kind === 'move' || g.kind === 'drag') {
      // aceleração: dedo lento = preciso, dedo rápido = atravessa a tela
      const speed = dist / dt; // px/ms
      const f = prefs.speed * (1 + 1.1 * Math.min(speed, 2.5));
      acc.x += dx * f;
      acc.y += dy * f;
      queueFlush();
    } else {
      // rolagem: dois dedos (média entre eles) ou a faixa da direita
      const share = g.kind === 'two' ? 1 / pointers.size : 1;
      const dir = prefs.natural ? 1 : -1; // natural: o conteúdo acompanha o dedo, como no celular
      acc.sy += dy * WHEEL_PER_PX * share * dir;
      acc.sx += -dx * WHEEL_PER_PX * share * dir;
      queueFlush();
    }
  });

  function end(e) {
    if (!pointers.delete(e.pointerId)) return;
    if (!g || pointers.size > 0) return;
    clearTimeout(g.holdTimer);
    const quick = performance.now() - g.start < TAP_MS && e.type !== 'pointercancel';
    if (g.kind === 'drag') {
      flush();
      send({ t: 'button', b: 'left', a: 'up' });
      pad.classList.remove('dragging');
    } else if (quick && g.moved < TAP_MOVE * g.max) {
      if (g.max >= 3) click('middle');
      else if (g.max === 2) click('right');
      else if (g.kind === 'move') click('left');
    }
    g = null;
  }
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', end);
  pad.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- botões físicos (segurar = botão apertado, dá para arrastar com outro dedo) ----------

  document.querySelectorAll('[data-mouse]').forEach((btn) => {
    const b = btn.dataset.mouse;
    let down = false;
    const release = () => {
      if (!down) return;
      down = false;
      btn.classList.remove('pressed');
      send({ t: 'button', b, a: 'up' });
    };
    btn.addEventListener('pointerdown', (e) => {
      try { btn.setPointerCapture(e.pointerId); } catch {}
      down = true;
      btn.classList.add('pressed');
      vibrate(10);
      flush();
      send({ t: 'button', b, a: 'down' });
    });
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  // ---------- teclado ----------

  $('#pad-kbd').onclick = () => {
    const kb = $('#pad-keyboard');
    kb.hidden = !kb.hidden;
    $('#pad-kbd').setAttribute('aria-expanded', String(!kb.hidden));
    $('#pad-kbd').classList.toggle('on', !kb.hidden);
    if (!kb.hidden) $('#pad-text').focus();
  };

  $('#pad-text-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#pad-text');
    if (input.value) send({ t: 'text', text: input.value });
    else send({ t: 'key', keys: 'enter' }); // campo vazio: "enviar" aperta Enter
    input.value = '';
    vibrate(8);
  });

  document.querySelectorAll('#pad-keys [data-key]').forEach((btn) => {
    let timer;
    const stop = () => { clearTimeout(timer); clearInterval(timer); };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault(); // não tira o foco do campo de texto (o teclado do celular continua aberto)
      send({ t: 'key', keys: btn.dataset.key });
      vibrate(8);
      if (btn.hasAttribute('data-repeat')) {
        timer = setTimeout(() => { timer = setInterval(() => send({ t: 'key', keys: btn.dataset.key }), 90); }, 400);
      }
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => btn.addEventListener(ev, stop));
  });

  // ---------- liga / desliga ----------

  document.addEventListener('visibilitychange', () => {
    if (!active) return;
    if (document.hidden) disconnect();
    else connect();
  });

  return {
    show(on) {
      if (on === active) return;
      active = on;
      if (on) {
        retry = 0;
        connect();
      } else {
        if (g && g.kind === 'drag') send({ t: 'button', b: 'left', a: 'up' });
        g = null;
        pointers.clear();
        pad.classList.remove('dragging');
        disconnect();
      }
    },
  };
}
