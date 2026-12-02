// Shared UI helpers and components. All user-generated text MUST go through esc() or md().
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const ICONS = {
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5z"/><path d="M4 20.5A2.5 2.5 0 016.5 18H20v3H6.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M16 4.6a3.5 3.5 0 010 6.8M18 14.2a6.5 6.5 0 013.5 5.8"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3"/>',
  file: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/>',
  send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  logout: '<path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  'chevron-right': '<path d="M9 5l7 7-7 7"/>',
  'chevron-left': '<path d="M15 5l-7 7 7 7"/>',
  'chevron-down': '<path d="M5 9l7 7 7-7"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
  alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1.5 3h5L16 13h5"/>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l6 3.5-6 3.5z"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  paperclip: '<path d="M20 11l-8.5 8.5a5 5 0 01-7-7L13 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L14 7"/>',
  'chevron-up': '<path d="M6 15l6-6 6 6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/>',
};
export function icon(name, cls = '') {
  const filled = name === 'star-fill';
  const body = ICONS[filled ? 'star' : name] || ICONS.star;
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

export function stars(n, total = 3) {
  let s = '';
  for (let i = 0; i < total; i++) s += icon(i < n ? 'star-fill' : 'star', i < n ? 'star on' : 'star');
  return `<span class="stars" title="${n} of ${total} stars" aria-label="${n} of ${total} stars">${s}</span>`;
}

const STATUS = {
  not_started: ['Not started', 'neutral'], in_progress: ['In progress', 'info'], submitted: ['Under review', 'warn'],
  returned: ['Revise and resubmit', 'danger'], passed: ['Passed', 'success'], locked_out: ['Talk to your reviewer', 'danger'],
  locked: ['Locked', 'neutral'],
};
export function statusBadge(status) {
  const [label, kind] = STATUS[status] || [status, 'neutral'];
  return `<span class="badge badge-${kind}">${esc(label)}</span>`;
}

export function fmtDate(d) {
  if (!d) return '';
  return new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fmtDateTime(d) {
  if (!d) return '';
  return new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export function timeAgo(d) {
  if (!d) return 'never';
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return fmtDate(d);
}
export function initials(name) {
  return esc(String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?');
}

// Very small, safe Markdown for chat replies and user text: escapes first, then bullets, bold, italics, links.
export function md(text) {
  const lines = esc(text).split(/\r?\n/);
  let out = ''; let inList = false; let inOl = false;
  const inlineFmt = (s) => s
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
  const close = () => { if (inList) { out += '</ul>'; inList = false; } if (inOl) { out += '</ol>'; inOl = false; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if ((m = /^\s*[-*•]\s+(.*)/.exec(line))) { if (inOl) close(); if (!inList) { out += '<ul>'; inList = true; } out += `<li>${inlineFmt(m[1])}</li>`; }
    else if ((m = /^\s*\d+[.)]\s+(.*)/.exec(line))) { if (inList) close(); if (!inOl) { out += '<ol>'; inOl = true; } out += `<li>${inlineFmt(m[1])}</li>`; }
    else if ((m = /^#{1,4}\s+(.*)/.exec(line))) { close(); out += `<p><strong>${inlineFmt(m[1])}</strong></p>`; }
    else if (!line.trim()) { close(); }
    else { close(); out += `<p>${inlineFmt(line)}</p>`; }
  }
  close();
  return out;
}

// ---------- toasts ----------
export function toast(message, kind = 'info', ms = 3800) {
  let host = $('#toasts');
  if (!host) { host = document.createElement('div'); host.id = 'toasts'; host.setAttribute('role', 'status'); document.body.appendChild(host); }
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.innerHTML = `${icon(kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'compass')}<span>${esc(message)}</span>`;
  host.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}

// ---------- modal ----------
export function modal({ title, body = '', actions = [], wide = false, onOpen } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `<div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>
    <div class="modal-foot">${actions.map((a, i) => `<button class="btn ${a.kind ? 'btn-' + a.kind : 'btn-ghost'}" data-act="${i}">${esc(a.label)}</button>`).join('')}</div>
  </div>`;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) return close();
    const b = e.target.closest('[data-act]');
    if (b) {
      const a = actions[Number(b.dataset.act)];
      if (!a || !a.onClick) return close();
      b.disabled = true;
      try { const keep = await a.onClick(wrap, close); if (keep !== true) close(); } finally { b.disabled = false; }
    }
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(wrap);
  const first = wrap.querySelector('input, select, textarea, button.btn-primary');
  if (first) first.focus();
  if (onOpen) onOpen(wrap, close);
  return { el: wrap, close };
}

export function confirmDialog(message, { title = 'Are you sure?', ok = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({ title, body: `<p>${esc(message)}</p>`, actions: [
      { label: 'Cancel', onClick: () => { done = true; resolve(false); } },
      { label: ok, kind: danger ? 'danger' : 'primary', onClick: () => { done = true; resolve(true); } },
    ] });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe(document.body, { childList: true });
  });
}

export function loading(label = 'Loading') {
  return `<div class="loading" aria-busy="true"><span class="spinner"></span><span>${esc(label)}...</span></div>`;
}
export function errorBox(err, retryLabel = 'Try again') {
  return `<div class="empty error-state">${icon('alert', 'big')}<h3>Something went wrong</h3><p>${esc(err && err.message ? err.message : err)}</p>
    <button class="btn btn-ghost" data-reload>${esc(retryLabel)}</button></div>`;
}
export function emptyState(title, text = '', iconName = 'inbox') {
  return `<div class="empty">${icon(iconName, 'big')}<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}</div>`;
}

// Run an async action on a button with busy state and error toast.
export async function busy(button, fn) {
  const old = button ? button.innerHTML : '';
  if (button) { button.disabled = true; button.innerHTML = `<span class="spinner sm"></span> ${esc(button.textContent.trim())}`; }
  try { return await fn(); }
  catch (e) { toast(e.message || String(e), 'error', 6000); throw e; }
  finally { if (button) { button.disabled = false; button.innerHTML = old; } }
}

// Make curriculum HTML (from our own content) nicer: video links become cards, tables scroll, links open in new tab.
export function enhanceContent(root) {
  $$('table', root).forEach((t) => {
    if (!t.parentElement.classList.contains('table-wrap')) {
      const w = document.createElement('div'); w.className = 'table-wrap'; t.replaceWith(w); w.appendChild(t);
    }
  });
  $$('a[href^="http"]', root).forEach((a) => { a.target = '_blank'; a.rel = 'noopener'; });
  $$('a[href*="youtube.com/"], a[href*="youtu.be/"], a[href*="vimeo.com/"]', root).forEach((a) => {
    if (a.dataset.card) return;
    if (a.closest('table')) {
      a.dataset.card = '1';
      const host = a.href.includes('vimeo') ? 'Vimeo' : 'YouTube';
      if (/^https?:/.test(a.textContent.trim())) a.innerHTML = `${icon('play')} Watch on ${host} ${icon('external')}`;
      a.classList.add('video-link');
      return;
    }
    a.dataset.card = '1';
    const li = a.closest('li, p');
    const host = a.href.includes('vimeo') ? 'Vimeo' : 'YouTube';
    const card = document.createElement('a');
    card.className = 'video-card'; card.href = a.href; card.target = '_blank'; card.rel = 'noopener';
    const text = (li ? li.textContent : a.textContent).replace(a.href, '').replace(/\s+/g, ' ').trim();
    card.innerHTML = `<span class="video-ico">${icon('play')}</span><span class="video-text"><span class="video-title">${esc(text.slice(0, 220) || 'Watch video')}</span>
      <span class="video-meta">Opens on ${host} in a new tab ${icon('external')}</span></span>`;
    if (li) { li.innerHTML = ''; li.appendChild(card); li.classList.add('has-video'); } else a.replaceWith(card);
  });
}

export function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
