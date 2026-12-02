// #/review/submission/:id : the grading workspace.
import { api } from '../../api.js';
import { esc, icon, md, stars as starIcons, fmtDateTime, toast, modal, enhanceContent } from '../../ui.js';
import {
  overview, avatar, kindBadge, versionBadge, decisionBadge, waitLabel, isOverdue, rvError, humanKey,
} from './common.js';
import { lineDiff, diffStats, renderDiff } from './diff.js';
import { mountRubric, clearDraft, levelLabels } from './rubric.js';
import { openModuleContent } from './student.js';
import { maybeDecompress, displayName, originalMime } from '../../compress.js';

const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
// Only types that cannot run script may be opened in a tab. The mime comes from the student, and a blob: URL
// runs in the portal's origin, so text/html or image/svg+xml would be stored XSS against staff.
const PREVIEWABLE = /^(image\/(png|jpe?g|gif|webp|avif)|text\/plain|application\/pdf)$/i;
// A .gz upload is the student's original file, gzipped by the portal: judge it by the original's type.
// Plain-text formats (csv, markdown) open as text/plain, which never runs script.
const viewMime = (f) => {
  const m = /\.gz$/i.test(f.path || f.name || '') ? originalMime(displayName(f.name), '') : String(f.mime || '').toLowerCase();
  return /^text\/(csv|markdown)$/.test(m) ? 'text/plain' : m;
};

function disclosureHtml(dis) {
  const entries = Object.entries(dis || {}).filter(([k]) => k !== 'honesty');
  const honest = dis && dis.honesty === true;
  const val = (v) => {
    if (v === true) return '<span class="badge badge-info">Yes</span>';
    if (v === false) return '<span class="badge badge-neutral">No</span>';
    if (Array.isArray(v)) return v.length ? `<ul class="rv-ul">${v.map((x) => `<li>${esc(typeof x === 'object' ? Object.values(x || {}).join(': ') : x)}</li>`).join('')}</ul>` : '<span class="muted">None</span>';
    if (v && typeof v === 'object') return `<dl class="rv-dl rv-dl-tight">${Object.entries(v).map(([k, x]) => `<div><dt>${esc(humanKey(k))}</dt><dd>${val(x)}</dd></div>`).join('')}</dl>`;
    const s = String(v ?? '').trim();
    return s ? `<span class="rv-pre">${esc(s)}</span>` : '<span class="muted">Not answered</span>';
  };
  return `
    <div class="rv-honesty ${honest ? 'ok' : 'missing'}">${icon(honest ? 'check' : 'alert')}<span>${honest ? 'Honesty statement confirmed by the student' : 'Honesty statement not confirmed'}</span></div>
    ${entries.length ? `<dl class="rv-dl">${entries.map(([k, v]) => `<div><dt>${esc(humanKey(k))}</dt><dd>${val(v)}</dd></div>`).join('')}</dl>`
      : '<p class="muted small rv-m0">The student did not list any AI tools or human help.</p>'}`;
}

function reviewHtml(r, rubric, { title = 'Review', compact = false } = {}) {
  if (!r) return '';
  const labels = levelLabels(rubric);
  const crit = (rubric && rubric.criteria) || [];
  const scores = Array.isArray(r.scores) ? r.scores : [];
  const mdf = r.micro_defense || {};
  return `<div class="rv-review ${compact ? 'compact' : ''}">
    <div class="rv-review-top"><div class="row">${decisionBadge(r.decision)}${r.decision === 'pass' && r.stars ? starIcons(r.stars) : ''}</div>
      <span class="small muted">${esc(r.reviewer || 'Reviewer')} · ${esc(fmtDateTime(r.created_at))}</span></div>
    ${scores.length ? `<table class="rv-confirm-table"><tbody>${scores.map((s) => {
      const c = crit.find((x) => x.name === s.criterion);
      const desc = c && c.levels ? c.levels[s.level] : '';
      return `<tr><td>${esc(s.criterion)}${desc && !compact ? `<div class="small muted">${esc(desc)}</div>` : ''}</td><td><span class="rv-lvl-pill rv-lvl-${Number(s.level)}">${esc(labels[s.level] || s.level)}</span></td></tr>`;
    }).join('')}</tbody></table>` : ''}
    <div class="rv-label">${esc(title === 'Review' ? 'Feedback' : title)}</div>
    <div class="prose rv-feedback-view">${md(r.feedback || '')}</div>
    ${mdf.held !== undefined ? `<p class="small rv-m0"><strong>Micro-defense:</strong> ${mdf.held ? `held${mdf.score !== null && mdf.score !== undefined ? `, score ${esc(mdf.score)} of 3` : ''}` : 'not held'}${mdf.notes ? ` · ${esc(mdf.notes)}` : ''}</p>` : ''}
  </div>`;
}

