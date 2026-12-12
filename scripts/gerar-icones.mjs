// Gera os ícones PNG do app (public/icons/) a partir do mesmo desenho do public/icon.svg.
// Sem dependências: desenha os quadrados com antisserrilhado e codifica o PNG na mão.
// Uso: node scripts/gerar-icones.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
// Cores do lucasemanuel.com.br: fundo #08070b, teclas #1a1920 com borda #25242c, destaque âmbar #ffbb00.
const BG = [0x08, 0x07, 0x0b];
const KEY = { face: [0x1a, 0x19, 0x20], edge: [0x2e, 0x2d, 0x37], depth: [0x25, 0x24, 0x2c] };
const ACCENT = { face: [0xff, 0xbb, 0x00], edge: [0xff, 0xcc, 0x40], depth: [0xa6, 0x7a, 0x00] };
const TILES = [
  { x: 96, y: 88, ...ACCENT },
  { x: 272, y: 88, ...KEY },
  { x: 96, y: 264, ...KEY },
  { x: 272, y: 264, ...KEY },
];
const SIZE = 144;
const RADIUS = 30;
const DEPTH = 14; // "altura" da tecla, como o kbd do site
const LINE = 5;   // espessura da borda

function inRoundRect(px, py, x, y, w, h, r) {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

/** Cor no ponto (x, y) do desenho de 512×512. */
function sample(x, y, { maskable, rounded }) {
  // ícone "maskable": fundo cheio e quadrados menores, dentro da área segura (círculo de 80%)
  const k = maskable ? 0.8 : 1;
  const ux = 256 + (x - 256) / k;
  const uy = 256 + (y - 256) / k;
  for (const t of TILES) {
    if (inRoundRect(ux, uy, t.x, t.y, SIZE, SIZE, RADIUS)) {
      const inner = inRoundRect(ux, uy, t.x + LINE, t.y + LINE, SIZE - 2 * LINE, SIZE - 2 * LINE, RADIUS - LINE);
      return [...(inner ? t.face : t.edge), 255];
    }
    if (inRoundRect(ux, uy, t.x, t.y + DEPTH, SIZE, SIZE, RADIUS)) return [...t.depth, 255];
  }
  if (rounded && !inRoundRect(x, y, 0, 0, 512, 512, 112)) return [0, 0, 0, 0];
  return [...BG, 255];
}

function render(size, opts) {
  const SS = 4; // 4×4 amostras por pixel
  const data = Buffer.alloc(size * size * 4);
  const scale = 512 / size;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const [cr, cg, cb, ca] = sample((px + (sx + 0.5) / SS) * scale, (py + (sy + 0.5) / SS) * scale, opts);
          r += cr * ca; g += cg * ca; b += cb * ca; a += ca;
        }
      }
      const i = (py * size + px) * 4;
      data[i] = a ? Math.round(r / a) : 0;
      data[i + 1] = a ? Math.round(g / a) : 0;
      data[i + 2] = a ? Math.round(b / a) : 0;
      data[i + 3] = Math.round(a / (SS * SS));
    }
  }
  return data;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, body) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type, 'ascii'), body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bits por canal
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const ICONS = [
  { file: 'icon-192.png', size: 192, rounded: true },
  { file: 'icon-512.png', size: 512, rounded: true },
  { file: 'maskable-192.png', size: 192, maskable: true },
  { file: 'maskable-512.png', size: 512, maskable: true },
  { file: 'apple-touch-icon.png', size: 180 }, // iOS arredonda sozinho; precisa de fundo cheio
];

fs.mkdirSync(OUT, { recursive: true });
for (const icon of ICONS) {
  fs.writeFileSync(path.join(OUT, icon.file), encodePng(icon.size, render(icon.size, icon)));
  console.log('✔', icon.file);
}
