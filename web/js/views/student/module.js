// Module player: header, section sidebar, one section at a time, Submit and Feedback panels.
import { api } from '../../api.js';
import { esc, icon, stars, statusBadge, emptyState, toast, busy } from '../../ui.js';
import { arcText, store, plural, isConditional, CONDITIONAL_BADGE } from './common.js';
import { renderSubmit, createDraftController } from './submit.js';
import { renderFeedback } from './feedback.js';
import { mountCompass } from './compass.js';
import { splitParts, readMinutes, partStepper, polishReading } from '../../reader.js';

const SKIP_META = /tier and arc|stars available/i;
const CHIP_META = /^(time|when)$/i;
const MAIN_META = /deliverable|prerequisite|format|pass condition/i;

export async function renderModule(main, ctx) {
  const id = ctx.params.id;
  let data; let ov;
  try {
    [data, ov] = await Promise.all([
      api.rpc('get_module', { module_id: id }),
      api.rpc('student_overview').catch(() => null),
    ]);
  } catch (e) {
    if (ctx.isStale()) return;
    if (e.status === 400 && /unlock|locked|not in your tier|not found/i.test(e.message)) {
      main.innerHTML = `<a class="back" href="#/student">${icon('chevron-left')} Dashboard</a>
        <div class="card s-locked">${emptyState(/not found/i.test(e.message) ? 'Module not found' : 'This module is still locked', e.message, 'lock')}
        <div class="center"><a class="btn btn-primary" href="#/student">Back to your journey</a></div></div>`;
      return;
    }
    throw e;
  }
  if (ctx.isStale()) return;

  const M = {
    id, data, ov, mod: data.module, ctx, main,
    sections: data.module.sections || [],
    read: new Set((data.progress && data.progress.sections_read) || []),
    uploads: data.uploads || [],
    view: null,
  };
  M.status = (data.progress && data.progress.status) || data.state.status || 'not_started';
  M.attempts = (data.progress && data.progress.attempts) || 0;
  M.maxAttempts = Number(data.max_attempts) || 3;
  M.isInfo = M.mod.kind === 'info';
  M.draft = createDraftController(M);

  // initial view: ?panel=..., else remembered section, else first unread
  const q = ctx.query || {};
  const remembered = store.get('view.' + id);
  const firstUnread = M.sections.find((s) => !M.read.has(s.key));
  let view = null;
  if (!M.isInfo && (q.panel === 'submit' || q.panel === 'feedback')) view = q.panel;
  else if (remembered && (remembered === 'submit' || remembered === 'feedback') && !M.isInfo) view = remembered;
  else if (remembered && remembered.startsWith('sec:') && M.sections.some((s) => 'sec:' + s.key === remembered)) view = remembered;
  else view = M.sections.length ? 'sec:' + (firstUnread || M.sections[0]).key : (M.isInfo ? null : 'submit');
  if (q.panel) { try { history.replaceState(null, '', '#/student/module/' + encodeURIComponent(id)); } catch { /* ignore */ } }

  main.innerHTML = `
    <div class="s-module">
      <a class="back" href="#/student">${icon('chevron-left')} Dashboard</a>
      ${header(M)}
      <div class="s-player">
        <aside class="s-side" aria-label="Module contents"></aside>
        <section class="s-pane" aria-live="polite"></section>
      </div>
    </div>`;
  M.sideEl = main.querySelector('.s-side');
  M.paneEl = main.querySelector('.s-pane');

  M.show = (v, { scroll = true } = {}) => show(M, v, scroll);
  M.reload = async (v) => {
    const [d2, ov2] = await Promise.all([api.rpc('get_module', { module_id: id }), api.rpc('student_overview').catch(() => null)]);
    if (!main.isConnected) return;
    Object.assign(M, { data: d2, ov: ov2, uploads: d2.uploads || [], read: new Set((d2.progress && d2.progress.sections_read) || []) });
    M.status = (d2.progress && d2.progress.status) || d2.state.status || 'not_started';
    M.attempts = (d2.progress && d2.progress.attempts) || 0;
    main.querySelector('.s-mhead').outerHTML = header(M);
    show(M, v || M.view, false);
  };
  M.refreshSide = () => renderSide(M);

  M.compass = mountCompass(main, {
    moduleId: id, title: `${M.mod.code} · ${M.mod.title}`,
    getUploads: () => M.uploads,
    beforeSend: () => M.draft.flush(),
  });
  show(M, view, false);
}

