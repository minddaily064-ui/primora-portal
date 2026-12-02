// Right-hand grading panel: rubric levels, suggested outcome, stars, decision, feedback, micro-defense.
import { esc, icon, stars as starIcons, md } from '../../ui.js';
import { shortLevel, decisionBadge } from './common.js';

const TEMPLATES = [
  ['What works', '**What works**\n- '],
  ['To reach the next level', '**To reach the next level**\n- '],
  ['Next steps', '**Next steps**\n1. '],
];
const DEFAULT_LEVELS = ['Not yet', 'Meets', 'Strong', 'Exceptional'];

export function levelLabels(rubric) {
  const l = (rubric && Array.isArray(rubric.levels) && rubric.levels.length === 4) ? rubric.levels : DEFAULT_LEVELS;
  return l.map(shortLevel);
}

// Suggested outcome from the selected levels.
// Modules: any criterion at level 0 -> Not yet; otherwise rounded mean of levels, clamped to 1..max stars.
// Gates: any level 0 -> Not yet (Conditional pass if only one criterion is at 0); otherwise Pass.
export function suggest(kind, levels, maxStars = 3) {
  if (!levels.length || levels.some((l) => l === null || l === undefined)) return null;
  const zeros = levels.filter((l) => l === 0).length;
  if (kind === 'gate') {
    if (!zeros) return { decision: 'pass', stars: 0 };
    return { decision: zeros === 1 && levels.length > 2 ? 'conditional' : 'not_yet', stars: 0 };
  }
  if (zeros) return { decision: 'not_yet', stars: 0 };
  const mean = levels.reduce((a, b) => a + b, 0) / levels.length;
  return { decision: 'pass', stars: Math.max(1, Math.min(maxStars, Math.round(mean))), mean };
}

const DRAFT = (id) => `primora.review.draft.${id}`;
export function clearDraft(id) { try { localStorage.removeItem(DRAFT(id)); } catch { /* ignore */ } }

