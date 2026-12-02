// Client-side text extraction for uploaded files (used to give Compass and reviewers readable text).
// No dependencies, except pdf.js which is lazy-loaded from jsdelivr only when a PDF is uploaded.
const MAX = 60000;
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

const clip = (s) => String(s || '').replace(/\u0000/g, '').slice(0, MAX);
const ext = (name) => (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1]?.toLowerCase() || '';

export async function extractText(file) {
  if (!file) return '';
  const e = ext(file.name);
  const type = file.type || '';
  try {
    if (['txt', 'md', 'markdown', 'csv', 'json'].includes(e) || /^text\//.test(type) || type === 'application/json') {
      return clip(await file.text());
    }
    if (e === 'docx' || type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      return clip(await docxText(await file.arrayBuffer()));
    }
    if (e === 'pdf' || type === 'application/pdf') return clip(await pdfText(file));
  } catch (err) {
    console.warn('Text extraction failed for', file.name, err);
  }
  return '';
}

// ---------- DOCX: read the zip central directory, inflate word/document.xml ----------
export async function docxText(buf) {
  const xml = await unzipEntry(buf, 'word/document.xml');
  if (!xml) return '';
  return docxXmlToText(xml);
}

async function unzipEntry(buf, wanted) {
  const v = new DataView(buf);
  const bytes = new Uint8Array(buf);
  // End of central directory record: signature 0x06054b50, at least 22 bytes from the end (comment up to 64 KB).
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= bytes.length; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const localOff = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (name === wanted) {
      if (v.getUint32(localOff, true) !== 0x04034b50) throw new Error('Bad local header');
      const start = localOff + 30 + v.getUint16(localOff + 26, true) + v.getUint16(localOff + 28, true);
      const data = bytes.subarray(start, start + csize);
      if (method === 0) return dec.decode(data);
      if (method !== 8) throw new Error('Unsupported zip compression');
      if (typeof DecompressionStream === 'undefined') throw new Error('No DecompressionStream');
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(stream).text();
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return '';
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, g) => {
    if (g[0] === '#') {
      const code = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      try { return String.fromCodePoint(code); } catch { return m; }
    }
    return ENT[g.toLowerCase()] ?? m;
  });
}

export function docxXmlToText(xml) {
  const text = xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:(br|cr)\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(text).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- PDF via pdf.js (lazy, optional) ----------
let pdfjsPromise = null;
function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.race([
      import(/* @vite-ignore */ PDFJS),
      new Promise((_, rej) => setTimeout(() => rej(new Error('pdf.js load timeout')), 15000)),
    ]).then((lib) => { lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; return lib; })
      .catch((e) => { pdfjsPromise = null; throw e; });
  }
  return pdfjsPromise;
}

async function pdfText(file) {
  try {
    const lib = await loadPdfJs();
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    let out = '';
    for (let i = 1; i <= doc.numPages && out.length < MAX; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      out += tc.items.map((it) => (it.str || '') + (it.hasEOL ? '\n' : ' ')).join('') + '\n\n';
    }
    return out.trim();
  } catch (e) {
    console.warn('PDF text extraction unavailable:', e && e.message);
    return '';
  }
}
