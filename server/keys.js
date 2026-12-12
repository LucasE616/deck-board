// Converte atalhos escritos em texto ("ctrl+shift+t") em códigos de tecla virtuais do Windows.

const VK = {
  // modificadores
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, windows: 0x5b, cmd: 0x5b, meta: 0x5b,
  // edição / navegação
  enter: 0x0d, return: 0x0d, esc: 0x1b, escape: 0x1b, tab: 0x09, space: 0x20, espaco: 0x20,
  backspace: 0x08, delete: 0x2e, del: 0x2e, insert: 0x2d, ins: 0x2d,
  home: 0x24, end: 0x23, pageup: 0x21, pgup: 0x21, pagedown: 0x22, pgdn: 0x22,
  up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  cima: 0x26, baixo: 0x28, esquerda: 0x25, direita: 0x27,
  printscreen: 0x2c, prtsc: 0x2c, print: 0x2c, capslock: 0x14, numlock: 0x90, scrolllock: 0x91,
  pause: 0x13, menu: 0x5d, apps: 0x5d,
  // pontuação (layout US/ABNT2 nas teclas comuns)
  plus: 0xbb, mais: 0xbb, '=': 0xbb, minus: 0xbd, menos: 0xbd, '-': 0xbd,
  comma: 0xbc, ',': 0xbc, period: 0xbe, '.': 0xbe,
  // mídia e volume
  playpause: 0xb3, play: 0xb3, next: 0xb0, nexttrack: 0xb0, prev: 0xb1, previous: 0xb1, prevtrack: 0xb1,
  stop: 0xb2, mediastop: 0xb2, volumeup: 0xaf, volup: 0xaf, volumedown: 0xae, voldown: 0xae,
  mute: 0xad, volumemute: 0xad,
  // navegador
  browserback: 0xa6, browserforward: 0xa7, browserrefresh: 0xa8, browserhome: 0xac,
  // teclado numérico
  numpad0: 0x60, numpad1: 0x61, numpad2: 0x62, numpad3: 0x63, numpad4: 0x64,
  numpad5: 0x65, numpad6: 0x66, numpad7: 0x67, numpad8: 0x68, numpad9: 0x69,
  multiply: 0x6a, add: 0x6b, subtract: 0x6d, decimal: 0x6e, divide: 0x6f,
};

for (let i = 1; i <= 24; i++) VK['f' + i] = 0x6f + i; // F1 = 0x70
for (let c = 0; c < 26; c++) VK[String.fromCharCode(97 + c)] = 0x41 + c; // a-z
for (let d = 0; d <= 9; d++) VK[String(d)] = 0x30 + d; // 0-9

/** "ctrl+shift+t" -> [0x11, 0x10, 0x54]. Lança erro se alguma tecla for desconhecida. */
export function parseHotkey(text) {
  const raw = String(text || '').trim().toLowerCase();
  if (!raw) throw new Error('Atalho vazio');
  // "ctrl++" significa ctrl + tecla "+"
  const parts = raw.replace(/\+\+$/, '+plus').split('+').map((p) => p.trim()).filter(Boolean);
  return parts.map((name) => {
    const code = VK[name.replace(/\s+/g, '')];
    if (code === undefined) throw new Error(`Tecla desconhecida: "${name}"`);
    return code;
  });
}

export const KEY_NAMES = Object.keys(VK);
