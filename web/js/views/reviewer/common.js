// Shared helpers for the reviewer area.
import { api } from '../../api.js';
import { esc, icon, initials, timeAgo } from '../../ui.js';

const MINE_KEY = 'primora.reviewer.mine';
const DAY = 86400000;
export const OVERDUE_DAYS = 5;

export const isAdmin = (ctx) => ctx.session && ctx.session.profile.role === 'admin';

// Admins can narrow every reviewer page to their own assigned students.
export function mineOnly(ctx) {
  if (!isAdmin(ctx)) return true;
  try { return localStorage.getItem(MINE_KEY) === '1'; } catch { return false; }
}
export function setMineOnly(v) {
  try { localStorage.setItem(MINE_KEY, v ? '1' : '0'); } catch { /* private mode */ }
}

export function overview(ctx) {
  return api.rpc('reviewer_overview', isAdmin(ctx) && mineOnly(ctx) ? { mine: true } : {});
}

export function mineToggle(ctx) {
  if (!isAdmin(ctx)) return '';
  return `<label class="rv-toggle" title="Show only students assigned to you">
    <input type="checkbox" data-mine ${mineOnly(ctx) ? 'checked' : ''}><span class="rv-switch" aria-hidden="true"></span><span>Only my students</span></label>`;
}
export function wireMineToggle(root, rerender) {
  const cb = root.querySelector('[data-mine]');
  if (cb) cb.onchange = () => { setMineOnly(cb.checked); rerender(); };
}

export function waitDays(d) { return d ? (Date.now() - new Date(d).getTime()) / DAY : 0; }
export function waitLabel(d) {
  const ms = Date.now() - new Date(d).getTime();
  if (ms < 3600000) return `${Math.max(1, Math.round(ms / 60000))} min`;
  if (ms < DAY) return `${Math.floor(ms / 3600000)} h`;
  const days = Math.floor(ms / DAY);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}
export const isOverdue = (d) => waitDays(d) > OVERDUE_DAYS;

export function avatar(name, cls = '') {
  return `<span class="avatar rv-avatar ${cls}">${initials(name)}</span>`;
}

export function decisionBadge(dec) {
  const map = { pass: ['Passed', 'success'], conditional: ['Conditional pass', 'warn'], not_yet: ['Not yet', 'danger'] };
  const [l, k] = map[dec] || [dec || 'Pending', 'neutral'];
  return `<span class="badge badge-${k}">${esc(l)}</span>`;
}
export function kindBadge(kind) {
  return kind === 'gate' ? `<span class="badge badge-brand">${icon('shield')} Star Gate</span>` : '<span class="badge badge-neutral">Module</span>';
}
export function versionBadge(v) {
  return v > 1 ? `<span class="badge badge-warn" title="Resubmission">v${Number(v)} · resubmission</span>` : '<span class="rv-v">v1</span>';
}

export function lastSeen(d) { return d ? `Seen ${timeAgo(d)}` : 'Not signed in yet'; }

// Short level label: "Meets (1 star)" -> "Meets".
export const shortLevel = (s) => String(s || '').replace(/\s*\(.*\)\s*$/, '').trim();

export const RESEARCH_FIELDS = [
  ['broad_idea', 'Broad idea'], ['current_question', 'Current question'], ['track_primary', 'Primary track'],
  ['track_secondary', 'Secondary track'], ['method', 'Method'], ['keywords', 'Keywords'], ['constraints', 'Constraints'],
  ['hours_per_week', 'Hours per week'], ['notes', 'Notes'],
];

// Friendly error states: a reviewer opening a student who is not theirs gets a calm explanation, not a stack trace.
export function rvError(err, back = '#/review', backLabel = 'Back to the review queue') {
  const msg = (err && err.message) || String(err);
  const denied = /not assigned|permission/i.test(msg) || (err && err.status === 403);
  const missing = /not found/i.test(msg);
  const title = denied ? 'This student is not assigned to you' : missing ? 'We could not find that' : 'Something went wrong';
  const text = denied ? 'You can only open work from students you review. If this looks wrong, ask an admin to assign you.'
    : missing ? 'It may have been removed, or the link is out of date.' : msg;
  return `<div class="card rv-error"><div class="empty error-state">${icon(denied ? 'lock' : 'alert', 'big')}<h3>${esc(title)}</h3>
    <p>${esc(text)}</p><div class="row rv-center"><a class="btn btn-ghost" href="${back}">${icon('chevron-left')} ${esc(backLabel)}</a>
    ${!denied && !missing ? '<button class="btn btn-primary" data-reload>Try again</button>' : ''}</div></div></div>`;
}

export function pct(a, b) { return b > 0 ? Math.round((a / b) * 100) : 0; }

export function humanKey(k) {
  const s = String(k).replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
