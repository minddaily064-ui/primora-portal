// Shared helpers for the admin console: credentials card, menus, small widgets, CSV.
import { api } from '../../api.js';
import { esc, icon, modal, toast } from '../../ui.js';

export const ROLE_LABEL = { student: 'Student', reviewer: 'Reviewer', admin: 'Admin' };
export const ROLE_KIND = { student: 'info', reviewer: 'brand', admin: 'warn' };
export const roleBadge = (role) => `<span class="badge badge-${ROLE_KIND[role] || 'neutral'}">${esc(ROLE_LABEL[role] || role)}</span>`;
export const KIND_LABEL = { module: 'Module', gate: 'Star Gate', info: 'Info' };
export const kindBadge = (k) => `<span class="badge adm-kind adm-kind-${esc(k)}">${esc(KIND_LABEL[k] || k)}</span>`;

export function loginUrl() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

export function pageHead({ eyebrow = 'Admin', title, sub = '', actions = '' }) {
  return `<div class="page-head adm-head"><div><p class="eyebrow">${esc(eyebrow)}</p><h1>${esc(title)}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div>
    ${actions ? `<div class="row adm-head-actions">${actions}</div>` : ''}</div>`;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

export function credentialsMessage({ full_name, username, temp_password }) {
  const first = String(full_name || '').trim().split(/\s+/)[0] || username;
  return `Hi ${first}, your Primora login:\nUsername: ${username}\nTemporary password: ${temp_password}\nSign in at ${loginUrl()}\nYou will choose a new password after signing in.`;
}

// Shows the one-time credentials card after creating an account or resetting a password.
export function credentialsModal({ full_name, username, temp_password, title = 'Login details', intro }) {
  const msg = credentialsMessage({ full_name, username, temp_password });
  const m = modal({
    title,
    body: `<div class="adm-cred">
      <div class="adm-cred-who"><span class="avatar">${esc(String(full_name || username).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(''))}</span>
        <div><strong>${esc(full_name || username)}</strong><div class="muted small">${esc(intro || 'Share these details privately. The password is shown only once.')}</div></div></div>
      <dl class="adm-cred-list">
        <dt>Username</dt><dd><code class="adm-mono" data-cred-user>${esc(username)}</code><button class="btn btn-ghost btn-sm" data-copy="user">Copy</button></dd>
        <dt>Temporary password</dt><dd class="adm-cred-pw"><div class="secret" data-cred-pw>${esc(temp_password)}</div><button class="btn btn-ghost btn-sm" data-copy="pw">Copy</button></dd>
        <dt>Sign in at</dt><dd><a href="${esc(loginUrl())}" target="_blank" rel="noopener" class="adm-mono">${esc(loginUrl())}</a></dd>
      </dl>
      <div class="adm-cred-msg"><div class="adm-cred-msg-head"><span>${icon('send')} Message to send</span><span class="muted small">WhatsApp, SMS or email</span></div>
        <pre data-cred-msg>${esc(msg)}</pre></div>
      <p class="small muted adm-cred-note">${icon('lock')} They will be asked to choose their own password the first time they sign in.</p>
    </div>`,
    actions: [
      { label: 'Copy message', kind: 'ghost', onClick: async (el) => {
        const ok = await copyText(msg);
        toast(ok ? 'Message copied. Paste it into WhatsApp.' : 'Could not copy. Select the text and copy it manually.', ok ? 'success' : 'error');
        return true;
      } },
      { label: 'Done', kind: 'primary' },
    ],
  });
  m.el.classList.add('adm-cred-modal');
  m.el.querySelectorAll('[data-copy]').forEach((b) => {
    b.onclick = async () => {
      const ok = await copyText(b.dataset.copy === 'pw' ? temp_password : username);
      b.textContent = ok ? 'Copied' : 'Copy failed';
      setTimeout(() => { b.textContent = 'Copy'; }, 1600);
    };
  });
  return m;
}

export async function resetPasswordFlow(user, btn) {
  const r = await api.rpc('admin_reset_password', { user_id: user.id });
  credentialsModal({ full_name: user.full_name, username: r.username || user.username, temp_password: r.temp_password,
    title: 'Password reset', intro: 'Their old password no longer works. Share the new one privately.' });
  return r;
}

// Floating action menu anchored to a button.
let openMenu = null;
export function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; } }
document.addEventListener('click', (e) => { if (openMenu && !e.target.closest('.adm-pop') && !openMenu.anchor.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
window.addEventListener('hashchange', closeMenu);
window.addEventListener('resize', closeMenu);

export function actionMenu(anchor, items) {
  const wasMine = openMenu && openMenu.anchor === anchor;
  closeMenu();
  if (wasMine) return;
  const pop = document.createElement('div');
  pop.className = 'adm-pop'; pop.setAttribute('role', 'menu'); pop.anchor = anchor;
  pop.innerHTML = items.map((it, i) => it === '-' ? '<div class="adm-pop-sep"></div>'
    : it.href ? `<a role="menuitem" href="${esc(it.href)}" class="${it.danger ? 'danger' : ''}">${icon(it.icon || 'chevron-right')}<span>${esc(it.label)}</span></a>`
      : `<button role="menuitem" data-i="${i}" class="${it.danger ? 'danger' : ''}" ${it.disabled ? 'disabled' : ''} ${it.hint ? `title="${esc(it.hint)}"` : ''}>${icon(it.icon || 'chevron-right')}<span>${esc(it.label)}</span></button>`).join('');
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth; const h = pop.offsetHeight;
  let top = r.bottom + 6 + window.scrollY;
  if (r.bottom + h + 12 > window.innerHeight && r.top - h - 6 > 0) top = r.top - h - 6 + window.scrollY;
  pop.style.top = `${top}px`;
  pop.style.left = `${Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + window.scrollX}px`;
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (b) { closeMenu(); items[Number(b.dataset.i)].onClick(); }
    else if (e.target.closest('a')) closeMenu();
  });
  openMenu = pop;
  const first = pop.querySelector('button:not([disabled]), a'); if (first) first.focus();
}

// Usernames: lowercase, dots between name parts, only a-z 0-9 . _ -
export function suggestUsername(name, taken = new Set()) {
  const base = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').replace(/\.{2,}/g, '.').slice(0, 28);
  if (!base) return '';
  let u = base.length >= 3 ? base : (base + '.pr').slice(0, 28);
  let n = 2;
  while (taken.has(u)) u = `${base}${n++}`;
  return u;
}
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
// Split one CSV line, honouring double quotes.
export function parseCsvLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}
export function downloadFile(name, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Segmented control. options: [[value, label]]
export function segmented(name, options, value) {
  return `<div class="adm-seg" role="radiogroup">${options.map(([v, l]) => `<label class="${v === value ? 'on' : ''}"><input type="radio" name="${esc(name)}" value="${esc(v)}" ${v === value ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
}
export function wireSegmented(root) {
  root.querySelectorAll('.adm-seg').forEach((g) => g.addEventListener('change', () => {
    g.querySelectorAll('label').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
  }));
}

export const AUDIT_LABEL = {
  create_user: 'created account', update_user: 'updated', assign_reviewer: 'changed reviewers for', reset_password: 'reset password for',
  password_changed: 'changed own password', review: 'reviewed', settings: 'changed settings', upsert_tier: 'saved tier',
  delete_tier: 'deleted tier', upsert_module: 'saved module', delete_module: 'deleted module', resolve_alert: 'resolved alert',
  reset_attempts: 'reset attempts on',
};
export const AUDIT_ICON = {
  create_user: 'plus', update_user: 'edit', assign_reviewer: 'users', reset_password: 'key', password_changed: 'key', review: 'star',
  settings: 'settings', upsert_tier: 'layers', delete_tier: 'trash', upsert_module: 'book', delete_module: 'trash', resolve_alert: 'shield',
  reset_attempts: 'clock',
};
export const auditText = (a) => AUDIT_LABEL[a] || String(a || '').replace(/_/g, ' ');

export function statCard({ num, label, href, alert = false, iconName, hint = '' }) {
  const tag = href ? 'a' : 'div';
  return `<${tag} class="card stat adm-stat ${alert ? 'alert' : ''} ${href ? 'clickable' : ''}" ${href ? `href="${esc(href)}"` : ''}>
    <div class="adm-stat-top"><span class="lbl">${esc(label)}</span>${iconName ? icon(iconName) : ''}</div>
    <div class="num">${esc(num)}</div>${hint ? `<div class="adm-stat-hint">${esc(hint)}</div>` : ''}</${tag}>`;
}

export const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
// Audit targets for reviewer assignment are uuids; show a name when we know it.
export function auditTarget(a, names = {}) {
  if (a.action === 'password_changed') return '';
  return names[a.target] || a.target || '';
}
