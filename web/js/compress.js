// Upload compression (no libraries). Saves free Supabase storage.
// - Photos (jpeg, png, webp, heic where the browser can decode them): resized to at most 1600 px on the long side
//   and re-encoded as JPEG (quality 0.8), kept only if that is smaller.
// - Plain text, csv, md and json over 200 KB: gzip via CompressionStream into "name.gz" (mime application/gzip).
// - PDF, docx and everything else: stored as they are (already compressed or not worth it).
// Downloads: call maybeDecompress(blob, path) to get the original bytes back.

const IMG_TYPE = /^image\/(jpeg|jpg|png|webp|heic|heif)$/i;
const IMG_EXT = /\.(jpe?g|png|webp|heic|heif)$/i;
const TEXT_TYPE = /^(text\/(plain|csv|markdown|x-markdown)|application\/json)$/i;
const TEXT_EXT = /\.(txt|csv|md|markdown|json)$/i;
const MAX_SIDE = 1600;
const GZIP_OVER = 200 * 1024;
export const MAX_UNZIPPED = 50 * 1024 * 1024;

async function resizeImage(file) {
  if (typeof createImageBitmap === 'undefined') return null;
  const bmp = await createImageBitmap(file).catch(() => null); // HEIC decodes only in some browsers
  if (!bmp) return null;
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)); const h = Math.max(1, Math.round(bmp.height * k));
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // JPEG has no transparency: use a white page
  ctx.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.8));
  if (!blob || blob.size >= file.size) return null;
  const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
  return new File([blob], name, { type: 'image/jpeg' });
}

async function gzip(file) {
  if (typeof CompressionStream === 'undefined') return null;
  const blob = await new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return blob.size < file.size ? blob : null;
}

export const isImageFile = (file) => IMG_TYPE.test(file.type || '') || (!file.type && IMG_EXT.test(file.name));
export const isTextFile = (file) => TEXT_TYPE.test(file.type || '') || TEXT_EXT.test(file.name);

/** Returns { blob, name, mime, storedName, compressed, originalSize } ready to upload. Extract text BEFORE calling this. */
export async function compressFile(file) {
  const base = { blob: file, name: file.name, mime: file.type || 'application/octet-stream', storedName: file.name, compressed: false, originalSize: file.size };
  try {
    if (isImageFile(file)) {
      const img = await resizeImage(file);
      return img ? { ...base, blob: img, name: img.name, storedName: img.name, mime: 'image/jpeg', compressed: true } : base;
    }
    if (isTextFile(file) && file.size > GZIP_OVER) {
      const gz = await gzip(file);
      if (gz) {
        const name = file.name + '.gz';
        return { ...base, blob: new File([gz], name, { type: 'application/gzip' }), name, storedName: name, mime: 'application/gzip', compressed: true };
      }
    }
  } catch { /* fall back to the original file */ }
  return base;
}

/** If the stored path or name ends in .gz, return the decompressed original; otherwise the blob unchanged. */
export async function maybeDecompress(blob, path, mime = '') {
  if (!/\.gz$/i.test(String(path)) || typeof DecompressionStream === 'undefined') return blob;
  const orig = originalMime(String(path).replace(/\.gz$/i, ''), mime);
  // Uploads are at most 10 MB, but gzip can expand ~1000x: stop at MAX_UNZIPPED so a crafted .gz cannot exhaust memory.
  const chunks = []; let total = 0; let reader;
  try {
    reader = blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_UNZIPPED) { reader.cancel().catch(() => {}); throw new Error('too-big'); }
      chunks.push(value);
    }
  } catch (e) {
    if (e && e.message === 'too-big') throw new Error('This compressed file expands to more than 50 MB, so it was not opened.');
    return blob;
  }
  return new Blob(chunks, { type: orig });
}

/** The type of the original file inside a .gz (from its name), for text-only inline viewing. */
export function originalMime(name, mime = '') {
  const n = String(name || '').replace(/\.gz$/i, '').toLowerCase();
  if (n.endsWith('.csv')) return 'text/csv';
  if (n.endsWith('.md') || n.endsWith('.markdown')) return 'text/markdown';
  if (n.endsWith('.json')) return 'application/json';
  if (n.endsWith('.txt')) return 'text/plain';
  return mime && !/gzip/i.test(mime) ? mime : 'application/octet-stream';
}

/** Display name without the storage .gz suffix. */
export const displayName = (name) => String(name || '').replace(/\.gz$/i, '');
