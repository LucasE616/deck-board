// Touchpad: conexão em tempo real (WebSocket em /ws) que move o mouse do notebook.
//
// Mensagens do celular (JSON):
//   { t: 'auth', token }                    primeira mensagem, obrigatória
//   { t: 'move', dx, dy }                   mover o cursor (pixels, relativo)
//   { t: 'scroll', dx, dy }                 rolar (120 = um dente da roda)
//   { t: 'button', b: 'left'|'right'|'middle', a: 'down'|'up'|'click'|'double' }
//   { t: 'key', keys: 'enter' }             atalho de teclado (mesmo formato dos botões)
//   { t: 'text', text: 'olá' }              digitar texto
import { WebSocketServer } from 'ws';
import { helper, executeAction } from './actions.js';

const BUTTONS = new Set(['left', 'right', 'middle']);
const BUTTON_ACTIONS = new Set(['down', 'up', 'click', 'double']);
const clampInt = (v, max) => Math.max(-max, Math.min(max, Math.round(Number(v) || 0)));

export function attachTouchpad(servers, { tokenOk, isBlocked, registerFailure }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  for (const server of servers) {
    server.on('upgrade', (req, socket, head) => {
      if (new URL(req.url, 'http://x').pathname !== '/ws') return socket.destroy();
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    });
  }

  wss.on('connection', (ws, req) => {
    const ip = req.socket.remoteAddress;
    if (isBlocked(ip)) return ws.close(4429, 'bloqueado');

    let authed = false;
    const held = new Set(); // botões apertados, para soltar se a conexão cair
    const move = { dx: 0, dy: 0, timer: null };
    const wheel = { v: 0, h: 0 };

    const authTimer = setTimeout(() => { if (!authed) ws.close(4401, 'sem senha'); }, 5000);

    // Junta os movimentos que chegam muito perto um do outro (máx. ~120 envios/s ao Windows).
    function flushMove() {
      move.timer = null;
      if (move.dx || move.dy) {
        helper.fire('move', move.dx, move.dy);
        move.dx = 0;
        move.dy = 0;
      }
      if (wheel.v) { helper.fire('wheel', 'v', wheel.v); wheel.v = 0; }
      if (wheel.h) { helper.fire('wheel', 'h', wheel.h); wheel.h = 0; }
    }
    function schedule() {
      // se o ajudante estiver atrasado, espera um pouco mais e junta mais movimento
      if (!move.timer) move.timer = setTimeout(flushMove, helper.backlog > 4096 ? 30 : 8);
    }

    function releaseAll() {
      for (const b of held) helper.fire('button', b, 'up');
      held.clear();
    }

    ws.on('message', async (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }

      if (!authed) {
        if (msg.t === 'auth' && tokenOk(msg.token)) {
          authed = true;
          clearTimeout(authTimer);
          helper.start().catch(() => {});
          ws.send(JSON.stringify({ t: 'ready' }));
        } else {
          registerFailure(ip);
          ws.close(4401, 'senha inválida');
        }
        return;
      }

      switch (msg.t) {
        case 'move':
          move.dx = clampInt(move.dx + clampInt(msg.dx, 2000), 4000);
          move.dy = clampInt(move.dy + clampInt(msg.dy, 2000), 4000);
          schedule();
          break;

        case 'scroll':
          wheel.v = clampInt(wheel.v + clampInt(msg.dy, 2400), 4800);
          wheel.h = clampInt(wheel.h + clampInt(msg.dx, 2400), 4800);
          schedule();
          break;

        case 'button': {
          if (!BUTTONS.has(msg.b) || !BUTTON_ACTIONS.has(msg.a)) return;
          clearTimeout(move.timer);
          flushMove(); // o clique acontece onde o cursor já chegou
          if (msg.a === 'down') held.add(msg.b);
          if (msg.a === 'up') held.delete(msg.b);
          helper.fire('button', msg.b, msg.a);
          break;
        }

        case 'key':
        case 'text': {
          const action = msg.t === 'key'
            ? { type: 'hotkey', keys: String(msg.keys || '') }
            : { type: 'text', text: String(msg.text || '').slice(0, 2000) };
          try {
            await executeAction(action);
          } catch (err) {
            if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: 'error', error: err.message }));
          }
          break;
        }

        case 'ping':
          ws.send(JSON.stringify({ t: 'pong' }));
          break;
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      clearTimeout(move.timer);
      releaseAll();
    });
    ws.on('error', () => {});
  });

  return wss;
}
