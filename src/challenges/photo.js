export const MAX_SOURCE_PHOTO_BYTES = 30 * 1024 * 1024;
export const MAX_PROOF_PHOTO_BYTES = 160 * 1024;
const supported = /\.(jpe?g|jfif|png|webp|gif|avif|bmp|heic|heif)$/i;
export function validateSourcePhoto(file) {
  if (!file || !file.size) throw new Error('Choose a photo that has finished downloading from your photo library.');
  if (file.size > MAX_SOURCE_PHOTO_BYTES) throw new Error('Choose a photo smaller than 30 MB.');
  if (!supported.test(file.name || '') && !/^image\/(jpeg|png|webp|gif|avif|bmp|heic|heif)(-sequence)?$/i.test(file.type || '')) throw new Error('Choose a photo, such as JPEG, PNG or an iPhone HEIC photo.');
}
export function fitPhoto(width, height, edge = 1600) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width * height > 80000000) throw new Error('This photo could not be resized. Choose a smaller photo.');
  const scale = Math.min(1, edge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
async function isHeic(file) {
  if (/\.(heic|heif)$/i.test(file.name || '') || /^image\/(heic|heif)/i.test(file.type || '')) return true;
  const header = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const text = String.fromCharCode(...header);
  return text.slice(4, 8) === 'ftyp' && !/avif|avis/.test(text) && /heic|heix|hevc|hevx|mif1|msf1/.test(text);
}
function decodePhoto(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob); const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Photo could not be decoded.')); };
    image.src = url;
  });
}
async function decodeSource(file) {
  // Modern iPhone Safari decodes HEIC natively. Load the fallback only when needed.
  try { return await decodePhoto(file); }
  catch {
    if (!await isHeic(file)) throw new Error('This photo could not be opened. Try choosing it again after it downloads from iCloud.');
    try {
      const { heicTo } = await import('heic-to/csp');
      const jpeg = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.9 });
      return await decodePhoto(jpeg);
    } catch { throw new Error('This iPhone photo could not be converted. Reconnect and choose it again, or choose a JPEG photo.'); }
  }
}
const encode = (canvas, quality) => new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Photo could not be resized. Choose another photo.')), 'image/jpeg', quality));
const asDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Photo could not be read. Choose it again.')); reader.readAsDataURL(blob);
});
export async function preparePhoto(file) {
  validateSourcePhoto(file);
  const image = await decodeSource(file); const canvas = document.createElement('canvas');
  try {
    for (const edge of [1600, 1280, 1024, 800, 640, 512, 384]) {
      const size = fitPhoto(image.naturalWidth, image.naturalHeight, edge);
      canvas.width = size.width; canvas.height = size.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Photo processing is unavailable. Reopen the app and try again.');
      context.fillStyle = '#fff'; context.fillRect(0, 0, size.width, size.height);
      // Image decoding respects phone orientation; the raster copy strips EXIF/GPS.
      context.drawImage(image, 0, 0, size.width, size.height);
      for (const quality of [0.86, 0.72, 0.58, 0.44]) {
        const blob = await encode(canvas, quality);
        if (blob.size <= MAX_PROOF_PHOTO_BYTES) return await asDataUrl(blob);
      }
    }
    throw new Error('This photo could not be made small enough. Choose a different photo.');
  } finally { canvas.width = 1; canvas.height = 1; image.src = ''; }
}
