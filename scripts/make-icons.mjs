// Draws the CampusBook icon (two floor slabs + a location pin) and writes the
// PNG sizes a PWA needs, plus icon.svg. No dependencies: a tiny rasteriser
// with 4×4 supersampling and Node's zlib for PNG encoding.
//   node scripts/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [255, 255, 255];
const SLAB_TOP = [17, 17, 20];      // Floor 2: near-black
const SLAB_SIDE = [70, 70, 78];
const SLAB2_TOP = [226, 226, 231];  // Floor 1: light grey
const SLAB2_SIDE = [190, 190, 198];
const PIN = [37, 99, 235];          // accent blue
const PIN_DARK = [255, 255, 255];

// Shapes in a 512×512 design space, painted in order.
const poly = (pts, color) => ({ type: 'poly', pts, color });
const circle = (cx, cy, r, color) => ({ type: 'circle', cx, cy, r, color });

function shapes() {
  const slab = (cy, top, side) => [
    poly([[106, cy], [256, cy + 70], [256, cy + 92], [106, cy + 22]], side),
    poly([[256, cy + 70], [406, cy], [406, cy + 22], [256, cy + 92]], side.map((v) => v - 18)),
    poly([[106, cy], [256, cy - 70], [406, cy], [256, cy + 70]], top),
  ];
  return [
    ...slab(318, SLAB2_TOP, SLAB2_SIDE), // Floor 1
    ...slab(236, SLAB_TOP, SLAB_SIDE), // Floor 2
    poly([[222, 196], [290, 196], [256, 252]], PIN), // pin tip
    circle(256, 168, 46, PIN),
    circle(256, 168, 18, PIN_DARK),
  ];
}

function inside(sh, x, y) {
  if (sh.type === 'circle') return (x - sh.cx) ** 2 + (y - sh.cy) ** 2 <= sh.r ** 2;
  let c = false;
  const p = sh.pts;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  }
  return c;
}

function insideRoundRect(x, y, r) {
  const cx = Math.min(Math.max(x, r), 512 - r);
  const cy = Math.min(Math.max(y, r), 512 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function render(size, { radius = 0, scale = 1 } = {}) {
  const S = 4;
  const list = shapes();
  const px = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let pxl = 0; pxl < size; pxl++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const X = ((pxl + (sx + 0.5) / S) / size) * 512;
          const Y = ((py + (sy + 0.5) / S) / size) * 512;
          if (radius && !insideRoundRect(X, Y, radius)) continue;
          // shrink artwork toward the centre for maskable safe zone
          const x = 256 + (X - 256) / scale;
          const y = 256 + (Y - 256) / scale;
          let col = BG;
          for (const sh of list) if (inside(sh, x, y)) col = sh.color;
          r += col[0]; g += col[1]; b += col[2]; a += 1;
        }
      }
      const n = S * S;
      const o = (py * size + pxl) * 4;
      if (a) {
        px[o] = Math.round(r / a);
        px[o + 1] = Math.round(g / a);
        px[o + 2] = Math.round(b / a);
      }
      px[o + 3] = Math.round((a / n) * 255);
    }
  }
  return px;
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const byte of buf) c = CRC[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = new URL('../icons/', import.meta.url);
mkdirSync(out, { recursive: true });
const write = (name, size, opt) => writeFileSync(new URL(name, out), png(size, render(size, opt)));

write('icon-512.png', 512, { radius: 112 });
write('icon-192.png', 192, { radius: 112 });
write('icon-32.png', 32, { radius: 96 });
write('maskable-512.png', 512, { scale: 0.82 }); // full bleed; artwork inside the safe circle
write('apple-touch-icon.png', 180, {}); // iOS rounds the corners itself

// Same drawing as SVG (used for the favicon and header logo).
const hex = (c) => `#${c.map((v) => Math.max(0, v).toString(16).padStart(2, '0')).join('')}`;
const svgShapes = shapes()
  .map((s) =>
    s.type === 'circle'
      ? `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r}" fill="${hex(s.color)}"/>`
      : `<polygon points="${s.pts.map((p) => p.join(',')).join(' ')}" fill="${hex(s.color)}"/>`,
  )
  .join('');
writeFileSync(
  new URL('icon.svg', out),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${hex(BG)}"/>${svgShapes}</svg>\n`,
);
console.log('Icons written to icons/');
