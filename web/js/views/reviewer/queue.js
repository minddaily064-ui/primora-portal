// #/review : the review queue (oldest first), stat chips, filters and recent decisions.
import { recoveryNudge } from '../auth.js';
import { esc, icon, stars, emptyState, fmtDateTime, timeAgo, debounce } from '../../ui.js';
import {
  overview, mineToggle, wireMineToggle, isAdmin, mineOnly, isOverdue, waitLabel, avatar, kindBadge, versionBadge,
  decisionBadge, rvError, OVERDUE_DAYS,
} from './common.js';

const filters = { tier: '', kind: '', q: '' };

// Students can submit the next module before the previous one is reviewed: keep each student's items together,
// students ordered by their oldest waiting item, items oldest first.
function grouped(rows) {
  const by = new Map();
  rows.slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at)).forEach((r) => {
    if (!by.has(r.student_id)) by.set(r.student_id, []);
    by.get(r.student_id).push(r);
  });
  return [...by.values()].flatMap((g) => g.map((r, i) => ({ r, i, n: g.length })));
}

export async function renderQueue(main, ctx, go) {
  let data;
  try { data = await overview(ctx); } catch (e) { if (!ctx.isStale()) main.innerHTML = rvError(e, '#/review/students', 'My students'); return; }
  if (ctx.isStale()) return;

  const admin = isAdmin(ctx);
  const tierOf = Object.fromEntries(data.students.map((s) => [s.id, s]));
  const tiers = [...new Map(data.students.filter((s) => s.tier_id).map((s) => [s.tier_id, s.tier_name || s.tier_id])).entries()];
  const queue = data.queue.map((q) => ({ ...q, tier_id: (tierOf[q.student_id] || {}).tier_id || '', tier_name: (tierOf[q.student_id] || {}).tier_name || '' }));
  const overdue = queue.filter((q) => isOverdue(q.created_at)).length;
  const scopeLabel = admin && !mineOnly(ctx) ? 'All students' : 'My students';
  const first = queue.slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at))[0];

  main.innerHTML = `
  <div class="page-head">
    <div><p class="eyebrow">Reviewer</p><h1>Review queue</h1>
      <p class="muted">Oldest submissions first. Aim to return feedback within ${OVERDUE_DAYS} days.</p></div>
    <div class="row">${mineToggle(ctx)}${first ? `<a class="btn btn-primary" href="#/review/submission/${esc(first.submission_id)}">${icon('play')} Start with the oldest</a>` : ''}</div>
  </div>
  <div data-recovery-nudge></div>
  <div class="rv-chips">
    <div class="rv-chip"><span class="rv-chip-ico">${icon('inbox')}</span><div><div class="rv-chip-num" data-stat="awaiting">${queue.length}</div><div class="rv-chip-lbl">Awaiting review</div></div></div>
    <div class="rv-chip ${overdue ? 'is-alert' : ''}"><span class="rv-chip-ico">${icon('clock')}</span><div><div class="rv-chip-num" data-stat="overdue">${overdue}</div><div class="rv-chip-lbl">Overdue (over ${OVERDUE_DAYS} days)</div></div></div>
    <a class="rv-chip rv-chip-link" href="#/review/students"><span class="rv-chip-ico">${icon('users')}</span><div><div class="rv-chip-num" data-stat="students">${data.students.length}</div><div class="rv-chip-lbl">${scopeLabel}</div></div></a>
  </div>

  <section class="card rv-section">
    <div class="card-head"><h2 class="rv-h">Waiting for you</h2><span class="muted small" data-count></span></div>
    <div class="rv-filters">
      <label class="rv-search">${icon('search')}<input type="search" placeholder="Search by student" aria-label="Search by student" data-f="q" value="${esc(filters.q)}"></label>
      <select data-f="tier" aria-label="Filter by tier"><option value="">All tiers</option>${tiers.map(([id, n]) => `<option value="${esc(id)}" ${filters.tier === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <select data-f="kind" aria-label="Filter by kind"><option value="">Modules and gates</option>
        <option value="module" ${filters.kind === 'module' ? 'selected' : ''}>Modules only</option><option value="gate" ${filters.kind === 'gate' ? 'selected' : ''}>Star Gates only</option></select>
    </div>
    <div data-list></div>
  </section>

  <section class="card rv-section">
    <div class="card-head"><h2 class="rv-h">Your recent decisions</h2></div>
    ${data.reviewed_recently.length ? `<ul class="rv-recent">${data.reviewed_recently.map((r) => `
      <li><a href="#/review/submission/${esc(r.submission_id)}">
        <span class="rv-recent-main"><strong>${esc(r.student_name)}</strong><span class="rv-code">${esc(r.module_code)}</span></span>
        <span class="rv-recent-meta">${decisionBadge(r.decision)}${r.decision === 'pass' && r.stars ? stars(r.stars) : ''}<span class="muted small" title="${esc(fmtDateTime(r.created_at))}">${esc(timeAgo(r.created_at))}</span>${icon('chevron-right')}</span>
      </a></li>`).join('')}</ul>`
    : emptyState('No decisions yet', 'Reviews you complete will be listed here so you can find them again.', 'check')}
  </section>`;
  if (!admin) recoveryNudge(main.querySelector('[data-recovery-nudge]'), ctx.session.profile);

  wireMineToggle(main, () => go('#/review'));
  const list = main.querySelector('[data-list]');
  const count = main.querySelector('[data-count]');

  const draw = () => {
    const q = filters.q.trim().toLowerCase();
    const rows = queue.filter((r) => (!filters.tier || r.tier_id === filters.tier) && (!filters.kind || r.kind === filters.kind)
      && (!q || `${r.student_name} ${r.username}`.toLowerCase().includes(q)));
    count.textContent = rows.length === queue.length ? `${queue.length} submission${queue.length === 1 ? '' : 's'}` : `${rows.length} of ${queue.length} shown`;
    if (!queue.length) {
      list.innerHTML = `<div class="rv-empty-good">${icon('check', 'big')}<h3>All caught up</h3><p>Nothing is waiting for review. New submissions appear here the moment a student sends them.</p></div>`;
      return;
    }
    if (!rows.length) { list.innerHTML = emptyState('No submissions match', 'Try clearing the search or filters.', 'search'); return; }
    list.innerHTML = `<div class="rv-table-wrap"><table class="data-table rv-queue">
      <thead><tr><th>Student</th><th>Module</th><th>Kind</th><th>Version</th><th>Waiting</th><th><span class="sr-only">Action</span></th></tr></thead>
      <tbody>${grouped(rows).map(({ r, i, n }) => {
        const od = isOverdue(r.created_at);
        return `<tr class="${od ? 'is-overdue' : ''} ${n > 1 ? (i === 0 ? 'rv-grp-first' : 'rv-grp-more') : ''}" data-sid="${esc(r.submission_id)}" data-student="${esc(r.student_id)}">
        <td data-label="Student">${i === 0 ? `<div class="rv-who">${avatar(r.student_name || r.username)}<div><div class="rv-name">${esc(r.student_name || r.username)}${n > 1 ? ` <span class="badge badge-info rv-grp-count" title="Submissions waiting from this student">${n} waiting</span>` : ''}</div>
          <div class="muted small">@${esc(r.username)}${r.tier_name ? ' · ' + esc(r.tier_name) : ''}</div></div></div>`
          : `<div class="rv-grp-cont muted small">${icon('chevron-right')} Also from ${esc((r.student_name || r.username).split(/\s+/)[0])}</div>`}</td>
        <td data-label="Module"><span class="rv-code">${esc(r.module_code)}</span> <span class="rv-title">${esc(r.module_title)}</span></td>
        <td data-label="Kind">${kindBadge(r.kind)}</td>
        <td data-label="Version">${versionBadge(r.version)}</td>
        <td data-label="Waiting"><span class="rv-wait ${od ? 'is-overdue' : ''}" title="Submitted ${esc(fmtDateTime(r.created_at))}">${od ? icon('alert') : icon('clock')} ${esc(waitLabel(r.created_at))}</span></td>
        <td class="actions"><a class="btn btn-primary btn-sm" href="#/review/submission/${esc(r.submission_id)}">Review ${icon('chevron-right')}</a></td>
      </tr>`;
      }).join('')}</tbody></table></div>`;
  };
  draw();
  const onSearch = debounce(() => draw(), 120);
  main.querySelectorAll('[data-f]').forEach((el) => {
    el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => { filters[el.dataset.f] = el.value; el.tagName === 'INPUT' ? onSearch() : draw(); });
  });
  // whole row is clickable for speed
  list.addEventListener('click', (e) => {
    if (e.target.closest('a, button')) return;
    const tr = e.target.closest('tr[data-sid]');
    if (tr) go(`#/review/submission/${tr.dataset.sid}`);
  });
}