function header(M) {
  const { mod } = M;
  const meta = (mod.meta || []).filter((r) => r && r.label && !SKIP_META.test(r.label));
  const chips = meta.filter((r) => CHIP_META.test(r.label));
  const mainRows = meta.filter((r) => !CHIP_META.test(r.label) && MAIN_META.test(r.label));
  const more = meta.filter((r) => !CHIP_META.test(r.label) && !MAIN_META.test(r.label));
  const status = M.isInfo ? '' : isConditional(M) ? CONDITIONAL_BADGE : M.status === 'submitted' ? `<span class="badge badge-warn">${icon('clock')} Awaiting stars</span>` : statusBadge(M.status);
  const starsHtml = mod.kind === 'module'
    ? `<span class="s-chip s-chip-stars">${stars(M.data.state.stars || 0, mod.stars_available || 3)}<span>${M.data.state.stars || 0} of ${mod.stars_available} stars</span></span>`
    : mod.kind === 'gate' ? `<span class="s-chip">${icon('flag')} Star Gate milestone</span>` : `<span class="s-chip">${icon('book')} Reading</span>`;
  const dl = (rows) => `<dl class="s-meta">${rows.map((r) => `<div><dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`).join('')}</dl>`;
  return `<header class="s-mhead">
    <div class="s-mhead-top">
      <p class="eyebrow">${esc([mod.code, arcText(mod.arc)].filter(Boolean).join(' · '))}</p>
      <h1>${esc(mod.title)}</h1>
      ${mod.summary && mod.kind !== 'module' ? `<p class="muted">${esc(mod.summary)}</p>` : ''}
      <div class="s-chips">${status}${starsHtml}
        ${chips.map((r) => `<span class="s-chip" title="${esc(r.label)}">${icon('clock')} ${esc(r.value)}</span>`).join('')}
        ${M.isInfo ? '' : `<span class="s-chip">${icon('upload')} Attempt ${Math.min(M.attempts + (['submitted', 'passed', 'locked_out'].includes(M.status) ? 0 : 1), M.maxAttempts)} of ${M.maxAttempts}</span>`}
      </div>
    </div>
    ${mainRows.length || more.length ? `<details class="s-mhead-meta" ${window.matchMedia('(max-width: 760px)').matches ? '' : 'open'}>
      <summary class="s-meta-sum">${icon('book')} Module details</summary>
      ${mainRows.length ? dl(mainRows) : ''}
      ${more.length ? `<details class="s-more"><summary>More about this module</summary>${dl(more)}</details>` : ''}
    </details>` : ''}
  </header>`;
}

