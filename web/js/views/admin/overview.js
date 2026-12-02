// #/admin : console overview.
import { api } from '../../api.js';
import { esc, icon, fmtDateTime, timeAgo, emptyState, busy, toast, confirmDialog } from '../../ui.js';
import { recoveryNudge } from '../auth.js';
import { pageHead, statCard, resetPasswordFlow, auditText, auditTarget, AUDIT_ICON } from './common.js';

export async function renderOverview(main, ctx, { go }) {
  const [ov, cur, users] = await Promise.all([api.rpc('admin_overview'), api.rpc('list_curriculum'), api.rpc('admin_list_users')]);
  const names = Object.fromEntries(users.map((u) => [u.id, u.username]));
  if (ctx.isStale()) return;
  const c = ov.counts;
  const first = String(ctx.session.profile.full_name || ctx.session.profile.username).split(/\s+/)[0];
  const tierMeta = Object.fromEntries(cur.tiers.map((t) => [t.id, t]));

  main.innerHTML = `
    ${pageHead({ title: `Good ${greeting()}, ${first}`, sub: 'Everything that needs your attention across the programme.',
      actions: `<a class="btn btn-ghost" href="#/admin/curriculum">${icon('layers')} Curriculum</a>
        <a class="btn btn-primary" href="#/admin/users?add=1">${icon('plus')} Add person</a>` })}
    <div data-recovery-nudge></div>
    <section class="adm-stats" aria-label="Key numbers">
      ${statCard({ num: c.students, label: 'Active students', href: '#/admin/users?role=student', iconName: 'users' })}
      ${statCard({ num: c.reviewers, label: 'Reviewers', href: '#/admin/users?role=reviewer', iconName: 'user' })}
      ${statCard({ num: c.awaiting_review, label: 'Awaiting review', href: '#/review', iconName: 'inbox' })}
      ${statCard({ num: c.overdue_reviews, label: 'Overdue reviews', href: '#/review', alert: c.overdue_reviews > 0, iconName: 'clock', hint: 'Waiting more than 5 days' })}
      ${statCard({ num: c.unassigned_students, label: 'Unassigned students', href: '#/admin/users?status=unassigned', alert: c.unassigned_students > 0, iconName: 'user', hint: 'No reviewer yet' })}
      ${statCard({ num: c.open_resets, label: 'Password resets', href: '#resets', alert: c.open_resets > 0, iconName: 'key', hint: 'Open requests' })}
      ${statCard({ num: c.open_alerts, label: 'Safeguarding alerts', href: '#/admin/safeguarding', alert: c.open_alerts > 0, iconName: 'shield', hint: 'Open, act today' })}
      ${statCard({ num: c.copilot_today, label: 'Compass questions today', iconName: 'compass' })}
    </section>

    <div class="adm-grid-2">
      <section class="card adm-panel" id="resets-panel">
        <div class="card-head"><h3>${icon('key')} Password reset requests</h3>${c.open_resets ? `<span class="badge badge-danger">${c.open_resets} open</span>` : ''}</div>
        <div data-resets></div>
      </section>
      <section class="card adm-panel">
        <div class="card-head"><h3>${icon('shield')} Safeguarding alerts</h3><a class="small" href="#/admin/safeguarding">View all ${icon('chevron-right')}</a></div>
        <div data-alerts></div>
      </section>
    </div>

    <section class="adm-section">
      <div class="row between adm-section-head"><h2>Tiers</h2><a class="small" href="#/admin/curriculum">Manage curriculum ${icon('chevron-right')}</a></div>
      <div class="adm-tier-summary">${ov.tiers.length ? ov.tiers.map((t) => `
        <a class="card adm-tier-mini ${t.is_active ? '' : 'inactive'}" href="#/admin/curriculum?tier=${encodeURIComponent(t.id)}">
          <div class="row between"><span class="adm-tier-pos">${esc(t.position)}</span>${t.is_active ? '' : '<span class="badge badge-neutral">Inactive</span>'}</div>
          <h3>${esc(t.name)}</h3>
          <p class="muted small">${esc((tierMeta[t.id] || {}).tagline || '')}</p>
          <div class="adm-tier-nums"><span><strong>${t.students}</strong> ${t.students === 1 ? 'student' : 'students'}</span><span><strong>${t.modules}</strong> ${t.modules === 1 ? 'module' : 'modules'}</span></div>
        </a>`).join('') : emptyState('No tiers yet', 'Create the first tier in Curriculum.', 'layers')}</div>
    </section>

    <section class="card adm-panel">
      <div class="card-head"><h3>${icon('clock')} Recent activity</h3><a class="small" href="#/admin/settings?section=audit">Full audit log ${icon('chevron-right')}</a></div>
      ${ov.recent.length ? `<ul class="adm-feed">${ov.recent.map((r) => `
        <li><span class="adm-feed-ico">${icon(AUDIT_ICON[r.action] || 'flag')}</span>
          <span class="adm-feed-text"><strong>${esc(r.actor || 'system')}</strong> ${esc(auditText(r.action))} ${auditTarget(r, names) ? `<span class="adm-mono">${esc(auditTarget(r, names))}</span>` : ''}</span>
          <time class="muted small" title="${esc(fmtDateTime(r.created_at))}">${esc(timeAgo(r.created_at))}</time></li>`).join('')}</ul>`
        : emptyState('No activity yet', '', 'clock')}
    </section>`;
  recoveryNudge(main.querySelector('[data-recovery-nudge]'), ctx.session.profile);

  // stat card "#resets" scrolls instead of routing
  main.querySelector('a[href="#resets"]').addEventListener('click', (e) => {
    e.preventDefault(); main.querySelector('#resets-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const resetsHost = main.querySelector('[data-resets]');
  const drawResets = (list) => {
    resetsHost.innerHTML = list.length ? `<ul class="adm-list">${list.map((r) => `
      <li data-id="${r.id}">
        <div class="adm-list-main"><strong>${esc(r.full_name || r.username)}</strong>
          <span class="muted small"><span class="adm-mono">${esc(r.username)}</span> · requested ${esc(timeAgo(r.created_at))}</span>
          ${r.user_id ? '' : '<span class="badge badge-warn">Account not found</span>'}</div>
        <div class="adm-list-actions">
          ${r.user_id ? `<button class="btn btn-primary btn-sm" data-reset="${r.id}">${icon('key')} Reset password</button>` : ''}
          <button class="btn btn-ghost btn-sm" data-dismiss="${r.id}">Dismiss</button></div>
      </li>`).join('')}</ul>` : `<div class="adm-mini-empty">${icon('check')} No open requests</div>`;
  };
  let resets = ov.resets.slice();
  drawResets(resets);
  resetsHost.addEventListener('click', async (e) => {
    const rb = e.target.closest('[data-reset]'); const db = e.target.closest('[data-dismiss]');
    if (rb) {
      const r = resets.find((x) => String(x.id) === rb.dataset.reset);
      await busy(rb, () => resetPasswordFlow({ id: r.user_id, username: r.username, full_name: r.full_name }));
      resets = resets.filter((x) => x !== r); drawResets(resets);
    } else if (db) {
      const r = resets.find((x) => String(x.id) === db.dataset.dismiss);
      if (!(await confirmDialog(`Dismiss the reset request from ${r.username}? Their password stays the same.`, { title: 'Dismiss request', ok: 'Dismiss' }))) return;
      await busy(db, () => api.rpc('admin_resolve_reset', { id: r.id, status: 'dismissed' }));
      toast('Request dismissed', 'success');
      resets = resets.filter((x) => x !== r); drawResets(resets);
    }
  });

  const alertsHost = main.querySelector('[data-alerts]');
  alertsHost.innerHTML = ov.alerts.length ? `<ul class="adm-list">${ov.alerts.slice(0, 5).map((a) => `
    <li class="adm-alert-row"><div class="adm-list-main"><strong>${esc(a.student_name || 'Unknown student')}</strong>
      <span class="adm-excerpt">"${esc(a.excerpt.slice(0, 140))}${a.excerpt.length > 140 ? '...' : ''}"</span>
      <span class="muted small">${esc(timeAgo(a.created_at))}</span></div>
      <div class="adm-list-actions"><a class="btn btn-danger btn-sm" href="#/admin/safeguarding">Respond</a></div></li>`).join('')}</ul>
      ${ov.alerts.length > 5 ? `<div class="adm-more"><a href="#/admin/safeguarding">${ov.alerts.length - 5} more</a></div>` : ''}`
    : `<div class="adm-mini-empty">${icon('check')} No open alerts</div>`;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}
