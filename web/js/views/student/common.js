// Shared helpers for the student area.
import { esc, icon, stars } from '../../ui.js';

export const TRACKS = [
  ['T1', 'T1 Experimental STEM'],
  ['T2', 'T2 Computational and Data'],
  ['T3', 'T3 Social and Behavioural'],
  ['T4', 'T4 Humanities and Interpretive'],
  ['T5', 'T5 Engineering and Design'],
];
export const trackLabel = (v) => (TRACKS.find(([k, l]) => k === v || l === v) || [null, v || ''])[1];

// Safe localStorage access (private mode, quota, disabled storage).
export const store = {
  get(key, fallback = null) { try { const v = localStorage.getItem('primora.student.' + key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem('primora.student.' + key, JSON.stringify(value)); } catch { /* ignore */ } },
};

// 'Arc I "Map the Sky"' -> { label: 'Arc I', name: 'Map the Sky' }
export function parseArc(arc) {
  const s = String(arc || '').trim();
  if (!s) return { label: '', name: '' };
  const m = /^(.*?)\s*["“](.+?)["”]\s*$/.exec(s);
  if (m) return { label: m[1].trim(), name: m[2].trim() };
  return { label: '', name: s };
}
export function arcText(arc) {
  const a = parseArc(arc);
  return a.label && a.name ? `${a.label} · ${a.name}` : a.name;
}

// 'Star Gate 1: "First Light"' -> { prefix: 'Star Gate 1', name: 'First Light' }
export function splitTitle(title) {
  const m = /^([^:]+):\s*["“]?(.+?)["”]?$/.exec(String(title || ''));
  return m ? { prefix: m[1].trim(), name: m[2].trim() } : { prefix: '', name: String(title || '') };
}

export const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';

export function starLine(mod) {
  if (mod.kind === 'module') return stars(mod.stars || 0, mod.stars_available || 3);
  if (mod.kind === 'gate') return `<span class="s-milestone-tag">${icon('flag')} Milestone</span>`;
  return '';
}

export function wordCount(text) {
  const t = String(text || '').trim();
  return t ? t.split(/\s+/).length : 0;
}

export function plural(n, one, many = one + 's') { return `${n} ${n === 1 ? one : many}`; }

export const DECISION = {
  pass: ['Passed', 'success'], conditional: ['Conditional pass', 'warn'], not_yet: ['Not yet', 'danger'],
};
export function decisionBadge(d) {
  const [l, k] = DECISION[d] || [d, 'neutral'];
  return `<span class="badge badge-${k}">${esc(l)}</span>`;
}

export function fmtTime(d) {
  try { return new Date(d).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

export function fmtSize(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1048576).toFixed(1)} MB`;
}

// Choose the module a student should open next.
export function pickNext(ov) {
  const mods = ov.modules || [];
  const anyStarted = mods.some((m) => m.status !== 'not_started' || m.sections_read > 0);
  const intro = mods.find((m) => m.kind === 'info');
  if (!anyStarted && intro && intro.can_view) return intro;
  return mods.find((m) => m.kind !== 'info' && m.can_view && !['passed', 'submitted'].includes(m.status))
    || ov.next || null;
}

// A gate that got "Conditional pass": the student makes one named fix and sends it again (no attempt used).
export function isConditional(M) {
  const latest = ((M.data && M.data.submissions) || [])[0];
  return M.status === 'returned' && !!latest && (latest.reviews || []).some((r) => r.decision === 'conditional');
}
export const CONDITIONAL_BADGE = '<span class="badge badge-warn">Conditional pass: one fix needed</span>';
