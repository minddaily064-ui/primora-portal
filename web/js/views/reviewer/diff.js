// Tiny line-level diff (longest common subsequence). Returns [{op:'same'|'add'|'del', text}].
import { esc } from '../../ui.js';

export function lineDiff(oldText, newText) {
  const a = String(oldText || '').replace(/\r\n/g, '\n').split('\n');
  const b = String(newText || '').replace(/\r\n/g, '\n').split('\n');
  // trim common prefix and suffix so the LCS table stays small
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf);
  const B = b.slice(pre, b.length - suf);
  const out = a.slice(0, pre).map((t) => ({ op: 'same', text: t }));
  if (A.length * B.length > 4e6) {
    // too large for a table: show as a block replacement
    A.forEach((t) => out.push({ op: 'del', text: t }));
    B.forEach((t) => out.push({ op: 'add', text: t }));
  } else {
    const n = A.length; const m = B.length;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    }
    let i = 0; let j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { out.push({ op: 'same', text: A[i] }); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) { out.push({ op: 'del', text: A[i] }); i++; }
      else { out.push({ op: 'add', text: B[j] }); j++; }
    }
    while (i < n) out.push({ op: 'del', text: A[i++] });
    while (j < m) out.push({ op: 'add', text: B[j++] });
  }
  a.slice(a.length - suf).forEach((t) => out.push({ op: 'same', text: t }));
  return out;
}

export function diffStats(d) {
  return { added: d.filter((x) => x.op === 'add').length, removed: d.filter((x) => x.op === 'del').length };
}

// Render with long unchanged runs collapsed to keep the reviewer's eye on what changed.
export function renderDiff(d, context = 2) {
  if (!d.some((x) => x.op !== 'same')) return '<p class="muted small rv-m0">No line changes since the previous version.</p>';
  const keep = d.map(() => false);
  d.forEach((x, i) => {
    if (x.op !== 'same') for (let k = Math.max(0, i - context); k <= Math.min(d.length - 1, i + context); k++) keep[k] = true;
  });
  let html = ''; let skipped = 0;
  const flush = () => { if (skipped) { html += `<div class="rv-diff-skip">${skipped} unchanged line${skipped === 1 ? '' : 's'}</div>`; skipped = 0; } };
  d.forEach((x, i) => {
    if (!keep[i]) { skipped++; return; }
    flush();
    const sign = x.op === 'add' ? '+' : x.op === 'del' ? '-' : ' ';
    html += `<div class="rv-diff-line rv-diff-${x.op}"><span class="rv-diff-sign" aria-hidden="true">${sign}</span><span class="rv-diff-text">${esc(x.text) || '&nbsp;'}</span></div>`;
  });
  flush();
  return `<div class="rv-diff" role="list" aria-label="Changes since previous version">${html}</div>`;
}
