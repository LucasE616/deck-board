// Servidor do Deck Board: roda no notebook e recebe os toques do celular pela rede Wi-Fi.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { executeAction, helper } from './actions.js';
import { LocalCerts, isPrivateIPv4 } from './certs.js';
import { attachTouchpad } from './touchpad.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const SECRET_FILE = path.join(DATA_DIR, 'secret.json');
const DEFAULT_CONFIG = path.join(ROOT, 'server', 'default-config.json');
const PORT = Number(process.env.PORT) || 3210;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || PORT + 1;

// ---------- dados ----------

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadSecret() {
  try {
    const s = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf8'));
    if (s.token) return s;
  } catch {}
  // 12 caracteres sem letras ambíguas: fácil de digitar se a câmera falhar
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const token = Array.from(crypto.randomBytes(12), (b) => alphabet[b % alphabet.length]).join('');
  const s = { token };
  fs.writeFileSync(SECRET_FILE, JSON.stringify(s, null, 2));
  return s;
}
const secret = loadSecret();

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    const cfg = JSON.parse(fs.readFileSync(DEFAULT_CONFIG, 'utf8'));
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
    return cfg;
  }
}
let config = loadConfig();

async function saveConfig(next) {
  const tmp = CONFIG_FILE + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(next, null, 2));
  await fsp.rename(tmp, CONFIG_FILE);
  config = next;
}

function validateConfig(c) {
  if (!c || typeof c !== 'object' || !Array.isArray(c.pages)) throw new Error('Configuração inválida: faltam as páginas');
  for (const p of c.pages) {
    if (!p || typeof p.name !== 'string' || !Array.isArray(p.buttons)) throw new Error('Página inválida');
    for (const b of p.buttons) {
      if (!b || typeof b.id !== 'string' || !b.action || typeof b.action.type !== 'string') {
        throw new Error('Botão inválido na página ' + p.name);
      }
    }
  }
  c.settings = { columns: 4, ...(c.settings || {}) };
  return c;
}

// ---------- rede ----------

/** Endereços IPv4 da máquina, os mais prováveis (Wi-Fi / Ethernet reais) primeiro. */
function lanAddresses() {
  const list = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const virtual = /vethernet|virtual|vmware|vbox|hyper-v|wsl|docker|loopback|bluetooth|tailscale|zerotier|vpn/i.test(name);
      const wifi = /wi-?fi|wlan|wireless|sem fio/i.test(name);
      const privateLan = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      list.push({ name, address: a.address, score: (virtual ? 0 : 10) + (wifi ? 5 : 0) + (privateLan ? 2 : 0) });
    }
  }
  return list.sort((a, b) => b.score - a.score);
}

const urlFor = (address) => `http://${address}:${PORT}/?t=${secret.token}`;
const httpsUrl = (address) => `https://${address}:${HTTPS_PORT}`;

// ---------- HTTPS (necessário para instalar como app) ----------

const certs = new LocalCerts(DATA_DIR);
const currentCert = () => certs.serverCert(lanAddresses().map((a) => a.address), os.hostname());

// ---------- autenticação ----------

const failures = new Map(); // ip -> { count, until }

function isBlocked(ip) {
  const f = failures.get(ip);
  return f && f.until > Date.now();
}

function registerFailure(ip) {
  const f = failures.get(ip) || { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= 20) { f.until = Date.now() + 10 * 60 * 1000; f.count = 0; }
  failures.set(ip, f);
}

function tokenOk(given) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(secret.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Pedido feito no próprio notebook? Confere o endereço de origem E o nome no endereço (Host):
// sem a segunda parte, um site malicioso poderia usar "DNS rebinding" para se passar por localhost.
const isLocal = (req) =>
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
  /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(String(req.headers.host || ''));

// ---------- http ----------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(data);
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Conteúdo grande demais')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('JSON inválido')); }
    });
    req.on('error', reject);
  });
}

async function serveStatic(res, urlPath) {
  const rel = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath);
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, { error: 'Proibido' });
  try {
    const data = await fsp.readFile(file);
    send(res, 200, data, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  } catch {
    send(res, 404, { error: 'Não encontrado' });
  }
}

