// #/review/student/:id : student profile, module timeline, submissions history, Compass usage.
import { api } from '../../api.js';
import { esc, icon, stars, statusBadge, fmtDate, fmtDateTime, emptyState, modal, loading, enhanceContent } from '../../ui.js';
import { mountReader } from '../../reader.js';
import { avatar, pct, lastSeen, rvError, RESEARCH_FIELDS, kindBadge, versionBadge } from './common.js';

const subStatus = { submitted: ['Awaiting review', 'warn'], returned: ['Returned', 'danger'], passed: ['Passed', 'success'] };

export async function renderStudent(main, ctx) {
  const sid = ctx.params.id;
  let d;
  try { d = await api.rpc('reviewer_student', { student_id: sid }); } catch (e) { if (!ctx.isStale()) main.innerHTML = rvError(e, '#/review/students', 'Back to students'); return; }
  if (ctx.isStale()) return;
  const s = d.student;
  if (!s) { main.innerHTML = rvError(new Error('Student not found'), '#/review/students', 'Back to students'); return; }
  const graded = d.modules.filter((m) => m.kind !== 'info');
  const starsPossible = d.modules.filter((m) => m.kind === 'module').reduce((a, m) => a + Number(m.stars_available || 0), 0);
  const p = pct(s.passed, s.total);
  const research = s.research || {};
  const latestByModule = {};
  d.submissions.forEach((x) => { if (!latestByModule[x.module_id]) latestByModule[x.module_id] = x; });
  const filledResearch = RESEARCH_FIELDS.filter(([k]) => String(research[k] ?? '').trim());

  main.innerHTML = `
  <a class="back" href="#/review/students">${icon('chevron-left')} Students</a>
  <section class="card rv-profile-head">
    <div class="rv-who">${avatar(s.full_name || s.username, 'xl')}
      <div class="rv-who-txt"><h1>${esc(s.full_name || s.username)}</h1>
        <div class="row small muted"><span>@${esc(s.username)}</span><span class="badge badge-brand">${esc(s.tier_name || 'No tier')}</span>
          ${s.is_active ? '' : '<span class="badge badge-neutral">Inactive</span>'}<span>${icon('clock')} ${esc(lastSeen(s.last_seen_at))}</span></div></div></div>
    <div class="rv-head-stats">
      <div class="rv-hs"><div class="rv-hs-num">${icon('star-fill', 'rv-gold')} ${Number(s.stars)}<span class="muted">/${starsPossible}</span></div><div class="rv-hs-lbl">Stars</div></div>
      <div class="rv-hs rv-hs-wide"><div class="rv-hs-num">${Number(s.passed)}<span class="muted">/${Number(s.total)}</span></div><div class="rv-hs-lbl">Passed</div>
        <div class="progress" aria-label="${p}% passed"><span style="width:${p}%"></span></div></div>
      <div class="rv-hs"><div class="rv-hs-num ${s.awaiting ? 'rv-warn' : ''}">${Number(s.awaiting)}</div><div class="rv-hs-lbl">Awaiting</div></div>
    </div>
  </section>

  <div class="rv-profile-grid">
    <div class="stack">
      <section class="card">
        <div class="card-head"><h2 class="rv-h">Module timeline</h2><span class="muted small">${esc(s.tier_name || '')}</span></div>
        ${d.modules.length ? `<ol class="rv-timeline">${d.modules.map((m) => {
          const sub = latestByModule[m.id];
          const st = m.kind === 'info' ? '' : statusBadge(m.status);
          return `<li class="rv-tl rv-tl-${esc(m.status)} rv-tl-${esc(m.kind)}">
            <span class="rv-tl-dot" aria-hidden="true">${m.status === 'passed' ? icon('check') : m.kind === 'gate' ? icon('shield') : ''}</span>
            <div class="rv-tl-body">
              <div class="rv-tl-top"><span class="rv-code">${esc(m.code)}</span><span class="rv-tl-title">${esc(m.title)}</span></div>
              <div class="rv-tl-meta">${m.kind === 'info' ? '<span class="badge badge-neutral">Reading</span>' : st}
                ${m.kind === 'module' && m.status === 'passed' ? stars(m.stars, m.stars_available) : ''}
                ${m.kind === 'gate' ? kindBadge('gate') : ''}
                ${m.attempts ? `<span class="muted small">${Number(m.attempts)} attempt${m.attempts === 1 ? '' : 's'}</span>` : ''}
                ${m.sections_read ? `<span class="muted small">${Number(m.sections_read)} sections read</span>` : ''}</div>
            </div>
            <div class="rv-tl-actions">
              ${sub ? `<a class="btn btn-sm ${sub.status === 'submitted' ? 'btn-primary' : 'btn-ghost'}" href="#/review/submission/${esc(sub.id)}">${sub.status === 'submitted' ? 'Review' : 'Latest work'}</a>` : ''}
              <button class="btn btn-ghost btn-sm" data-view="${esc(m.id)}" title="View module content including staff-only sections">${icon('book')} Content</button>
            </div>
          </li>`;
        }).join('')}</ol>` : emptyState('No modules', 'This student has no tier, or the tier has no modules yet.', 'layers')}
      </section>

      <section class="card">
        <div class="card-head"><h2 class="rv-h">Submission history</h2><span class="muted small">${d.submissions.length} total</span></div>
        ${d.submissions.length ? `<div class="rv-table-wrap"><table class="data-table rv-subs"><thead><tr><th>Module</th><th>Version</th><th>Status</th><th>Submitted</th><th></th></tr></thead><tbody>
          ${d.submissions.map((x) => { const [l, k] = subStatus[x.status] || [x.status, 'neutral']; return `<tr>
            <td data-label="Module"><span class="rv-code">${esc(x.module_code)}</span></td><td data-label="Version">${versionBadge(x.version)}</td>
            <td data-label="Status"><span class="badge badge-${k}">${esc(l)}</span></td><td data-label="Submitted" title="${esc(fmtDateTime(x.created_at))}">${esc(fmtDate(x.created_at))}</td>
            <td class="actions"><a class="btn btn-sm ${x.status === 'submitted' ? 'btn-primary' : 'btn-ghost'}" href="#/review/submission/${esc(x.id)}">${x.status === 'submitted' ? 'Review' : 'Open'} ${icon('chevron-right')}</a></td></tr>`; }).join('')}
        </tbody></table></div>` : emptyState('Nothing submitted yet', 'Submissions will appear here with links to the grading view.', 'file')}
      </section>
    </div>

    <aside class="stack">
      <section class="card">
        <div class="card-head"><h2 class="rv-h">Research profile</h2></div>
        <div class="card-body">${filledResearch.length ? `<dl class="rv-dl">${filledResearch.map(([k, l]) => `<div><dt>${esc(l)}</dt><dd>${esc(research[k])}</dd></div>`).join('')}</dl>`
          : '<p class="muted small rv-m0">The student has not filled in their research profile yet.</p>'}</div>
      </section>
      <section class="card">
        <div class="card-head"><h2 class="rv-h">${icon('compass')} Compass usage</h2></div>
        <div class="card-body rv-compass">
          <div><div class="rv-hs-num">${Number(d.copilot.messages_total)}</div><div class="rv-hs-lbl">Messages sent</div></div>
          <div><div class="rv-hs-num ${d.copilot.flagged ? 'rv-danger' : ''}">${Number(d.copilot.flagged)}</div><div class="rv-hs-lbl">Flagged</div></div>
        </div>
        ${d.copilot.flagged ? `<div class="notice danger rv-notice-in">${icon('shield')}<span>Some messages triggered safeguarding. Admins have been alerted; check the Compass log on the relevant submission.</span></div>` : ''}
      </section>
    </aside>
  </div>`;

  main.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (b) openModuleContent(b.dataset.view, sid);
  });
}