export async function renderGrade(main, ctx, go) {
  const id = ctx.params.id;
  let d; let ex = null; let ov = null;
  try {
    [d, ex, ov] = await Promise.all([
      api.rpc('get_submission', { submission_id: id }),
      api.rpc('reviewer_submission_extras', { submission_id: id }).catch(() => null),
      overview(ctx).catch(() => null),
    ]);
  } catch (e) { if (!ctx.isStale()) main.innerHTML = rvError(e); return; }
  if (ctx.isStale()) return;

  const sub = d.submission; const stu = d.student; const mod = d.module;
  const versions = d.versions || []; // newest first
  const reviewsFor = (subId, version) => {
    if (ex && ex.reviews) return ex.reviews.filter((r) => r.submission_id === subId);
    const v = versions.find((x) => x.version === version);
    return v ? v.reviews || [] : [];
  };
  const latest = versions[0] || { version: sub.version };
  const reviewed = sub.status !== 'submitted';
  const prev = versions.find((v) => v.version === sub.version - 1);
  const log = (ex && ex.copilot_log) || d.copilot_log || [];
  const proc = d.process || {};
  const readN = Array.isArray(proc.sections_read) ? proc.sections_read.length : 0;
  const readTotal = (ex && ex.sections_student_total) || proc.sections_total || 0;
  const queue = ov ? ov.queue : [];
  const qi = queue.findIndex((q) => q.submission_id === sub.id);
  const flaggedHere = log.filter((m) => Array.isArray(m.flags) && m.flags.length).length;

  let viewV = sub.version;
  let mode = 'text';

  main.innerHTML = `
  <div class="rv-crumbs"><a class="back" href="#/review">${icon('chevron-left')} Review queue</a>
    <span class="row">${qi >= 0 ? `<span class="small muted">${qi + 1} of ${queue.length} in queue</span>` : ''}
    <button type="button" class="btn btn-primary btn-sm rv-jump" data-jump-rubric>${reviewed ? 'See review' : 'Go to rubric'} ${icon('chevron-down')}</button></span></div>
  <header class="card rv-grade-head">
    <a class="rv-who" href="#/review/student/${esc(stu.id)}" title="Open student profile">${avatar(stu.full_name || stu.username, 'lg')}
      <div class="rv-who-txt"><div class="rv-name">${esc(stu.full_name || stu.username)}</div><div class="small muted">@${esc(stu.username)} · ${esc(stu.tier_name || '')}</div></div></a>
    <div class="rv-gh-mod"><div class="row"><span class="rv-code lg">${esc(mod.code)}</span>${kindBadge(mod.kind)}${versionBadge(sub.version)}</div>
      <h1 class="rv-gh-title">${esc(mod.title)}</h1></div>
    <div class="rv-gh-time">${reviewed ? `<span class="badge badge-${sub.status === 'passed' ? 'success' : 'danger'}">${sub.status === 'passed' ? 'Passed' : 'Returned'}</span>`
      : `<span class="rv-wait ${isOverdue(sub.created_at) ? 'is-overdue' : ''}">${icon('clock')} Waiting ${esc(waitLabel(sub.created_at))}</span>`}
      <span class="small muted">Submitted ${esc(fmtDateTime(sub.created_at))}</span></div>
  </header>

  <div class="rv-work">
    <div class="rv-left stack">
      <section class="card rv-doc">
        <div class="rv-doc-bar">
          ${versions.length > 1 ? `<div class="rv-seg rv-versions" role="tablist" aria-label="Versions">${versions.slice().reverse().map((v) => `<button type="button" role="tab" data-ver="${v.version}">v${v.version}${v.version === sub.version ? ' <span class="rv-dot"></span>' : ''}</button>`).join('')}</div>`
            : '<span class="rv-label rv-m0">Submission</span>'}
          <div class="rv-doc-tools">
            ${prev ? '<div class="rv-seg" data-modes><button type="button" data-mode="text">Text</button><button type="button" data-mode="diff">Changes</button></div>' : ''}
            <span class="small muted" data-wc></span>
          </div>
        </div>
        <div class="rv-doc-note" data-vnote></div>
        <div class="rv-doc-body" data-body tabindex="0" aria-label="Submission text"></div>
        <div data-vreview></div>
        ${d.files.length ? `<div class="rv-files"><div class="rv-label">${icon('paperclip')} Attached files</div>${d.files.map((f, i) => `
          <div class="rv-file"><span class="rv-file-ico">${icon('file')}</span><div class="rv-file-txt"><div class="rv-file-name">${esc(displayName(f.name))}</div><div class="small muted">${esc(fmtSize(Number(f.size) || 0))}${/\.gz$/i.test(f.path || '') ? ' · compressed, opens as the original' : f.mime ? ' · ' + esc(f.mime) : ''}</div></div>
            ${PREVIEWABLE.test(viewMime(f)) ? `<button class="btn btn-ghost btn-sm" data-open="${i}">${icon('eye')} Open</button>` : ''}
            <button class="btn btn-ghost btn-sm" data-dl="${i}">${icon('download')} Download</button></div>`).join('')}</div>` : ''}
      </section>

      ${prev ? `<section class="card rv-prevfb"><div class="card-head"><h2 class="rv-h">${icon('edit')} Feedback on v${prev.version}</h2>
        <button class="btn btn-ghost btn-sm" data-ver-jump="${prev.version}">Read v${prev.version}</button></div>
        <div class="card-body">${reviewsFor(prev.id, prev.version).map((r) => reviewHtml(r, mod.rubric, { compact: true })).join('') || '<p class="muted small rv-m0">No review recorded.</p>'}</div></section>` : ''}

      <section class="card"><div class="card-head"><h2 class="rv-h">${icon('shield')} AI and Human Help Disclosure</h2></div>
        <div class="card-body">${disclosureHtml(sub.disclosure)}</div></section>

      <section class="card"><div class="card-head"><h2 class="rv-h">Process evidence</h2></div>
        <div class="rv-evidence">
          <div class="rv-ev"><div class="rv-ev-num">${readN}<span class="muted">/${readTotal}</span></div><div class="rv-ev-lbl">Sections read</div>
            <div class="progress"><span style="width:${readTotal ? Math.min(100, Math.round((readN / readTotal) * 100)) : 0}%"></span></div></div>
          <div class="rv-ev"><div class="rv-ev-num">${Number(proc.copilot_messages_this_module || 0)}</div><div class="rv-ev-lbl">Compass messages in this module</div></div>
          <div class="rv-ev ${proc.copilot_flags ? 'is-alert' : ''}"><div class="rv-ev-num">${Number(proc.copilot_flags || 0)}</div><div class="rv-ev-lbl">Safeguarding flags (all modules)</div></div>
        </div>
        <details class="rv-acc"><summary>${icon('compass')} Compass log <span class="muted small">${log.length} message${log.length === 1 ? '' : 's'}${flaggedHere ? ` · <span class="rv-danger">${flaggedHere} flagged</span>` : ''}</span>${icon('chevron-down', 'rv-chev')}</summary>
          <div class="rv-acc-body">${log.length ? `<div class="rv-log">${log.map((m) => `<div class="rv-msg rv-msg-${m.role === 'user' ? 'user' : 'ai'} ${Array.isArray(m.flags) && m.flags.length ? 'is-flagged' : ''}">
            <div class="rv-msg-meta">${m.role === 'user' ? esc(stu.full_name || 'Student') : 'Compass'} · ${esc(fmtDateTime(m.created_at))}${Array.isArray(m.flags) && m.flags.length ? ` <span class="badge badge-danger">${icon('flag')} ${esc(m.flags.join(', '))}</span>` : ''}</div>
            <div class="rv-msg-body">${md(m.content)}</div></div>`).join('')}</div>` : '<p class="muted small rv-m0">The student did not use Compass in this module.</p>'}</div></details>
      </section>

      <section class="card rv-specs">
        ${[['deliverable', 'Deliverable spec', 'file', mod.deliverable], ['quality_gate', mod.kind === 'gate' ? 'Gate rubric' : 'Quality gate rubric', 'check', mod.quality_gate], ['reviewer_notes', 'Reviewer notes', 'lock', mod.reviewer_notes]]
          .map(([k, t, ic, html]) => `<details class="rv-acc" data-spec="${k}"><summary>${icon(ic)} ${esc(t)}${k === 'reviewer_notes' ? ' <span class="badge badge-warn">Staff only</span>' : ''}${icon('chevron-down', 'rv-chev')}</summary>
            <div class="rv-acc-body prose">${html || '<p class="muted">Not provided for this module.</p>'}</div></details>`).join('')}
        <div class="rv-specs-foot"><button class="btn btn-ghost btn-sm" data-fullmod>${icon('book')} View full module content</button></div>
      </section>
    </div>

    <aside class="rv-right" data-right></aside>
  </div>`;

  main.querySelectorAll('.rv-specs .prose').forEach((el) => enhanceContent(el));
  const body = main.querySelector('[data-body]');
  const vnote = main.querySelector('[data-vnote]');
  const vreview = main.querySelector('[data-vreview]');
  const wc = main.querySelector('[data-wc]');

  const drawDoc = () => {
    const v = versions.find((x) => x.version === viewV) || { body: sub.body, version: sub.version };
    const p = versions.find((x) => x.version === viewV - 1);
    main.querySelectorAll('[data-ver]').forEach((b) => { const on = Number(b.dataset.ver) === viewV; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    const modes = main.querySelector('[data-modes]');
    if (modes) {
      modes.hidden = !p;
      modes.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    }
    const words = (v.body || '').trim().split(/\s+/).filter(Boolean).length;
    if (mode === 'diff' && p) {
      const df = lineDiff(p.body, v.body); const s = diffStats(df);
      wc.innerHTML = `<span class="rv-add">+${s.added}</span> <span class="rv-del">-${s.removed}</span> lines vs v${p.version}`;
      body.className = 'rv-doc-body is-diff';
      body.innerHTML = renderDiff(df);
    } else {
      wc.textContent = `${words.toLocaleString()} words`;
      body.className = 'rv-doc-body';
      body.innerHTML = `<div class="rv-text">${esc(v.body)}</div>`;
    }
    if (viewV !== sub.version) {
      vnote.innerHTML = `<div class="notice info">${icon('eye')}<span>You are reading <strong>v${viewV}</strong>${viewV < sub.version ? ', an earlier version' : ''}. ${reviewed ? '' : `Your grade applies to v${sub.version}.`} <button type="button" class="rv-linkbtn" data-ver-jump="${sub.version}">Back to v${sub.version}</button></span></div>`;
      const vv = versions.find((x) => x.version === viewV);
      const rs = vv ? reviewsFor(vv.id, vv.version) : [];
      vreview.innerHTML = rs.length ? `<div class="rv-vreview"><div class="rv-label">Review of v${viewV}</div>${rs.map((r) => reviewHtml(r, mod.rubric, { compact: true })).join('')}</div>` : '';
    } else {
      vnote.innerHTML = sub.version < latest.version
        ? `<div class="notice warn">${icon('alert')}<span>A newer version (v${latest.version}) exists. <a href="#/review/submission/${esc(latest.id)}">Open v${latest.version}</a></span></div>` : '';
      vreview.innerHTML = '';
    }
  };
  drawDoc();

  main.addEventListener('click', async (e) => {
    const vb = e.target.closest('[data-ver], [data-ver-jump]');
    if (vb) {
      viewV = Number(vb.dataset.ver || vb.dataset.verJump);
      if (!versions.find((x) => x.version === viewV - 1)) mode = 'text';
      drawDoc();
      if (vb.dataset.verJump) main.querySelector('.rv-doc').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const mb = e.target.closest('[data-mode]');
    if (mb) { mode = mb.dataset.mode; drawDoc(); return; }
    const fb = e.target.closest('[data-dl], [data-open]');
    if (fb) {
      const f = d.files[Number(fb.dataset.dl ?? fb.dataset.open)];
      const vm = viewMime(f);
      const opening = fb.dataset.open !== undefined && PREVIEWABLE.test(vm);
      const win = opening ? window.open('', '_blank') : null;
      if (win) win.opener = null;
      fb.disabled = true;
      try {
        const blob = await maybeDecompress(await api.download(f.path), f.path, opening ? vm : '');
        // inline: an allowlisted safe type; download: always opaque bytes, never rendered by the browser
        const url = URL.createObjectURL(new Blob([blob], { type: opening ? vm : 'application/octet-stream' }));
        if (opening && win) { win.location.href = url; }
        else {
          const a = document.createElement('a'); a.href = url; a.download = displayName(f.name); document.body.appendChild(a); a.click(); a.remove();
        }
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } catch (err) { if (win) win.close(); toast(err.message || 'Could not open this file.', 'error'); }
      finally { fb.disabled = false; }
      return;
    }
    if (e.target.closest('[data-fullmod]')) openModuleContent(mod.id, stu.id);
    if (e.target.closest('[data-jump-rubric]')) main.querySelector('[data-right]').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const right = main.querySelector('[data-right]');
  if (reviewed || sub.version < latest.version) {
    const rs = reviewsFor(sub.id, sub.version);
    right.innerHTML = `<div class="card rv-panel"><div class="rv-panel-head"><h2 class="rv-h">Review</h2><span class="badge badge-neutral">${icon('lock')} Read only</span></div>
      <div class="rv-panel-body">${rs.length ? rs.map((r) => reviewHtml(r, mod.rubric)).join('') : '<p class="muted">This version was not reviewed.</p>'}
      <div class="rv-panel-foot">${queue.length ? `<a class="btn btn-primary btn-block" href="#/review/submission/${esc(queue[0].submission_id)}">Next in queue ${icon('chevron-right')}</a>` : '<a class="btn btn-ghost btn-block" href="#/review">Back to the queue</a>'}</div></div></div>`;
    return;
  }

  // Phones: a sticky bar keeps "Submit review" one tap away while reading the submission above the rubric.
  const bar = document.createElement('div');
  bar.className = 'rv-mbar';
  bar.innerHTML = `<button type="button" class="btn btn-ghost" data-mbar-rubric>${icon('chevron-down')} Rubric</button><button type="button" class="btn btn-primary" data-mbar-submit>${icon('send')} Submit review</button>`;
  main.appendChild(bar);
  main.classList.add('has-mbar');
  bar.addEventListener('click', (e) => {
    if (e.target.closest('[data-mbar-rubric]')) right.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (e.target.closest('[data-mbar-submit]')) {
      const b = right.querySelector('[data-submit]');
      if (b) { b.click(); setTimeout(() => { const pr = right.querySelector('.rv-problems'); if (pr) pr.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 50); }
    }
  });

  mountRubric(right, {
    submissionId: sub.id, module: mod,
    onSubmit: (payload, summary) => {
      modal({
        title: 'Confirm review', body: summary,
        actions: [
          { label: 'Keep editing' },
          {
            label: payload.decision === 'not_yet' ? 'Return to student' : 'Submit review', kind: 'primary',
            onClick: async (el) => {
              try {
                await api.rpc('review_submission', payload);
              } catch (err) { toast(err.message || 'Could not save the review.', 'error', 6000); return true; }
              clearDraft(sub.id);
              let next = null;
              try { const o = await overview(ctx); next = o.queue.find((q) => q.submission_id !== sub.id) || null; } catch { /* fall back to queue */ }
              const verb = payload.decision === 'pass' ? 'Passed' : payload.decision === 'conditional' ? 'Conditional pass sent' : 'Returned';
              toast(`${verb}: ${stu.full_name || stu.username}, ${mod.code}.${next ? ' Opening the next submission.' : ' The queue is clear.'}`, 'success');
              go(next ? `#/review/submission/${next.submission_id}` : '#/review');
              return false;
            },
          },
        ],
      });
    },
  });
}