async function pairPage() {
  const addrs = lanAddresses();
  const items = await Promise.all(addrs.map(async (a, i) => {
    const url = urlFor(a.address);
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 280 });
    return `<div class="card${i ? ' alt' : ''}"><div class="qr">${svg}</div>
      <div class="net"><span>${a.name}</span><code>${a.address}</code></div></div>`;
  }));
  const first = addrs[0];
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Parear · Deck Board</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
<script src="/theme.js"></script>
<style>
body{padding:0 clamp(1rem,4vw,2.5rem) 48px}
header{display:flex;align-items:baseline;gap:8px;height:4.5rem;align-items:center;border-bottom:1px solid var(--border);margin:0 calc(-1 * clamp(1rem,4vw,2.5rem));padding:0 clamp(1rem,4vw,2.5rem)}
main{max-width:760px;margin:0 auto}
h1{font-size:clamp(2rem,6vw,3rem);letter-spacing:-0.03em;margin:48px 0 8px}
.lead{color:var(--muted);line-height:1.7;max-width:560px;margin:0}
.grid2{display:flex;flex-wrap:wrap;gap:20px;margin-top:32px}
.card{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:14px}
.card.alt{opacity:.7}
.qr{background:#fff;border-radius:8px;padding:8px;width:264px;height:264px}
.qr svg{display:block;width:100%;height:100%}
.net{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px;color:var(--muted)}
.label{font-size:.72rem;font-weight:500;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:40px 0 10px}
.pin{display:inline-block;font:500 28px var(--mono);letter-spacing:.2em;color:var(--accent);background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:10px 18px}
p{line-height:1.7}
.fp{font:11px var(--mono);color:var(--muted);word-break:break-all}
.warn{color:var(--err)}
</style></head><body>
<header><span class="logo">le</span><span class="brand-name">deck · parear</span></header>
<main>
<h1>Conecte o celular</h1>
<p class="lead">Com o celular na mesma rede Wi-Fi do notebook, abra a câmera e aponte para o QR code.
Se aparecer mais de um, comece pelo primeiro.</p>
${first ? '' : '<p class="warn">Nenhuma rede encontrada. Conecte o notebook ao Wi-Fi e recarregue esta página.</p>'}
<div class="grid2">${items.join('')}</div>

<p class="label">Sem câmera</p>
<p>Digite no navegador do celular <kbd>${first ? `http://${first.address}:${PORT}` : '...'}</kbd> e use a senha:</p>
<div class="pin">${secret.token}</div>

<p class="label">Instalar como app</p>
<p>Depois de abrir no celular, toque no aviso <b>Instalar</b>. Ele ensina a instalar o certificado da rede local
(uma vez só) e abre a versão segura <kbd>${first ? httpsUrl(first.address) : '...'}</kbd>.</p>
<p class="fp">Impressão digital do certificado (SHA-256): ${certs.caFingerprint()}</p>
</main>
</body></html>`;
}

async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const ip = req.socket.remoteAddress;

  try {
    if (url.pathname === '/pair') {
      if (!isLocal(req)) return send(res, 403, 'Abra esta página no próprio notebook.', 'text/plain; charset=utf-8');
      return send(res, 200, await pairPage(), 'text/html; charset=utf-8');
    }

    // No próprio notebook não precisa de QR code: o app pega a senha direto.
    if (url.pathname === '/api/local-pair') {
      if (!isLocal(req)) return send(res, 403, { error: 'Só no próprio notebook' });
      return send(res, 200, { token: secret.token });
    }

    // Rotas públicas (sem senha): não revelam nada nem executam nada.
    if (url.pathname === '/health') return send(res, 200, { ok: true });
    if (url.pathname === '/info.json') {
      return send(res, 200, { httpPort: PORT, httpsPort: HTTPS_PORT, caFingerprint: certs.caFingerprint() });
    }
    if (url.pathname === '/deckboard-ca.crt') {
      res.writeHead(200, {
        'Content-Type': 'application/x-x509-ca-cert',
        'Content-Disposition': 'attachment; filename="deckboard-ca.crt"',
        'Cache-Control': 'no-store',
      });
      return res.end(certs.caDer());
    }

    if (!url.pathname.startsWith('/api/')) return serveStatic(res, url.pathname);

    if (isBlocked(ip)) return send(res, 429, { error: 'Muitas tentativas com senha errada. Aguarde 10 minutos.' });
    if (!tokenOk(req.headers['x-deck-token'])) {
      registerFailure(ip);
      return send(res, 401, { error: 'Senha de pareamento inválida' });
    }
    failures.delete(ip);

    if (url.pathname === '/api/ping' && req.method === 'GET') {
      return send(res, 200, { ok: true, host: os.hostname() });
    }

    if (url.pathname === '/api/config' && req.method === 'GET') {
      return send(res, 200, config);
    }

    if (url.pathname === '/api/config' && req.method === 'PUT') {
      const next = validateConfig(await readBody(req));
      await saveConfig(next);
      return send(res, 200, { ok: true });
    }

    if (url.pathname === '/api/config/reset' && req.method === 'POST') {
      await saveConfig(JSON.parse(await fsp.readFile(DEFAULT_CONFIG, 'utf8')));
      return send(res, 200, config);
    }

    if (url.pathname === '/api/run' && req.method === 'POST') {
      const body = await readBody(req);
      let action = body.action;
      if (!action && body.buttonId) {
        for (const p of config.pages) {
          const b = p.buttons.find((x) => x.id === body.buttonId);
          if (b) { action = b.action; break; }
        }
      }
      if (!action) return send(res, 400, { ok: false, error: 'Botão não encontrado' });
      const started = Date.now();
      try {
        await executeAction(action);
        return send(res, 200, { ok: true, ms: Date.now() - started });
      } catch (err) {
        console.warn('  ⚠️  Falha na ação:', err.message);
        return send(res, 200, { ok: false, error: err.message });
      }
    }

    return send(res, 404, { error: 'Rota desconhecida' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

function onListenError(port) {
  return (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n❌ A porta ${port} já está em uso. O Deck Board já está aberto em outra janela?\n`);
    } else {
      console.error(err);
    }
    process.exit(1);
  };
}