export async function openModuleContent(moduleId, studentId) {
  const m = modal({ title: 'Module content', body: loading('Loading module'), wide: true, actions: [{ label: 'Close' }] });
  const body = m.el.querySelector('.modal-body');
  m.el.querySelector('.modal').classList.add('rv-content-modal');
  try {
    const d = await api.rpc('get_module', { module_id: moduleId, student_id: studentId });
    const mod = d.module;
    m.el.querySelector('.modal-head h3').textContent = `${mod.code}: ${mod.title}`;
    const secs = mod.sections || [];
    body.innerHTML = `
      ${mod.summary ? `<p class="muted">${esc(mod.summary)}</p>` : ''}
      ${secs.length > 1 ? `<nav class="rv-toc" aria-label="Sections">${secs.map((s, i) => `<a href="#" data-jump="${i}" class="${s.audience === 'staff' ? 'is-staff' : ''}">${esc(s.title || s.key)}</a>`).join('')}</nav>` : ''}
      ${secs.map((s, i) => `<section class="rv-sec ${s.audience === 'staff' ? 'is-staff' : ''}" data-sec="${i}">
        <h3>${esc(s.title || s.key)} ${s.audience === 'staff' ? `<span class="badge badge-warn">${icon('lock')} Staff only</span>` : ''}</h3>
        <div data-reader="${i}"></div></section>`).join('') || emptyState('No content', 'This module has no sections yet.', 'book')}`;
    body.querySelectorAll('[data-reader]').forEach((el) => mountReader(el, secs[Number(el.dataset.reader)].html || '', { compact: true }));
    body.addEventListener('click', (e) => {
      const a = e.target.closest('[data-jump]');
      if (!a) return;
      e.preventDefault();
      const t = body.querySelector(`[data-sec="${a.dataset.jump}"]`);
      if (t) body.scrollTo({ top: t.offsetTop - body.offsetTop - 8, behavior: 'smooth' });
    });
  } catch (e) {
    body.innerHTML = rvError(e, '#/review', 'Review queue');
  }
  return m;
}

