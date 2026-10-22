// Multi-resolution PNG-backed ICOs for the Windows app/tray and browser fallback.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeIcon } from './create-icons.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');

function makeIco(sizes) {
  const images = sizes.map(size => ({ size, png: makeIcon(size) }));
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + index * 16;
    header[entry] = header[entry + 1] = size === 256 ? 0 : size;
    header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8); header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(image => image.png)]);
}

mkdirSync(join(root, 'build-assets'), { recursive: true });
mkdirSync(join(root, 'public'), { recursive: true });
writeFileSync(join(root, 'build-assets', 'icon.ico'), makeIco([16, 24, 32, 48, 64, 128, 256]));
writeFileSync(join(root, 'public', 'favicon.ico'), makeIco([16, 32, 48]));
console.log('Generated XP Spark Windows/tray ICO and browser favicon.');