export function mountRubric(host, { submissionId, module, onSubmit }) {
  const rubric = module.rubric || { criteria: [] };
  const criteria = Array.isArray(rubric.criteria) ? rubric.criteria : [];
  const labels = levelLabels(rubric);
  const isGate = module.kind === 'gate';
  const maxStars = Math.max(1, Number(module.stars_available || 3));

  let st = { levels: criteria.map(() => null), active: 0, decision: null, stars: null, touched: false, feedback: '', md: { held: null, score: null, notes: '' } };
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT(submissionId)) || 'null');
    if (saved && Array.isArray(saved.levels) && saved.levels.length === criteria.length) st = { ...st, ...saved, active: 0 };
  } catch { /* ignore */ }
  const save = () => { try { localStorage.setItem(DRAFT(submissionId), JSON.stringify(st)); } catch { /* ignore */ } };

  const decisions = isGate ? [['pass', 'Pass', 'success'], ['conditional', 'Conditional pass', 'warn'], ['not_yet', 'Not yet', 'danger']]
    : [['pass', 'Pass', 'success'], ['not_yet', 'Not yet', 'danger']];

  host.innerHTML = `
  <div class="card rv-panel" data-rubric>
    <div class="rv-panel-head"><h2 class="rv-h">${isGate ? 'Gate rubric' : 'Rubric'}</h2>
      <span class="muted small" data-scored></span></div>
    <div class="rv-panel-body">
      ${criteria.length ? `<ol class="rv-criteria">${criteria.map((c, i) => `
        <li class="rv-crit" data-crit="${i}" tabindex="-1">
          <div class="rv-crit-name"><span class="rv-crit-n">${i + 1}</span>${esc(c.name)}</div>
          <div class="rv-levels" role="radiogroup" aria-label="${esc(c.name)}">
            ${labels.map((l, k) => `<button type="button" class="rv-level rv-level-${k}" role="radio" aria-checked="false" data-level="${k}" title="${esc((c.levels || [])[k] || '')}">
              <span class="rv-level-k">${k}</span><span class="rv-level-l">${esc(l)}</span></button>`).join('')}
          </div>
          <p class="rv-crit-desc" data-desc></p>
        </li>`).join('')}</ol>
        <p class="rv-kbd-hint small muted">Keys <kbd>1</kbd> to <kbd>4</kbd> set the level of the highlighted criterion; <kbd>&uarr;</kbd> <kbd>&darr;</kbd> move between criteria.</p>`
      : '<div class="notice info">' + icon('compass') + '<span>This module has no rubric criteria. Use the deliverable spec and your judgement.</span></div>'}

      <div class="rv-suggest" data-suggest aria-live="polite"></div>

      ${isGate ? '' : `<div class="rv-block"><div class="rv-label">Stars</div>
        <div class="rv-stars" role="radiogroup" aria-label="Stars">${Array.from({ length: maxStars }, (_, i) => i + 1).map((n) => `
          <button type="button" class="rv-star-btn" role="radio" data-stars="${n}" aria-checked="false">${starIcons(n, maxStars)}<span>${esc(labels[n] || n + ' stars')}</span></button>`).join('')}</div></div>`}

      <div class="rv-block"><div class="rv-label">Decision</div>
        <div class="rv-decisions">${decisions.map(([v, l, k]) => `<button type="button" class="rv-dec rv-dec-${k}" data-decision="${v}" aria-pressed="false">${v === 'pass' ? icon('check') : v === 'not_yet' ? icon('chevron-left') : icon('flag')} ${esc(l)}</button>`).join('')}</div></div>

      <div class="rv-block">
        <div class="row between"><label class="rv-label" for="rv-feedback">Feedback to the student</label><span class="small muted" data-fbcount></span></div>
        <div class="rv-templates">${TEMPLATES.map(([l], i) => `<button type="button" class="btn btn-ghost btn-sm" data-tpl="${i}">${icon('plus')} ${esc(l)}</button>`).join('')}</div>
        <textarea id="rv-feedback" rows="8" placeholder="Be specific: quote their work, name what is strong, and say exactly what would move it up a level.">${esc(st.feedback)}</textarea>
        <small class="muted">Supports **bold** and bullet lists. The student sees this exactly as written.</small>
      </div>

      <details class="rv-block rv-md" ${st.md.held !== null ? 'open' : ''}>
        <summary><span class="rv-label">Micro-defense</span><span class="small muted" data-mdsum></span></summary>
        <div class="rv-md-body">
          <div class="rv-md-row"><span class="small">Held?</span><div class="rv-seg" data-held>
            <button type="button" data-v="yes">Yes</button><button type="button" data-v="no">No</button></div></div>
          <div class="rv-md-row"><span class="small">Score</span><div class="rv-seg" data-score>
            ${[0, 1, 2, 3].map((n) => `<button type="button" data-v="${n}">${n}</button>`).join('')}</div></div>
          <textarea rows="3" data-mdnotes placeholder="What did they explain well? Where did ownership wobble?">${esc(st.md.notes)}</textarea>
        </div>
      </details>

      <button class="btn btn-primary btn-block rv-submit" data-submit>${icon('send')} Review and submit</button>
      <p class="small muted center rv-m0" data-autosave>Your marks are saved on this device until you submit.</p>
    </div>
  </div>`;

  const $ = (s) => host.querySelector(s);
  const $$ = (s) => Array.from(host.querySelectorAll(s));
  const fb = $('#rv-feedback');

  const sync = () => {
    $$('[data-crit]').forEach((li, i) => {
      li.classList.toggle('is-active', i === st.active);
      li.classList.toggle('is-scored', st.levels[i] !== null);
      li.querySelectorAll('[data-level]').forEach((b) => {
        const on = Number(b.dataset.level) === st.levels[i];
        b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
      });
      const desc = li.querySelector('[data-desc]');
      if (!li.dataset.hover) {
        const lv = st.levels[i];
        desc.innerHTML = lv === null ? '' : `<strong>${esc(labels[lv])}:</strong> ${esc((criteria[i].levels || [])[lv] || '')}`;
        desc.classList.toggle('is-preview', false);
      }
    });
    const scored = st.levels.filter((l) => l !== null).length;
    const sc = $('[data-scored]');
    if (sc) sc.textContent = criteria.length ? `${scored} of ${criteria.length} scored` : '';

    const sg = suggest(module.kind, st.levels, maxStars);
    if (sg && !st.touched) { st.decision = sg.decision; st.stars = isGate ? null : (sg.decision === 'pass' ? sg.stars : null); }
    const box = $('[data-suggest]');
    if (!criteria.length) box.innerHTML = '';
    else if (!sg) box.innerHTML = `<span class="rv-suggest-lbl">${isGate ? 'Suggested decision' : 'Suggested stars'}</span><span class="muted small">Score every criterion to see a suggestion</span>`;
    else {
      const what = sg.decision === 'pass' ? (isGate ? decisionBadge('pass') : `${starIcons(sg.stars, maxStars)} <strong>${sg.stars} star${sg.stars === 1 ? '' : 's'}</strong>`) : decisionBadge(sg.decision);
      const why = isGate ? '' : sg.decision === 'not_yet' ? 'A criterion is at Not yet' : `Mean level ${sg.mean.toFixed(1)}`;
      const differs = st.touched && (sg.decision !== st.decision || (!isGate && sg.decision === 'pass' && sg.stars !== st.stars));
      box.innerHTML = `<span class="rv-suggest-lbl">${isGate ? 'Suggested decision' : 'Suggested stars'}</span><span class="rv-suggest-val" data-suggest-val="${esc(sg.decision)}${!isGate && sg.decision === 'pass' ? ':' + sg.stars : ''}">${what}</span>
        ${why ? `<span class="muted small">${esc(why)}</span>` : ''}${differs ? '<button type="button" class="btn btn-ghost btn-sm" data-apply>Use suggestion</button>' : ''}`;
    }
    $$('[data-stars]').forEach((b) => {
      const n = Number(b.dataset.stars);
      const on = st.decision === 'pass' && st.stars === n;
      b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
      b.disabled = st.decision === 'not_yet';
    });
    $$('[data-decision]').forEach((b) => { const on = b.dataset.decision === st.decision; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const n = fb.value.trim().length;
    $('[data-fbcount]').textContent = n < 20 ? `${n} chars (20 minimum)` : `${n} chars`;
    $$('[data-held] button').forEach((b) => b.classList.toggle('on', (st.md.held === true && b.dataset.v === 'yes') || (st.md.held === false && b.dataset.v === 'no')));
    $$('[data-score] button').forEach((b) => { b.classList.toggle('on', Number(b.dataset.v) === st.md.score && st.md.held === true); b.disabled = st.md.held !== true; });
    $('[data-mdsum]').textContent = st.md.held === true ? `Held${st.md.score !== null ? `, score ${st.md.score}` : ''}` : st.md.held === false ? 'Not held' : 'Optional';
    const btn = $('[data-submit]');
    btn.innerHTML = `${icon('send')} ${st.decision === 'not_yet' ? 'Review and return to student' : 'Review and submit'}`;
    save();
  };

  const setLevel = (i, k) => { st.levels[i] = k; sync(); };
  const setActive = (i, scroll) => {
    st.active = Math.max(0, Math.min(criteria.length - 1, i)); sync();
    const li = host.querySelector(`[data-crit="${st.active}"]`);
    if (li && scroll) li.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  host.addEventListener('click', (e) => {
    const lv = e.target.closest('[data-level]');
    if (lv) { const i = Number(lv.closest('[data-crit]').dataset.crit); st.active = i; setLevel(i, Number(lv.dataset.level)); return; }
    const crit = e.target.closest('[data-crit]');
    if (crit) { setActive(Number(crit.dataset.crit)); return; }
    const sb = e.target.closest('[data-stars]');
    if (sb) { st.touched = true; st.stars = Number(sb.dataset.stars); st.decision = 'pass'; sync(); return; }
    const db = e.target.closest('[data-decision]');
    if (db) {
      st.touched = true; st.decision = db.dataset.decision;
      if (st.decision === 'pass' && !isGate && !st.stars) { const sg = suggest(module.kind, st.levels, maxStars); st.stars = sg && sg.decision === 'pass' ? sg.stars : null; }
      sync(); return;
    }
    if (e.target.closest('[data-apply]')) { st.touched = false; sync(); return; }
    const tp = e.target.closest('[data-tpl]');
    if (tp) {
      const t = TEMPLATES[Number(tp.dataset.tpl)][1];
      const s = fb.selectionStart ?? fb.value.length; const before = fb.value.slice(0, s); const after = fb.value.slice(fb.selectionEnd ?? s);
      const pre = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
      fb.value = before + pre + t + after;
      const pos = (before + pre + t).length;
      fb.focus(); fb.setSelectionRange(pos, pos);
      st.feedback = fb.value; sync(); return;
    }
    const hb = e.target.closest('[data-held] button');
    if (hb) { const v = hb.dataset.v === 'yes'; st.md.held = st.md.held === v ? null : v; if (!st.md.held) st.md.score = null; sync(); return; }
    const scb = e.target.closest('[data-score] button');
    if (scb) { st.md.score = Number(scb.dataset.v); sync(); return; }
    if (e.target.closest('[data-submit]')) submit();
  });
  // hover preview of a level description
  host.addEventListener('mouseover', (e) => {
    const lv = e.target.closest('[data-level]');
    if (!lv) return;
    const li = lv.closest('[data-crit]'); const i = Number(li.dataset.crit); const k = Number(lv.dataset.level);
    li.dataset.hover = '1';
    const d = li.querySelector('[data-desc]');
    d.innerHTML = `<strong>${esc(labels[k])}:</strong> ${esc((criteria[i].levels || [])[k] || '')}`;
    d.classList.add('is-preview');
  });
  host.addEventListener('mouseout', (e) => {
    const lv = e.target.closest('[data-level]');
    if (!lv || (e.relatedTarget && lv.contains(e.relatedTarget))) return;
    const li = lv.closest('[data-crit]'); delete li.dataset.hover; sync();
  });
  host.addEventListener('focusin', (e) => {
    const crit = e.target.closest('[data-crit]');
    if (crit && Number(crit.dataset.crit) !== st.active) { st.active = Number(crit.dataset.crit); sync(); }
  });
  fb.addEventListener('input', () => { st.feedback = fb.value; sync(); });
  $('[data-mdnotes]').addEventListener('input', (e) => { st.md.notes = e.target.value; save(); });

  // keyboard shortcuts (active only while this panel is on screen)
  const onKey = (e) => {
    if (!document.body.contains(host)) { document.removeEventListener('keydown', onKey); return; }
    if (!criteria.length || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.modal-backdrop')) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (/^[1-4]$/.test(e.key)) {
      e.preventDefault();
      setLevel(st.active, Number(e.key) - 1);
      const next = st.levels.findIndex((l, i) => l === null && i > st.active);
      if (next >= 0) setActive(next, true);
    } else if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); setActive(st.active + 1, true); }
    else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); setActive(st.active - 1, true); }
  };
  document.addEventListener('keydown', onKey);

  function payload() {
    const md0 = st.md.held === null ? {} : { held: st.md.held, score: st.md.held ? st.md.score : null, notes: st.md.notes.trim() };
    return {
      submission_id: submissionId,
      scores: criteria.map((c, i) => ({ criterion: c.name, level: st.levels[i] })).filter((s) => s.level !== null),
      stars: !isGate && st.decision === 'pass' ? st.stars : 0,
      decision: st.decision,
      feedback: fb.value.trim(),
      micro_defense: md0,
    };
  }

  function submit() {
    const problems = [];
    if (!st.decision) problems.push('Choose a decision.');
    if (!isGate && st.decision === 'pass' && !st.stars) problems.push('Choose how many stars to award.');
    if (fb.value.trim().length < 20) problems.push('Write feedback for the student (at least 20 characters).');
    if (problems.length) {
      host.querySelectorAll('.rv-problems').forEach((x) => x.remove());
      $('[data-submit]').insertAdjacentHTML('beforebegin', `<div class="form-error rv-problems" role="alert">${problems.map(esc).join('<br>')}</div>`);
      if (fb.value.trim().length < 20) fb.focus();
      return;
    }
    host.querySelectorAll('.rv-problems').forEach((x) => x.remove());
    const p = payload();
    const unscored = criteria.filter((_, i) => st.levels[i] === null).map((c) => c.name);
    const summary = `
      <div class="rv-confirm">
        <div class="rv-confirm-top">${decisionBadge(p.decision)}${!isGate && p.decision === 'pass' ? starIcons(p.stars, maxStars) + ` <strong>${p.stars} star${p.stars === 1 ? '' : 's'}</strong>` : ''}</div>
        ${criteria.length ? `<table class="rv-confirm-table"><tbody>${criteria.map((c, i) => `<tr><td>${esc(c.name)}</td><td>${st.levels[i] === null ? '<span class="muted">Not scored</span>' : `<span class="rv-lvl-pill rv-lvl-${st.levels[i]}">${esc(labels[st.levels[i]])}</span>`}</td></tr>`).join('')}</tbody></table>` : ''}
        ${unscored.length ? `<div class="notice warn">${icon('alert')}<span>${unscored.length} criterion${unscored.length === 1 ? ' is' : 'a are'} not scored. You can still submit.</span></div>` : ''}
        <div class="rv-label">Feedback</div><div class="rv-confirm-fb prose">${md(p.feedback)}</div>
        ${p.micro_defense.held !== undefined ? `<p class="small"><strong>Micro-defense:</strong> ${p.micro_defense.held ? `held${p.micro_defense.score !== null ? `, score ${p.micro_defense.score} of 3` : ''}` : 'not held'}${p.micro_defense.notes ? ` · ${esc(p.micro_defense.notes)}` : ''}</p>` : ''}
        <p class="small muted rv-m0">${p.decision === 'pass' ? 'The module will be marked as passed and the student will see your feedback.' : p.decision === 'conditional' ? 'The student will see your feedback and the conditions to meet.' : 'The work goes back to the student to revise and resubmit.'} This cannot be undone.</p>
      </div>`;
    onSubmit(p, summary);
  }

  sync();
  return { payload };
}
