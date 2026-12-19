// يولّد أيقونات PWA بدون أي مكتبات خارجية (PNG عبر zlib المدمج في Node).
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function png(width, height, pixels) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    pixels.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function drawIcon(size, maskable) {
  const pixels = Buffer.alloc(size * size * 4);
  const center = size / 2;
  const radius = maskable ? size * 0.34 : size * 0.44;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x - center + 0.5;
      const dy = y - center + 0.5;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const angle = Math.atan2(dy, dx);
      const index = (y * size + x) * 4;

      // خلفية متدرجة داكنة
      const bgMix = y / size;
      let r = Math.round(7 + bgMix * 10);
      let g = Math.round(11 + bgMix * 12);
      let b = Math.round(20 + bgMix * 26);

      if (distance <= radius) {
        r = 13;
        g = 20;
        b = 36;

        // حلقات الرادار
        const ring = Math.abs((distance / radius) * 3 - Math.round((distance / radius) * 3));
        if (ring < 0.045) {
          r = 34;
          g = 60;
          b = 92;
        }

        // شعاع دوّار
        const sweep = (Math.sin(angle - 0.6) + 1) / 2;
        if (sweep > 0.86 && distance < radius) {
          r = Math.round(r + 40 * sweep);
          g = Math.round(g + 120 * sweep);
          b = Math.round(b + 160 * sweep);
        }

        // نقاط إشارات
        const blips = [
          [0.45, 0.9],
          [2.2, 0.62],
          [4.0, 0.78],
          [5.4, 0.5]
        ];
        for (const [blipAngle, blipRadius] of blips) {
          const bx = Math.cos(blipAngle) * radius * blipRadius;
          const by = Math.sin(blipAngle) * radius * blipRadius;
          const d = Math.sqrt((dx - bx) ** 2 + (dy - by) ** 2);
          if (d < size * 0.022) {
            r = 56;
            g = 189;
            b = 248;
          }
        }

        if (distance > radius - 1.5) {
          r = 56;
          g = 189;
          b = 248;
        }
      }

      pixels[index] = r;
      pixels[index + 1] = g;
      pixels[index + 2] = b;
      pixels[index + 3] = 255;
    }
  }
  return png(size, size, pixels);
}

const outDir = join(process.cwd(), 'public', 'icons');
mkdirSync(outDir, { recursive: true });
mkdirSync(dirname(join(outDir, 'x')), { recursive: true });

for (const size of [192, 512]) {
  writeFileSync(join(outDir, `icon-${size}.png`), drawIcon(size, false));
}
writeFileSync(join(outDir, 'icon-maskable-512.png'), drawIcon(512, true));
writeFileSync(join(process.cwd(), 'public', 'apple-touch-icon.png'), drawIcon(180, false));

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs>
    <radialGradient id="g" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#12213b"/>
      <stop offset="100%" stop-color="#070b14"/>
    </radialGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#g)"/>
  <circle cx="32" cy="32" r="22" fill="none" stroke="#22304b" stroke-width="1.4"/>
  <circle cx="32" cy="32" r="14" fill="none" stroke="#22304b" stroke-width="1.2"/>
  <circle cx="32" cy="32" r="6" fill="none" stroke="#22304b" stroke-width="1"/>
  <path d="M32 32 L32 10 A22 22 0 0 1 50 22 Z" fill="#38bdf8" opacity="0.35"/>
  <circle cx="42" cy="24" r="2.4" fill="#38bdf8"/>
  <circle cx="24" cy="42" r="2" fill="#22d3ee"/>
</svg>
`;
writeFileSync(join(process.cwd(), 'public', 'favicon.svg'), svg);
console.log('icons written');
