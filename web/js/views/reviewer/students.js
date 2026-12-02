// #/review/students : card grid of students.
import { esc, icon, emptyState, debounce } from '../../ui.js';
import { overview, mineToggle, wireMineToggle, isAdmin, mineOnly, avatar, lastSeen, pct, rvError } from './common.js';

let lastQ = '';

export async function renderStudents(main, ctx, go) {
  let data;
  try { data = await overview(ctx); } catch (e) { if (!ctx.isStale()) main.innerHTML = rvError(e); return; }
  if (ctx.isStale()) return;
  const admin = isAdmin(ctx);
  const all = admin && !mineOnly(ctx);

  main.innerHTML = `
  <div class="page-head">
    <div><p class="eyebrow">Reviewer</p><h1>${all ? 'All students' : 'My students'}</h1>
      <p class="muted">${all ? 'Every student in the program.' : 'Students assigned to you for review.'} Open a card for the full profile and history.</p></div>
    <div class="row">${mineToggle(ctx)}</div>
  </div>
  <div class="toolbar">
    <label class="rv-search">${icon('search')}<input type="search" placeholder="Search by name or username" aria-label="Search students" value="${esc(lastQ)}" data-q></label>
    <span class="muted small" data-count></span>
  </div>
  <div data-grid></div>`;
  wireMineToggle(main, () => go('#/review/students'));

  const grid = main.querySelector('[data-grid]');
  const count = main.querySelector('[data-count]');
  const draw = () => {
    const q = lastQ.trim().toLowerCase();
    const list = data.students.filter((s) => !q || `${s.full_name} ${s.username}`.toLowerCase().includes(q));
    count.textContent = `${list.length} student${list.length === 1 ? '' : 's'}`;
    if (!data.students.length) {
      grid.innerHTML = `<div class="card">${emptyState(all ? 'No students yet' : 'No students assigned yet',
        all ? 'Students appear here once an admin creates them.' : 'An admin assigns students to reviewers. Once you have some, they will appear here.', 'users')}</div>`;
      return;
    }
    if (!list.length) { grid.innerHTML = `<div class="card">${emptyState('No students match', 'Try a different name.', 'search')}</div>`; return; }
    grid.innerHTML = `<div class="grid rv-student-grid">${list.map((s) => {
      const p = pct(s.passed, s.total);
      return `<a class="card link-card rv-student-card ${s.is_active ? '' : 'is-inactive'}" href="#/review/student/${esc(s.id)}">
        <div class="rv-who">${avatar(s.full_name || s.username, 'lg')}<div class="rv-who-txt"><h3>${esc(s.full_name || s.username)}</h3>
          <div class="muted small">@${esc(s.username)}</div></div>
          ${s.awaiting ? `<span class="rv-awaiting" title="Submissions awaiting review">${Number(s.awaiting)} awaiting</span>` : ''}</div>
        <div class="row between rv-meta"><span class="badge badge-brand">${esc(s.tier_name || 'No tier')}</span><span class="rv-starcount" title="Stars earned">${icon('star-fill')} ${Number(s.stars)} ${Number(s.stars) === 1 ? 'star' : 'stars'}</span></div>
        <div><div class="row between small"><span class="muted">Progress</span><span><strong>${Number(s.passed)}</strong> of ${Number(s.total)} passed</span></div>
          <div class="progress" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100"><span style="width:${p}%"></span></div></div>
        <div class="row between small muted rv-card-foot"><span>${icon('clock')} ${esc(lastSeen(s.last_seen_at))}</span>${s.is_active ? '' : '<span class="badge badge-neutral">Inactive</span>'}<span class="rv-open">Open ${icon('chevron-right')}</span></div>
      </a>`;
    }).join('')}</div>`;
  };
  draw();
  const inp = main.querySelector('[data-q]');
  const d = debounce(draw, 120);
  inp.addEventListener('input', () => { lastQ = inp.value; d(); });
}
