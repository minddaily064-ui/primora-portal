// Shared reader: splits long lesson HTML into short "parts" and polishes tables and callouts.
// Used by the student module player, the reviewer and admin content views, and Library pages.
import { esc, icon, enhanceContent } from './ui.js';

const words = (s) => (String(s || '').trim().match(/\S+/g) || []).length;
const nodeWords = (n) => words(n.textContent);
const isH = (n, tags) => n.nodeType === 1 && tags.includes(n.nodeName);
const MIN_SPLIT = 600;      // sections shorter than this stay in one part
const SOFT = 350; const HARD = 500;

// Split a list of top-level nodes by word count, never inside a block (tables and lists stay whole).
function byWords(nodes) {
  const out = []; let cur = []; let w = 0;
  for (const n of nodes) {
    const nw = nodeWords(n);
    const headingBreak = isH(n, ['H2', 'H3', 'H4', 'H5']) && w >= 150;
    if (cur.length && (headingBreak || (w >= SOFT && w + nw > HARD) || w >= HARD)) {
      const carry = [];
      while (cur.length > 1 && isH(cur[cur.length - 1], ['H2', 'H3', 'H4', 'H5', 'H6'])) carry.unshift(cur.pop());
      out.push(cur); cur = carry; w = carry.reduce((a, x) => a + nodeWords(x), 0);
    }
    cur.push(n); w += nw;
  }
  if (cur.length) out.push(cur);
  // fold a very short tail into the part before it
  if (out.length > 1 && out[out.length - 1].reduce((a, x) => a + nodeWords(x), 0) < 90
      && !out[out.length - 1].some((x) => x.nodeName === 'TABLE')) out[out.length - 2].push(...out.pop());
  return out;
}

/**
 * Split section HTML into parts: [{ title, html, words }].
 * At h4 headings when there are any; otherwise, for long sections, at h2/h3 headings or about every 350 to 500 words.
 */
export function splitParts(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html || '';
  const nodes = [...tpl.content.childNodes].filter((n) => n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim()));
  const total = nodes.reduce((a, n) => a + nodeWords(n), 0);
  let groups;
  if (nodes.some((n) => isH(n, ['H4']))) {
    groups = [];
    for (const n of nodes) {
      if (isH(n, ['H4']) || !groups.length) groups.push([]);
      groups[groups.length - 1].push(n);
    }
    // a tiny intro before the first h4 joins the first heading's part
    if (groups.length > 1 && !isH(groups[0][0], ['H4']) && groups[0].reduce((a, x) => a + nodeWords(x), 0) < 60) {
      const intro = groups.shift(); groups[0].unshift(...intro);
    }
    // very long h4 parts are split again by words
    groups = groups.flatMap((g) => (g.reduce((a, x) => a + nodeWords(x), 0) > 750 ? byWords(g) : [g]));
  } else if (total > MIN_SPLIT) {
    groups = byWords(nodes);
  } else groups = [nodes];
  const parts = groups.map((g, i) => {
    const h = g.find((n) => isH(n, ['H2', 'H3', 'H4', 'H5']));
    const title = (h && h.textContent.replace(/\s+/g, ' ').trim()) || (i === 0 ? 'Introduction' : `Part ${i + 1}`);
    return {
      title: title.length > 80 ? title.slice(0, 77) + '...' : title,
      html: g.map((n) => (n.nodeType === 1 ? n.outerHTML : esc(n.textContent))).join(''),
      words: g.reduce((a, x) => a + nodeWords(x), 0),
    };
  });
  return parts.length ? parts : [{ title: 'Introduction', html: '', words: 0 }];
}

export const readMinutes = (parts) => Math.max(1, Math.round(parts.reduce((a, p) => a + p.words, 0) / 200));

