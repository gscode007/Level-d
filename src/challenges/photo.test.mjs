import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSourcePhoto, fitPhoto, MAX_SOURCE_PHOTO_BYTES, MAX_PROOF_PHOTO_BYTES } from './photo.js';
test('phone photos above the old limit and HEIC with missing MIME type are accepted', () => {
  for (const file of [{ name: 'IMG_001.HEIC', type: '', size: 5000000 }, { name: 'IMG_001.HEIF', type: 'application/octet-stream', size: 3000000 }, { name: 'photo.JPG', type: 'image/jpeg', size: 8000000 }]) assert.doesNotThrow(() => validateSourcePhoto(file));
  assert.equal(MAX_PROOF_PHOTO_BYTES, 163840);
});
test('empty, oversized and unsupported source files fail with actionable errors', () => {
  assert.throws(() => validateSourcePhoto({ name: 'icloud.heic', size: 0 }), /downloading/);
  assert.throws(() => validateSourcePhoto({ name: 'large.heic', size: MAX_SOURCE_PHOTO_BYTES + 1 }), /30 MB/);
  assert.throws(() => validateSourcePhoto({ name: 'movie.mov', type: 'video/quicktime', size: 800 }), /Choose a photo/);
  assert.throws(() => validateSourcePhoto({ name: 'document.pdf', type: 'application/pdf', size: 800 }), /Choose a photo/);
});
test('phone resizing preserves portrait/landscape aspect ratio and never enlarges small photos', () => {
  assert.deepEqual(fitPhoto(4032, 3024), { width: 1600, height: 1200 });
  assert.deepEqual(fitPhoto(3024, 4032), { width: 1200, height: 1600 });
  assert.deepEqual(fitPhoto(48, 96), { width: 48, height: 96 });
  for (const size of [[0, 0], [Infinity, 1], [10000, 10000]]) assert.throws(() => fitPhoto(...size), /smaller photo/);
});
