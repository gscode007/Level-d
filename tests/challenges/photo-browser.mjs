import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { validatePhoto } from '../../src/challenges/service.js';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= resolve('.challenge-tool-cache/browsers');
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || resolve('.challenge-tool-cache/_npx/ca838565d21e1028/node_modules/playwright'));
const heicPath = resolve('.challenge-tool-cache/photos/example.heic');
await mkdir(resolve('.challenge-tool-cache/photos'), { recursive: true });
try { await access(heicPath); } catch {
  // Public libheif decoder fixture; never a participant's photo.
  const response = await fetch('https://raw.githubusercontent.com/strukturag/libheif/master/examples/example.heic');
  assert.equal(response.status, 200); await writeFile(heicPath, Buffer.from(await response.arrayBuffer()));
}
const heic = await readFile(heicPath);
const server = await createServer({ server: { host: '127.0.0.1', port: 5177, strictPort: true } });
await server.listen();
try {
  for (const [engine, browserType, options] of [['Chrome', chromium, { channel: 'chrome' }], ['WebKit', webkit, {}]]) {
    const browser = await browserType.launch({ headless: true, ...options });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const errors = []; page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(60000);
      await page.goto('http://127.0.0.1:5177/tests/challenges/photo.html');
      const input = page.getByLabel('Private photo proof');
      assert.ok((await input.getAttribute('accept')).includes('.heic'));
      const generated = await page.evaluate(() => {
        const canvas = document.createElement('canvas'); canvas.width = 2400; canvas.height = 1800;
        const ctx = canvas.getContext('2d'); const pixels = ctx.createImageData(canvas.width, canvas.height);
        let seed = 17;
        for (let i = 0; i < pixels.data.length; i += 4) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; pixels.data[i] = seed & 255; pixels.data[i + 1] = (seed >>> 8) & 255; pixels.data[i + 2] = (seed >>> 16) & 255; pixels.data[i + 3] = 255; }
        ctx.putImageData(pixels, 0, 0); const large = canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
        canvas.width = 96; canvas.height = 48; ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 96, 24); ctx.fillStyle = 'blue'; ctx.fillRect(0, 24, 96, 24);
        return { large, portrait: canvas.toDataURL('image/jpeg', 0.95).split(',')[1] };
      });
      const large = Buffer.from(generated.large, 'base64'); assert.ok(large.length > 163840);
      await input.setInputFiles({ name: 'iphone-large.jpg', mimeType: 'image/jpeg', buffer: large });
      await page.getByRole('img', { name: 'Selected completion proof' }).waitFor();
      await page.getByRole('button', { name: 'Record completion', exact: true }).click();
      let saved = await page.evaluate(() => window.savedPhoto);
      validatePhoto({ image: saved }); assert.ok(saved.startsWith('data:image/jpeg;base64,'));
      await page.getByRole('button', { name: 'Open photo form' }).click();
      await input.setInputFiles({ name: 'IMG_1001.HEIC', mimeType: '', buffer: heic });
      await page.getByRole('img', { name: 'Selected completion proof' }).waitFor();
      await page.screenshot({ path: `test-results/challenges/iphone-photo-${engine.toLowerCase()}.png`, fullPage: true });
      await page.getByRole('button', { name: 'Record completion', exact: true }).click();
      saved = await page.evaluate(() => window.savedPhoto); validatePhoto({ image: saved });
      await page.getByRole('button', { name: 'Open photo form' }).click();
      // EXIF orientation 6: a 96x48 camera image must display as 48x96.
      const jpeg = Buffer.from(generated.portrait, 'base64');
      const exif = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex');
      const portrait = Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]);
      await input.setInputFiles({ name: 'slow-first.jpg', mimeType: 'image/jpeg', buffer: large });
      await input.setInputFiles({ name: 'latest-portrait.jpg', mimeType: 'image/jpeg', buffer: portrait });
      await page.waitForFunction(() => { const image = document.querySelector('.ch-proof'); return image?.naturalWidth === 48 && image.naturalHeight === 96; });
      await page.getByRole('button', { name: 'Record completion', exact: true }).click();
      saved = await page.evaluate(() => window.savedPhoto); validatePhoto({ image: saved });
      const resultDimensions = await page.evaluate(async data => { const image = new Image(); image.src = data; await image.decode(); return [image.naturalWidth, image.naturalHeight]; }, saved);
      assert.deepEqual(resultDimensions, [48, 96]);
      await page.getByRole('button', { name: 'Open photo form' }).click();
      await input.setInputFiles({ name: 'broken.heic', mimeType: 'image/heic', buffer: Buffer.from('not an image') });
      await page.getByRole('alert').waitFor(); assert.equal(await page.getByRole('button', { name: 'Record completion', exact: true }).isEnabled(), false);
      assert.equal(await input.inputValue(), ''); assert.deepEqual(errors, []);
      console.log(`PASS ${engine}: large JPEG compression, real HEIC without MIME, EXIF orientation, rapid reselection, invalid-file recovery; all saved proof passes the server limit.`);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