const ROWS = 8;
/** Tables in a scrollable card with a sticky first column; long tables collapsed; blockquotes as "Key idea" callouts. */
export function polishReading(root) {
  enhanceContent(root);
  root.querySelectorAll('table').forEach((t) => {
    const wrap = t.closest('.table-wrap');
    if (!wrap || wrap.dataset.rd) return;
    wrap.dataset.rd = '1';
    wrap.classList.add('rd-table');
    wrap.setAttribute('tabindex', '0');
    wrap.setAttribute('role', 'region');
    const cap = t.querySelector('caption, thead th');
    wrap.setAttribute('aria-label', cap ? `Table: ${cap.textContent.trim().slice(0, 60)}` : 'Table');
    if ((t.querySelector('tr') || { children: [] }).children.length > 2) t.classList.add('rd-sticky');
    const rows = [...t.querySelectorAll('tbody tr')];
    if (rows.length > ROWS) {
      rows.slice(ROWS).forEach((r) => { r.hidden = true; });
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-ghost btn-sm rd-more';
      b.setAttribute('aria-expanded', 'false');
      const label = () => (b.getAttribute('aria-expanded') === 'true' ? `${icon('chevron-up')} Show fewer rows` : `${icon('chevron-down')} Show all ${rows.length} rows`);
      b.innerHTML = label();
      b.onclick = () => {
        const open = b.getAttribute('aria-expanded') !== 'true';
        rows.slice(ROWS).forEach((r) => { r.hidden = !open; });
        b.setAttribute('aria-expanded', String(open)); b.innerHTML = label();
        if (!open) wrap.scrollIntoView({ block: 'nearest' });
      };
      wrap.after(b);
    }
  });
  root.querySelectorAll('blockquote').forEach((q) => {
    if (q.classList.contains('rd-keyidea')) return;
    q.classList.add('rd-keyidea');
    q.insertAdjacentHTML('afterbegin', `<span class="rd-keyidea-lbl">${icon('star-fill')} Key idea</span>`);
  });
}

/** Stepper header: "Part 2 of 5", a progress bar and a compact list of parts. */
export function partStepper(parts, cur) {
  if (parts.length < 2) return '';
  return `<div class="rd-stepper">
    <div class="rd-stepper-top"><span class="rd-stepper-lbl" data-steplbl>Part ${cur + 1} of ${parts.length}</span>
      <span class="rd-stepper-bar" aria-hidden="true">${parts.map((_, i) => `<i class="${i < cur ? 'done' : i === cur ? 'on' : ''}"></i>`).join('')}</span></div>
    <details class="rd-parts">
      <summary><span class="rd-parts-cur">${esc(parts[cur].title)}</span><span class="rd-parts-all">All parts ${icon('chevron-down')}</span></summary>
      <ol>${parts.map((p, i) => `<li><button type="button" data-part="${i}" class="${i === cur ? 'on' : ''} ${i < cur ? 'done' : ''}" ${i === cur ? 'aria-current="step"' : ''}>
        <span class="rd-parts-n">${i < cur ? icon('check') : i + 1}</span><span>${esc(p.title)}</span></button></li>`).join('')}</ol>
    </details>
  </div>`;
}

/**
 * Self-contained reader for staff views and Library pages: one part at a time with Previous / Next.
 * Short content renders as one block with no stepper.
 */
export function mountReader(host, html, { compact = false } = {}) {
  const parts = splitParts(html);
  let cur = 0;
  const draw = (focus) => {
    const n = parts.length;
    host.innerHTML = `<div class="rd ${compact ? 'rd-compact' : ''}">
      ${partStepper(parts, cur)}
      <div class="prose rd-prose" data-part-body>${parts[cur].html}</div>
      ${n > 1 ? `<div class="rd-nav">
        ${cur > 0 ? `<button type="button" class="btn btn-ghost" data-rd-prev>${icon('chevron-left')} Previous</button>` : '<span></span>'}
        ${cur < n - 1 ? `<button type="button" class="btn btn-primary" data-rd-next>Next: ${esc(parts[cur + 1].title)} ${icon('chevron-right')}</button>` : '<span class="muted small">End of this section</span>'}
      </div>` : ''}
    </div>`;
    polishReading(host.querySelector('[data-part-body]'));
    const go = (i) => {
      cur = i; draw(true);
      const top = host.getBoundingClientRect().top;
      if (top < 0) host.scrollIntoView({ block: 'start', behavior: 'smooth' });
    };
    host.querySelectorAll('[data-part]').forEach((b) => { b.onclick = () => go(Number(b.dataset.part)); });
    const p = host.querySelector('[data-rd-prev]'); if (p) p.onclick = () => go(cur - 1);
    const x = host.querySelector('[data-rd-next]'); if (x) x.onclick = () => go(cur + 1);
    if (focus) { const b = host.querySelector('[data-part-body]'); b.setAttribute('tabindex', '-1'); b.focus({ preventScroll: true }); }
  };
  draw(false);
  return { parts };
}
