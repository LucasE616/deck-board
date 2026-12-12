// Executa as ações dos botões no Windows.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import readline from 'node:readline';
import { parseHotkey } from './keys.js';

const HELPER_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'helper.ps1');
const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Processo PowerShell que fica aberto para responder rápido (teclas, texto, abrir programas). */
class WindowsHelper {
  proc = null;
  ready = null;
  pending = new Map();
  nextId = 1;

  start() {
    if (this.proc) return this.ready;
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', HELPER_SCRIPT],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    this.proc = proc;
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d; });

    this.ready = new Promise((resolve, reject) => {
      readline.createInterface({ input: proc.stdout }).on('line', (line) => {
        if (line.trim() === 'ready') return resolve();
        const m = line.match(/^(\d+) (ok|err)(?: (.*))?$/);
        const job = m && this.pending.get(m[1]);
        if (!job) return;
        this.pending.delete(m[1]);
        if (m[2] === 'ok') job.resolve();
        else job.reject(new Error(m[3] || 'Erro no Windows'));
      });
      proc.on('error', reject);
      proc.on('exit', () => {
        if (this.proc === proc) this.proc = null;
        for (const job of this.pending.values()) job.reject(new Error('O ajudante do Windows fechou'));
        this.pending.clear();
        reject(new Error('O ajudante do Windows não iniciou. ' + stderr.trim()));
      });
    });
    this.ready.catch(() => {});
    return this.ready;
  }

  async send(op, ...args) {
    await this.start();
    if (!this.proc) throw new Error('O ajudante do Windows não está rodando');
    const id = String(this.nextId++);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('O Windows demorou demais para responder'));
      }, 15000);
      this.pending.set(id, {
        resolve: () => { clearTimeout(timer); resolve(); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.proc.stdin.write([id, op, ...args].join(' ') + '\n');
    });
  }

  /** Envia sem esperar resposta (mouse do touchpad: dezenas de comandos por segundo). */
  fire(op, ...args) {
    if (!this.proc) { this.start().catch(() => {}); return false; }
    this.proc.stdin.write(['0', op, ...args].join(' ') + '\n');
    return true;
  }

  /** Quantos bytes ainda estão na fila para o ajudante (para não acumular atraso). */
  get backlog() {
    return this.proc ? this.proc.stdin.writableLength : 0;
  }

  stop() {
    if (this.proc) this.proc.kill();
  }
}

export const helper = new WindowsHelper();

/** Inicia um programa separado do servidor (não espera terminar). */
function launch(file, args, { hidden = true, verbatim = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: hidden,
      windowsVerbatimArguments: verbatim,
    });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

function runCommand(command, shell = 'powershell', hidden = true) {
  if (!command || !String(command).trim()) throw new Error('Comando vazio');
  if (shell === 'cmd') {
    return launch('cmd.exe', ['/d', '/s', '/c', `"${command}"`], { hidden, verbatim: true });
  }
  const encoded = Buffer.from(String(command), 'utf16le').toString('base64');
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass'];
  if (!hidden) args.push('-NoExit');
  args.push('-EncodedCommand', encoded);
  return launch('powershell.exe', args, { hidden });
}

const SYSTEM = {
  lock: () => launch('rundll32.exe', ['user32.dll,LockWorkStation']),
  sleep: () => runCommand(
    "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)",
  ),
  hibernate: () => launch('shutdown.exe', ['/h']),
  shutdown: () => launch('shutdown.exe', ['/s', '/t', '0']),
  restart: () => launch('shutdown.exe', ['/r', '/t', '0']),
  logoff: () => launch('shutdown.exe', ['/l']),
  monitoroff: () => helper.send('monitoroff'),
};

export const ACTION_TYPES = ['hotkey', 'text', 'open', 'command', 'system', 'sequence', 'wait'];

/** Executa uma ação. Formatos aceitos estão descritos no README. */
export async function executeAction(action, depth = 0) {
  if (!action || typeof action !== 'object') throw new Error('Ação inválida');
  if (depth > 5) throw new Error('Sequência aninhada demais');

  switch (action.type) {
    case 'hotkey':
    case 'media':
      return helper.send('keys', parseHotkey(action.keys).join(','));

    case 'text': {
      let text = String(action.text ?? '');
      if (action.enter) text += '\n';
      if (!text) throw new Error('Texto vazio');
      return helper.send('text', b64(text));
    }

    case 'open': {
      const target = String(action.target ?? '').trim();
      if (!target) throw new Error('Informe o que abrir (programa, pasta ou link)');
      const args = String(action.args ?? '').trim();
      return args ? helper.send('open', b64(target), b64(args)) : helper.send('open', b64(target));
    }

    case 'command':
      return runCommand(action.command, action.shell, action.hidden !== false);

    case 'system': {
      const fn = SYSTEM[action.command];
      if (!fn) throw new Error(`Comando de sistema desconhecido: ${action.command}`);
      return fn();
    }

    case 'sequence': {
      const steps = Array.isArray(action.steps) ? action.steps : [];
      if (!steps.length) throw new Error('Sequência sem passos');
      for (const step of steps) await executeAction(step, depth + 1);
      return;
    }

    case 'wait':
      return sleep(Math.min(Math.max(Number(action.ms) || 0, 0), 30000));

    default:
      throw new Error(`Tipo de ação desconhecido: ${action.type}`);
  }
}
