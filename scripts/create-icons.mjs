// Dependency-free, antialiased PNG/SVG exports from the shared XP Spark geometry.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND_COLORS, BRAND_SHAPES, BRAND_ICON_TRANSFORM, getBrandSvg } from '../src/brand/logo.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rgb = hex => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
const background = rgb(BRAND_COLORS.navy);

function flatten(commands) {
  const points = [];
  for (const [command, ...values] of commands) {
    if (command === 'M' || command === 'L') points.push(values);
    else if (command === 'Q') {
      const [x, y] = points.at(-1);
      const [cx, cy, ex, ey] = values;
      for (let step = 1; step <= 12; step++) {
        const t = step / 12, u = 1 - t;
        points.push([u * u * x + 2 * u * t * cx + t * t * ex,
          u * u * y + 2 * u * t * cy + t * t * ey]);
      }
    }
  }
  // Match the SVG placement while keeping the mark inside the maskable safe area.
  const transform = BRAND_ICON_TRANSFORM;
  return points.map(([x, y]) => [(transform.x + x * transform.scale) / 512, (transform.y + y * transform.scale) / 512]);
}

const polygons = BRAND_SHAPES.map(shape => {
  const points = flatten(shape.commands);
  return { points, color: rgb(BRAND_COLORS[shape.color]),
    minX: Math.min(...points.map(p => p[0])), maxX: Math.max(...points.map(p => p[0])),
    minY: Math.min(...points.map(p => p[1])), maxY: Math.max(...points.map(p => p[1])) };
});

function contains(polygon, x, y) {
  if (x < polygon.minX || x > polygon.maxX || y < polygon.minY || y > polygon.maxY) return false;
  let inside = false;
  const points = polygon.points;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function u32(n) {
  const b = Buffer.allocUnsafe(4);
  b.writeUInt32BE(n);
  return b;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const t = Buffer.from(type, "ascii");
  return Buffer.concat([u32(data.length), t, data, u32(crc32(Buffer.concat([t, data])))]);
}

export function makeIcon(size) {
  const samples = 4, count = samples * samples;
  const raw = Buffer.alloc(size * (1 + size * 4));
  let offset = 0;
  for (let y = 0; y < size; y++) {
    raw[offset++] = 0;
    for (let x = 0; x < size; x++) {
      const total = [0, 0, 0];
      for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++) {
        const px = (x + (sx + 0.5) / samples) / size;
        const py = (y + (sy + 0.5) / samples) / size;
        let color = background;
        for (const polygon of polygons) if (contains(polygon, px, py)) color = polygon.color;
        for (let channel = 0; channel < 3; channel++) total[channel] += color[channel];
      }
      for (let channel = 0; channel < 3; channel++) raw[offset++] = Math.round(total[channel] / count);
      raw[offset++] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // Eight-bit RGBA with an opaque maskable background.

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), // PNG signature
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(Buffer.from(raw))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export function generateIcons() {
  const publicDir = join(root, 'public');
  const brandDir = join(publicDir, 'brand');
  mkdirSync(brandDir, { recursive: true });
  for (const size of [192, 512]) writeFileSync(join(publicDir, `pwa-${size}x${size}.png`), makeIcon(size));
  writeFileSync(join(publicDir, 'apple-touch-icon.png'), makeIcon(180));
  writeFileSync(join(publicDir, 'icon.svg'), getBrandSvg({ icon: true }));
  writeFileSync(join(brandDir, 'leveld-app-icon.svg'), getBrandSvg({ icon: true }));
  writeFileSync(join(brandDir, 'leveld-mark.svg'), getBrandSvg());
  console.log('Generated XP Spark SVG, PWA and Apple icons.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) generateIcons();