function renderSide(M) {
  const total = M.sections.length;
  const nRead = M.sections.filter((s) => M.read.has(s.key)).length;
  const pct = total ? Math.round((nRead / total) * 100) : 0;
  const v = M.view || '';
  const subs = M.data.submissions || [];
  const nReviews = subs.reduce((a, s) => a + (s.reviews || []).length, 0);
  const subLabel = isConditional(M) ? 'One fix needed' : { submitted: 'Submitted, awaiting stars', passed: 'Passed', returned: 'Revise and resubmit', locked_out: 'Talk to your reviewer' }[M.status]
    || (M.data.state.can_submit ? 'Draft, files and disclosure' : 'Draft now, submit after the earlier module');
  const collapsed = M.sideEl.classList.contains('is-collapsed') || (M.sideEl.dataset.init !== '1' && window.matchMedia('(max-width: 980px)').matches);
  M.sideEl.dataset.init = '1';
  M.sideEl.classList.toggle('is-collapsed', collapsed);
  const cur = M.sections.find((s) => v === 'sec:' + s.key);
  M.sideEl.innerHTML = `
    <button class="s-side-toggle" type="button" aria-expanded="${!collapsed}">
      <span><span class="s-side-toggle-lbl">${cur ? esc(cur.title) : v === 'submit' ? 'Submit your work' : v === 'feedback' ? 'Feedback' : 'Contents'}</span>
      <span class="s-side-toggle-sub">${nRead} of ${total} sections read</span></span>${icon('chevron-down')}</button>
    <div class="s-side-inner">
      <div class="s-side-progress">
        <div class="row between"><span class="s-side-h">Sections</span><span class="small muted">${nRead} of ${total} read</span></div>
        <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${nRead}" aria-label="Sections read"><span style="width:${pct}%"></span></div>
      </div>
      <nav class="s-toc">
        ${M.sections.map((s, i) => `<button type="button" class="s-toc-item ${v === 'sec:' + s.key ? 'active' : ''} ${M.read.has(s.key) ? 'is-read' : ''}" data-view="sec:${esc(s.key)}" ${v === 'sec:' + s.key ? 'aria-current="true"' : ''}>
          <span class="s-toc-check" aria-label="${M.read.has(s.key) ? 'Read' : 'Not read yet'}">${M.read.has(s.key) ? icon('check') : `<span>${i + 1}</span>`}</span>
          <span class="s-toc-title">${esc(s.title)}<small>${sectionInfo(M, s).minutes} min${sectionInfo(M, s).steps.length > 1 ? ` · ${sectionInfo(M, s).steps.length} parts` : ''}</small></span></button>`).join('')}
      </nav>
      ${M.isInfo ? '' : `<div class="s-toc-sep"></div>
      <nav class="s-toc s-toc-actions">
        <button type="button" class="s-toc-item s-toc-act ${v === 'submit' ? 'active' : ''}" data-view="submit">
          <span class="s-toc-ico">${icon('upload')}</span><span class="s-toc-title">Submit your work<small>${esc(subLabel)}</small></span></button>
        <button type="button" class="s-toc-item s-toc-act ${v === 'feedback' ? 'active' : ''}" data-view="feedback">
          <span class="s-toc-ico">${icon('inbox')}</span><span class="s-toc-title">Feedback<small>${subs.length ? `${plural(subs.length, 'version')} · ${plural(nReviews, 'review')}` : 'Nothing yet'}</small></span>
          ${M.status === 'returned' || M.status === 'locked_out' ? '<span class="s-dot" aria-label="New feedback"></span>' : ''}</button>
      </nav>`}
    </div>`;
  M.sideEl.querySelector('.s-side-toggle').onclick = () => {
    const c = M.sideEl.classList.toggle('is-collapsed');
    M.sideEl.querySelector('.s-side-toggle').setAttribute('aria-expanded', String(!c));
  };
  M.sideEl.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
    if (window.matchMedia('(max-width: 980px)').matches) M.sideEl.classList.add('is-collapsed');
    M.show(b.dataset.view);
  }));
}

function show(M, v, scroll) {
  if (!v) v = M.sections.length ? 'sec:' + M.sections[0].key : 'submit';
  if (M.view === 'submit' && v !== 'submit') M.draft.flush();
  M.view = v;
  store.set('view.' + M.id, v);
  renderSide(M);
  if (v === 'submit' && !M.isInfo) renderSubmit(M.paneEl, M);
  else if (v === 'feedback' && !M.isInfo) renderFeedback(M.paneEl, M);
  else renderSection(M, v.slice(4));
  if (scroll) {
    const top = M.main.querySelector('.s-player').getBoundingClientRect().top + window.scrollY - 80;
    if (window.scrollY > top) window.scrollTo({ top, behavior: 'smooth' });
  }
}

// ---------- parts: long sections are split by the shared reader ----------
function sectionInfo(M, sec) {
  M.chunks = M.chunks || {};
  if (!M.chunks[sec.key]) {
    const parts = splitParts(sec.html);
    M.chunks[sec.key] = { parts, steps: parts, minutes: readMinutes(parts) };
  }
  return M.chunks[sec.key];
}