const server = http.createServer(handler);
server.on('error', onListenError(PORT));

const tls = currentCert();
const secureServer = https.createServer({ key: tls.key, cert: tls.cert }, handler);
secureServer.on('error', onListenError(HTTPS_PORT));
secureServer.on('tlsClientError', () => {}); // celular sem o certificado instalado: normal, ignora

attachTouchpad([server, secureServer], { tokenOk, isBlocked, registerFailure });

// Se o IP do notebook mudar (outra rede Wi-Fi), gera um certificado novo sem reiniciar.
setInterval(() => {
  try {
    const next = currentCert();
    if (next.changed) {
      secureServer.setSecureContext({ key: next.key, cert: next.cert });
      console.log('  🔐 Certificado HTTPS atualizado para o novo endereço de rede.');
    }
  } catch (err) {
    console.error('  ⚠️  Não consegui atualizar o certificado HTTPS:', err.message);
  }
}, 60_000).unref();

await Promise.all([
  new Promise((r) => server.listen(PORT, '0.0.0.0', r)),
  new Promise((r) => secureServer.listen(HTTPS_PORT, '0.0.0.0', r)),
]);

helper.start().catch((e) => console.error('⚠️  ', e.message));
const addrs = lanAddresses();
console.log('\n🎛️  Deck Board rodando!\n');
if (addrs.length) {
  const url = urlFor(addrs[0].address);
  try { console.log(await QRCode.toString(url, { type: 'terminal', small: true })); } catch {}
  console.log('  Aponte a câmera do celular para o QR code acima (mesma rede Wi-Fi).');
  console.log(`  Ou abra no celular: http://${addrs[0].address}:${PORT}  e use a senha: ${secret.token}`);
  if (isPrivateIPv4(addrs[0].address)) console.log(`  App instalável (HTTPS): ${httpsUrl(addrs[0].address)}`);
  if (addrs.length > 1) console.log('  Outros endereços: ' + addrs.slice(1).map((a) => a.address).join(', '));
} else {
  console.log('  ⚠️  Nenhuma rede encontrada. Conecte o notebook ao Wi-Fi.');
}
console.log(`\n  QR code grande no notebook: http://localhost:${PORT}/pair`);
console.log('  Para fechar: Ctrl+C\n');

if (process.argv.includes('--open')) {
  spawn('cmd.exe', ['/c', 'start', '', `http://localhost:${PORT}/pair`], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

function shutdown() {
  helper.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