function renderSection(M, key) {
  const idx = Math.max(0, M.sections.findIndex((s) => s.key === key));
  const sec = M.sections[idx];
  if (!sec) { M.paneEl.innerHTML = `<div class="card">${emptyState('Nothing to read yet', 'This module has no sections.', 'book')}</div>`; return; }
  const info = sectionInfo(M, sec);
  const n = info.steps.length;
  const steps = store.get('step.' + M.id, {}) || {};
  let step = M.pendingStep === 'last' ? n - 1 : Number.isInteger(M.pendingStep) ? M.pendingStep : (steps[sec.key] || 0);
  M.pendingStep = null;
  step = Math.min(Math.max(0, step), n - 1);
  steps[sec.key] = step; store.set('step.' + M.id, steps);
  const isRead = M.read.has(sec.key);
  const lastSec = idx === M.sections.length - 1;
  const lastStep = step === n - 1;
  const prev = M.sections[idx - 1];
  const next = M.sections[idx + 1];
  let nextLabel;
  if (!lastStep) nextLabel = `Next: ${info.parts[step + 1].title}`;
  else if (isRead) nextLabel = next ? `Next: ${next.title}` : M.isInfo ? 'Back to dashboard' : 'Go to Submit';
  else nextLabel = lastSec ? (M.isInfo ? 'Mark as read and finish' : 'Mark as read and go to Submit') : 'Mark as read and continue';
  const hasBack = step > 0 || !!prev;
  M.paneEl.innerHTML = `<article class="card s-sec">
    <div class="s-sec-head">
      <p class="s-sec-count"><span>Section ${idx + 1} of ${M.sections.length}</span><span class="s-sec-min">${icon('clock')} ${info.minutes} min read</span>${isRead ? `<span class="s-sec-read">${icon('check')} Read</span>` : ''}</p>
      <h2>${esc(sec.title)}</h2>
      ${partStepper(info.parts, step)}
    </div>
    <div class="prose s-prose rd-prose"><div class="s-step" data-step="${step}" tabindex="-1">${info.parts[step].html}</div></div>
    <footer class="s-sec-nav">
      ${hasBack ? `<button class="btn btn-ghost" type="button" data-prev>${icon('chevron-left')} <span>Previous</span></button>` : '<span></span>'}
      <button class="btn btn-primary" type="button" data-next><span>${esc(nextLabel)}</span> ${icon('chevron-right')}</button>
    </footer>
  </article>`;
  polishReading(M.paneEl.querySelector('.s-step'));
  M.paneEl.querySelectorAll('[data-part]').forEach((b) => { b.onclick = () => { M.pendingStep = Number(b.dataset.part); renderSection(M, sec.key); toTop(true); }; });
  function toTop(focus = true) {
    if (focus) { const b = M.paneEl.querySelector('.s-step'); if (b) b.focus({ preventScroll: true }); }
    const card = M.paneEl.querySelector('.s-sec');
    const top = card.getBoundingClientRect().top + window.scrollY - 76;
    if (window.scrollY > top) window.scrollTo({ top, behavior: 'smooth' });
  }
  const prevBtn = M.paneEl.querySelector('[data-prev]');
  if (prevBtn) prevBtn.onclick = () => {
    if (step > 0) { M.pendingStep = step - 1; renderSection(M, sec.key); toTop(); }
    else { M.pendingStep = 'last'; M.show('sec:' + prev.key); }
  };
  const nextBtn = M.paneEl.querySelector('[data-next]');
  nextBtn.onclick = async () => {
    if (!lastStep) { M.pendingStep = step + 1; renderSection(M, sec.key); toTop(); return; }
    if (!isRead) {
      try { await busy(nextBtn, () => api.rpc('mark_section_read', { module_id: M.id, section_key: sec.key })); }
      catch { return; }
      M.read.add(sec.key);
      if (M.status === 'not_started') M.status = 'in_progress';
      if (M.sections.every((s) => M.read.has(s.key))) toast(M.isInfo ? 'All sections read. Nice work.' : 'All sections read. You are ready to work on your submission.', 'success');
    }
    if (next) { M.pendingStep = 0; M.show('sec:' + next.key); }
    else if (M.isInfo) location.hash = '#/student';
    else M.show('submit');
  };
}
