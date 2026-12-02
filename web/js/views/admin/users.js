// #/admin/users : People. Create accounts, edit, assign reviewers, reset passwords, deactivate.
import { api } from '../../api.js';
import { esc, icon, timeAgo, fmtDateTime, emptyState, busy, toast, confirmDialog, modal, initials, statusBadge, loading, debounce } from '../../ui.js';
import {
  pageHead, roleBadge, ROLE_LABEL, credentialsModal, resetPasswordFlow, actionMenu, suggestUsername, USERNAME_RE,
  parseCsvLine, csvEscape, downloadFile, segmented, wireSegmented, loginUrl, copyText, credentialsMessage,
} from './common.js';

const MORE = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';

export async function renderUsers(main, ctx) {
  const me = ctx.session.profile;
  const st = {
    users: [], tiers: [],
    q: ctx.query.q || '', role: ctx.query.role || '', tier: ctx.query.tier || '', status: ctx.query.status || '',
  };
  const load = async () => {
    const [users, cur] = await Promise.all([api.rpc('admin_list_users'), api.rpc('list_curriculum')]);
    st.users = users; st.tiers = cur.tiers;
  };
  await load();
  if (ctx.isStale()) return;
  const tierName = (id) => (st.tiers.find((t) => t.id === id) || {}).name || id || '';

  main.innerHTML = `
    ${pageHead({ title: 'People', sub: 'Create logins for students, reviewers and admins. Share the temporary password privately; everyone picks their own password on first sign in.',
      actions: `<button class="btn btn-ghost" data-bulk>${icon('upload')} Bulk add</button><button class="btn btn-primary" data-add>${icon('plus')} Add person</button>` })}
    <div class="card adm-table-card">
      <div class="adm-filters">
        <label class="adm-search">${icon('search')}<input type="search" placeholder="Search name or username" aria-label="Search people" value="${esc(st.q)}" data-q></label>
        <div class="adm-chips" role="tablist" data-roles></div>
        <select data-tier aria-label="Filter by tier"><option value="">All tiers</option>${st.tiers.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select>
        <select data-status aria-label="Filter by status">
          <option value="">Any status</option><option value="active">Active</option><option value="disabled">Disabled</option>
          <option value="must_change">Must change password</option><option value="unassigned">Students without reviewer</option></select>
      </div>
      <div data-table></div>
    </div>`;
  const $q = main.querySelector('[data-q]'); const $tier = main.querySelector('[data-tier]'); const $status = main.querySelector('[data-status]');
  $tier.value = st.tier; $status.value = st.status;

  const syncUrl = () => {
    const qs = new URLSearchParams();
    for (const k of ['q', 'role', 'tier', 'status']) if (st[k]) qs.set(k, st[k]);
    const h = '#/admin/users' + (qs.toString() ? '?' + qs : '');
    if (location.hash !== h) history.replaceState(null, '', h);
  };

  const filtered = () => {
    const q = st.q.trim().toLowerCase();
    return st.users.filter((u) => (!st.role || u.role === st.role) && (!st.tier || u.tier_id === st.tier)
      && (!q || u.full_name.toLowerCase().includes(q) || u.username.includes(q))
      && (!st.status || (st.status === 'active' && u.is_active) || (st.status === 'disabled' && !u.is_active)
        || (st.status === 'must_change' && u.must_change_password && u.is_active)
        || (st.status === 'unassigned' && u.role === 'student' && u.is_active && !u.reviewers.length)));
  };

  const drawChips = () => {
    const count = (r) => st.users.filter((u) => !r || u.role === r).length;
    main.querySelector('[data-roles]').innerHTML = [['', 'All'], ['student', 'Students'], ['reviewer', 'Reviewers'], ['admin', 'Admins']]
      .map(([r, l]) => `<button role="tab" aria-selected="${st.role === r}" class="adm-chip ${st.role === r ? 'on' : ''}" data-role="${r}">${l}<span>${count(r)}</span></button>`).join('');
  };

  const statusCell = (u) => {
    if (!u.is_active) return '<span class="badge badge-danger">Disabled</span>';
    if (u.must_change_password) return '<span class="badge badge-warn" title="Has not chosen a password yet">Must change password</span>';
    return '<span class="badge badge-success">Active</span>';
  };
  const assignCell = (u) => {
    if (u.role === 'student') {
      return u.reviewers.length ? `<span class="adm-people">${u.reviewers.map((r) => `<span class="adm-person" title="${esc(r.full_name)}">${esc(r.full_name)}</span>`).join('')}</span>`
        : '<span class="adm-none">No reviewer</span>';
    }
    const n = Number(u.students_assigned || 0);
    return n ? `${n} student${n === 1 ? '' : 's'}` : '<span class="muted">None</span>';
  };

  const drawTable = () => {
    const rows = filtered();
    const host = main.querySelector('[data-table]');
    if (!st.users.length) { host.innerHTML = emptyState('No people yet', 'Add the first student or reviewer.', 'users'); return; }
    if (!rows.length) { host.innerHTML = emptyState('No matches', 'Try a different search or clear the filters.', 'search'); return; }
    host.innerHTML = `<div class="adm-table-scroll"><table class="data-table adm-table adm-people-table">
      <thead><tr><th>Name</th><th>Username</th><th>Email</th><th>Role</th><th>Tier</th><th>Reviewers / students</th><th>Status</th><th>Last seen</th><th class="actions"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${rows.map((u) => `<tr data-id="${u.id}" class="${u.is_active ? '' : 'is-disabled'}">
        <td data-label="Name"><div class="adm-namecell"><span class="avatar sm">${initials(u.full_name || u.username)}</span><span><strong>${esc(u.full_name || u.username)}</strong>${u.id === me.id ? ' <span class="muted small">(you)</span>' : ''}</span></div></td>
        <td data-label="Username"><span class="adm-mono">${esc(u.username)}</span></td>
        <td data-label="Email" class="adm-email ${u.email ? "" : "is-empty"}">${u.email ? `<a href="mailto:${esc(u.email)}">${esc(u.email)}</a>` : '<span class="muted">-</span>'}</td>
        <td data-label="Role">${roleBadge(u.role)}</td>
        <td data-label="Tier">${u.tier_id ? esc(tierName(u.tier_id)) : '<span class="muted">-</span>'}</td>
        <td data-label="${u.role === 'student' ? 'Reviewers' : 'Students'}">${assignCell(u)}</td>
        <td data-label="Status">${statusCell(u)}</td>
        <td data-label="Last seen"><span title="${esc(fmtDateTime(u.last_seen_at))}">${esc(u.last_seen_at ? timeAgo(u.last_seen_at) : 'Never')}</span></td>
        <td class="actions"><button class="icon-btn adm-more-btn" data-menu-open="${u.id}" aria-label="Actions for ${esc(u.full_name || u.username)}">${MORE}</button></td>
      </tr>`).join('')}</tbody></table></div>
      <div class="adm-table-foot muted small">${rows.length} of ${st.users.length} people</div>`;
  };
  const redraw = () => { drawChips(); drawTable(); syncUrl(); };
  const refresh = async () => { await load(); redraw(); };
  redraw();

  $q.addEventListener('input', debounce(() => { st.q = $q.value; drawTable(); syncUrl(); }, 120));
  $tier.onchange = () => { st.tier = $tier.value; redraw(); };
  $status.onchange = () => { st.status = $status.value; redraw(); };
  main.querySelector('[data-roles]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-role]'); if (!b) return; st.role = b.dataset.role; redraw();
  });
  main.querySelector('[data-add]').onclick = () => addPersonModal(st, refresh);
  main.querySelector('[data-bulk]').onclick = () => bulkAddModal(st, refresh);

  main.querySelector('[data-table]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu-open]'); if (!b) return;
    const u = st.users.find((x) => x.id === b.dataset.menuOpen);
    const self = u.id === me.id;
    const items = [
      { label: 'Edit details', icon: 'edit', onClick: () => editModal(u, st, refresh, me) },
    ];
    if (u.role === 'student') {
      items.push({ label: 'Manage reviewers', icon: 'users', onClick: () => reviewersModal(u, st, refresh) });
      items.push({ label: 'View progress', icon: 'eye', href: `#/review/student/${u.id}` });
      items.push({ label: 'Reset attempts', icon: 'clock', onClick: () => resetAttemptsModal(u) });
    }
    items.push({ label: 'Reset password', icon: 'key', onClick: async () => {
      if (!(await confirmDialog(`Create a new temporary password for ${u.full_name || u.username}? Their current password will stop working.`, { title: 'Reset password', ok: 'Reset password' }))) return;
      try { await resetPasswordFlow(u); await refresh(); } catch (err) { toast(err.message, 'error'); }
    } });
    items.push('-');
    if (u.is_active) {
      items.push({ label: self ? 'Deactivate (not yourself)' : 'Deactivate', icon: 'lock', danger: true, disabled: self,
        hint: self ? 'You cannot deactivate your own account' : '', onClick: () => setActive(u, false, refresh) });
    } else {
      items.push({ label: 'Reactivate', icon: 'check', onClick: () => setActive(u, true, refresh) });
    }
    actionMenu(b, items);
  });

  if (ctx.query.add) addPersonModal(st, refresh);
  else if (ctx.query.bulk) bulkAddModal(st, refresh);
}

async function setActive(u, active, refresh) {
  const name = u.full_name || u.username;
  const ok = await confirmDialog(active
    ? `${name} will be able to sign in again with their existing password.`
    : `${name} will be signed out and will not be able to sign in. Their work and progress are kept, and you can reactivate them at any time.`,
  { title: active ? `Reactivate ${name}?` : `Deactivate ${name}?`, ok: active ? 'Reactivate' : 'Deactivate', danger: !active });
  if (!ok) return;
  try {
    await api.rpc('admin_update_user', { id: u.id, is_active: active });
    toast(active ? `${name} can sign in again` : `${name} has been deactivated`, 'success');
    await refresh();
  } catch (e) { toast(e.message, 'error'); }
}

const tierOptions = (tiers, value, placeholder = 'Choose a tier') =>
  `<option value="">${esc(placeholder)}</option>${tiers.map((t) => `<option value="${esc(t.id)}" ${t.id === value ? 'selected' : ''}>${esc(t.name)}${t.is_active ? '' : ' (inactive)'}</option>`).join('')}`;
const staffList = (st) => st.users.filter((u) => (u.role === 'reviewer' || u.role === 'admin') && u.is_active);

// ---------- Add person ----------
function addPersonModal(st, refresh) {
  const taken = new Set(st.users.map((u) => u.username));
  const staff = staffList(st);
  let userEdited = false;
  const m = modal({
    title: 'Add person',
    body: `<form class="adm-form" data-form novalidate>
      <div class="field"><span>Role</span>${segmented('role', [['student', 'Student'], ['reviewer', 'Reviewer'], ['admin', 'Admin']], 'student')}</div>
      <label class="field"><span>Full name</span><input name="full_name" autocomplete="off" placeholder="e.g. Aanya Sharma" required></label>
      <label class="field"><span>Username</span><input name="username" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="aanya.sharma">
        <small data-uhint>Suggested from the name. Lowercase letters, numbers and dots.</small></label>
      <label class="field"><span>Email <em class="muted">(optional)</em></span><input name="email" type="email" autocomplete="off" placeholder="student or parent email"></label>
      <label class="field"><span>Password <em class="muted">(optional)</em></span><input name="password" autocomplete="off" placeholder="Leave empty to generate a temporary one">
        <small>At least 6 characters. They will still be asked to choose their own at first sign-in.</small></label>
      <div data-student>
        <label class="field"><span>Tier</span><select name="tier_id">${tierOptions(st.tiers.filter((t) => t.is_active), st.tiers.length === 1 ? st.tiers[0].id : '')}</select></label>
        <label class="field"><span>Assign reviewer <em class="muted">(optional)</em></span><select name="reviewer_id"><option value="">No reviewer yet</option>
          ${staff.map((r) => `<option value="${r.id}">${esc(r.full_name || r.username)} · ${esc(ROLE_LABEL[r.role])}${r.students_assigned ? ` · ${r.students_assigned} students` : ''}</option>`).join('')}</select></label>
      </div>
      <div class="form-error" role="alert" hidden></div>
    </form>`,
    actions: [
      { label: 'Cancel' },
      { label: 'Create login', kind: 'primary', onClick: async (el, close) => {
        const f = el.querySelector('[data-form]'); const err = el.querySelector('.form-error');
        const data = Object.fromEntries(new FormData(f));
        const fail = (msg) => { err.textContent = msg; err.hidden = false; return true; };
        err.hidden = true;
        data.full_name = data.full_name.trim(); data.username = data.username.trim().toLowerCase();
        if (!data.full_name) return fail('Enter the full name.');
        if (!USERNAME_RE.test(data.username)) return fail('Username must be 3 to 32 characters: lowercase letters, numbers, dot, dash or underscore, starting with a letter or number.');
        if (taken.has(data.username)) return fail('That username is already taken. Try adding a number.');
        if (data.role === 'student' && !data.tier_id) return fail('Choose a tier for the student.');
        if (data.password && data.password.length < 6) return fail('Password must be at least 6 characters.');
        if (data.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email.trim())) return fail('That email address does not look right.');
        const btn = el.querySelector('.modal-foot .btn-primary');
        try {
          const r = await busy(btn, () => api.rpc('admin_create_user', { username: data.username, full_name: data.full_name, role: data.role,
            tier_id: data.role === 'student' ? data.tier_id : null, email: (data.email || '').trim(), password: data.password || '' }));
          if (data.role === 'student' && data.reviewer_id) {
            try { await api.rpc('admin_assign_reviewer', { reviewer_id: data.reviewer_id, student_id: r.id, assign: true }); }
            catch (e) { toast(`Account created, but the reviewer could not be assigned: ${e.message}`, 'error', 7000); }
          }
          close();
          credentialsModal({ full_name: data.full_name, username: r.username, temp_password: r.temp_password, title: `${ROLE_LABEL[data.role]} account created` });
          refresh().catch(() => {});
        } catch (e) { return fail(e.message); }
        return true;
      } },
    ],
  });
  const el = m.el;
  wireSegmented(el);
  const name = el.querySelector('[name=full_name]'); const user = el.querySelector('[name=username]');
  const showStudent = () => { el.querySelector('[data-student]').hidden = el.querySelector('[name=role]:checked').value !== 'student'; };
  el.querySelector('.adm-seg').addEventListener('change', showStudent);
  name.addEventListener('input', () => { if (!userEdited) user.value = suggestUsername(name.value, taken); });
  user.addEventListener('input', () => {
    userEdited = user.value.trim() !== '';
    const v = user.value.trim().toLowerCase(); const hint = el.querySelector('[data-uhint]');
    hint.classList.toggle('adm-bad', !!v && (!USERNAME_RE.test(v) || taken.has(v)));
    hint.textContent = !v ? 'Suggested from the name. Lowercase letters, numbers and dots.' : taken.has(v) ? 'Already taken.' : USERNAME_RE.test(v) ? 'Available.' : '3 to 32 characters: a-z, 0-9, dot, dash, underscore.';
  });
  el.querySelector('[data-form]').addEventListener('submit', (e) => { e.preventDefault(); el.querySelector('.modal-foot .btn-primary').click(); });
  name.focus();
}

// ---------- Bulk add ----------
function bulkAddModal(st, refresh) {
  const taken = new Set(st.users.map((u) => u.username));
  const tierLookup = new Map();
  st.tiers.forEach((t) => { tierLookup.set(t.id.toLowerCase(), t.id); tierLookup.set(t.name.toLowerCase(), t.id); tierLookup.set(t.name.toLowerCase().replace(/\s+/g, ''), t.id); });
  let rows = []; let results = [];
  const m = modal({ title: 'Bulk add people', wide: true, body: '<div data-step></div>', actions: [] });
  const el = m.el; const body = el.querySelector('[data-step]'); const foot = el.querySelector('.modal-foot');
  el.classList.add('adm-bulk');
  let text = '';

  const stepInput = () => {
    body.innerHTML = `
      <p class="muted">Paste one person per line as <code>full_name,username,role,tier,email</code>. Leave the username empty to generate one from the name. Students need a tier.</p>
      <div class="adm-bulk-help small"><span>Roles: <code>student</code> <code>reviewer</code> <code>admin</code></span>
        <span>Tiers: ${st.tiers.map((t) => `<code>${esc(t.id)}</code>`).join(' ') || '<em>none yet</em>'}</span></div>
      <textarea class="adm-mono adm-bulk-input" rows="10" spellcheck="false" placeholder="Aanya Sharma,aanya.sharma,student,constellation&#10;Rohan Mehta,,student,northstar&#10;Dr Priya Nair,priya.nair,reviewer,">${esc(text)}</textarea>
      <div class="form-error" role="alert" hidden></div>`;
    foot.innerHTML = `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" data-check>Check ${icon('chevron-right')}</button>`;
    const ta = body.querySelector('textarea'); ta.focus();
    foot.querySelector('[data-check]').onclick = () => {
      text = ta.value;
      rows = parseBulk(text);
      if (!rows.length) { const e = body.querySelector('.form-error'); e.textContent = 'Paste at least one line.'; e.hidden = false; return; }
      stepPreview();
    };
  };

  const parseBulk = (src) => {
    const seen = new Set();
    const lines = src.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length && /^full_?name\s*,/i.test(lines[0])) lines.shift();
    return lines.map((line, i) => {
      const [full_name = '', username0 = '', role0 = '', tier0 = '', email = ''] = parseCsvLine(line);
      const errors = [];
      const role = role0.toLowerCase();
      let username = username0.toLowerCase();
      if (!full_name) errors.push('Name is missing');
      if (!['student', 'reviewer', 'admin'].includes(role)) errors.push(role ? `Unknown role "${role0}"` : 'Role is missing');
      if (!username && full_name) username = suggestUsername(full_name, new Set([...taken, ...seen]));
      if (username && !USERNAME_RE.test(username)) errors.push('Username has invalid characters');
      else if (taken.has(username)) errors.push('Username already exists');
      else if (seen.has(username)) errors.push('Username repeated in this list');
      const tier_id = tier0 ? tierLookup.get(tier0.toLowerCase()) || null : null;
      if (tier0 && !tier_id) errors.push(`Unknown tier "${tier0}"`);
      if (role === 'student' && !tier0) errors.push('Students need a tier');
      if (username) seen.add(username);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.push('Email looks wrong');
      return { line: i + 1, full_name, username, role, tier_id, email, errors, generated: !username0 };
    });
  };

  const tierName = (id) => (st.tiers.find((t) => t.id === id) || {}).name || '';
  const stepPreview = () => {
    const ok = rows.filter((r) => !r.errors.length);
    const bad = rows.length - ok.length;
    body.innerHTML = `
      <div class="row between adm-bulk-sum"><div><strong>${ok.length}</strong> ready${bad ? ` · <span class="adm-bad"><strong>${bad}</strong> with problems (will be skipped)</span>` : ''}</div></div>
      <div class="adm-table-scroll"><table class="data-table adm-table">
        <thead><tr><th>#</th><th>Name</th><th>Username</th><th>Role</th><th>Tier</th><th>Check</th></tr></thead>
        <tbody>${rows.map((r) => `<tr class="${r.errors.length ? 'adm-row-bad' : ''}"><td class="muted">${r.line}</td><td>${esc(r.full_name)}</td>
          <td><span class="adm-mono">${esc(r.username)}</span>${r.generated && r.username ? ' <span class="badge badge-neutral">suggested</span>' : ''}</td>
          <td>${r.role ? roleBadge(r.role) : ''}</td><td>${esc(tierName(r.tier_id))}</td>
          <td>${r.errors.length ? `<span class="adm-bad small">${esc(r.errors.join('; '))}</span>` : `<span class="badge badge-success">${icon('check')} OK</span>`}</td></tr>`).join('')}</tbody></table></div>`;
    foot.innerHTML = `<button class="btn btn-ghost" data-back>${icon('chevron-left')} Edit lines</button>
      <button class="btn btn-primary" data-go ${ok.length ? '' : 'disabled'}>Create ${ok.length} ${ok.length === 1 ? 'login' : 'logins'}</button>`;
    foot.querySelector('[data-back]').onclick = stepInput;
    foot.querySelector('[data-go]').onclick = () => stepRun(ok);
  };

  const stepRun = async (todo) => {
    results = todo.map((r) => ({ ...r, status: 'pending' }));
    const draw = () => {
      const done = results.filter((r) => r.status !== 'pending').length;
      body.innerHTML = `
        <div class="adm-progress-head"><strong>${done < results.length ? `Creating ${Math.min(done + 1, results.length)} of ${results.length}` : 'Finished'}</strong>
          <span class="muted small">${results.filter((r) => r.status === 'ok').length} created · ${results.filter((r) => r.status === 'error').length} failed</span></div>
        <div class="progress"><span style="width:${Math.round((done / results.length) * 100)}%"></span></div>
        ${done === results.length ? '<p class="small muted adm-mt">Temporary passwords are shown only now. Download the CSV or copy the messages before closing.</p>' : ''}
        <div class="adm-table-scroll"><table class="data-table adm-table">
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Temporary password</th><th>Result</th></tr></thead>
          <tbody>${results.map((r) => `<tr><td>${esc(r.full_name)}</td><td><span class="adm-mono">${esc(r.username)}</span></td><td>${roleBadge(r.role)}</td>
            <td>${r.temp_password ? `<code class="adm-mono adm-pw">${esc(r.temp_password)}</code>` : ''}</td>
            <td>${r.status === 'pending' ? '<span class="spinner sm"></span>' : r.status === 'ok' ? `<span class="badge badge-success">${icon('check')} Created</span>` : `<span class="adm-bad small">${esc(r.error)}</span>`}</td></tr>`).join('')}</tbody>
        </table></div>`;
    };
    foot.innerHTML = '<button class="btn btn-ghost" disabled>Working...</button>';
    draw();
    for (const r of results) {
      try {
        const res = await api.rpc('admin_create_user', { username: r.username, full_name: r.full_name, role: r.role, tier_id: r.tier_id, email: r.email || '' });
        r.status = 'ok'; r.temp_password = res.temp_password; r.id = res.id;
      } catch (e) { r.status = 'error'; r.error = e.message; }
      draw();
    }
    refresh().catch(() => {});
    const created = results.filter((r) => r.status === 'ok');
    foot.innerHTML = `${created.length ? `<button class="btn btn-ghost" data-copyall>${icon('send')} Copy all messages</button>
      <button class="btn btn-ghost" data-csv>${icon('download')} Download CSV</button>` : ''}<button class="btn btn-primary" data-close>Done</button>`;
    if (created.length) {
      foot.querySelector('[data-csv]').onclick = () => {
        const head = ['full_name', 'username', 'role', 'tier', 'temp_password', 'login_url', 'result'];
        const lines = [head.join(',')].concat(results.map((r) => [r.full_name, r.username, r.role, r.tier_id || '', r.temp_password || '', loginUrl(), r.status === 'ok' ? 'created' : r.error].map(csvEscape).join(',')));
        downloadFile(`primora-logins-${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\r\n') + '\r\n');
      };
      foot.querySelector('[data-copyall]').onclick = async () => {
        const ok = await copyText(created.map((r) => credentialsMessage(r)).join('\n\n----------\n\n'));
        toast(ok ? `${created.length} messages copied` : 'Could not copy', ok ? 'success' : 'error');
      };
    }
  };

  stepInput();
}

// ---------- Edit ----------
function editModal(u, st, refresh, me) {
  const self = u.id === me.id;
  const m = modal({
    title: `Edit ${u.full_name || u.username}`,
    body: `<form class="adm-form" data-form novalidate>
      <label class="field"><span>Full name</span><input name="full_name" value="${esc(u.full_name)}"></label>
      <label class="field"><span>Username</span><input value="${esc(u.username)}" disabled><small>Usernames cannot be changed. Create a new login if needed.</small></label>
      <label class="field"><span>Email <em class="muted">(optional)</em></span><input name="email" type="email" value="${esc(u.email || '')}"></label>
      <div class="field"><span>Role</span>${segmented('role', [['student', 'Student'], ['reviewer', 'Reviewer'], ['admin', 'Admin']], u.role)}
        ${self ? '<small>You cannot remove your own admin role.</small>' : ''}</div>
      <div data-student><label class="field"><span>Tier</span><select name="tier_id">${tierOptions(st.tiers, u.tier_id)}</select>
        <small>Moving a student to another tier is a promotion. Their progress in the old tier is kept.</small></label></div>
      <div class="form-error" role="alert" hidden></div></form>`,
    actions: [
      { label: 'Cancel' },
      { label: 'Save changes', kind: 'primary', onClick: async (el, close) => {
        const data = Object.fromEntries(new FormData(el.querySelector('[data-form]')));
        const err = el.querySelector('.form-error'); err.hidden = true;
        const fail = (msg) => { err.textContent = msg; err.hidden = false; return true; };
        if (!data.full_name.trim()) return fail('Enter the full name.');
        if (data.role === 'student' && !data.tier_id) return fail('Students need a tier.');
        const p = { id: u.id };
        if (data.full_name.trim() !== u.full_name) p.full_name = data.full_name.trim();
        if (data.role !== u.role) p.role = data.role;
        if (data.role === 'student' && data.tier_id !== (u.tier_id || '')) p.tier_id = data.tier_id;
        const newEmail = (data.email || '').trim().toLowerCase();
        if (newEmail !== (u.email || '')) {
          try { await api.rpc('admin_set_email', { id: u.id, email: newEmail }); } catch (e) { return fail(e.message); }
          if (Object.keys(p).length === 1) { toast('Saved', 'success'); close(); await refresh(); return true; }
        }
        if (Object.keys(p).length === 1) { close(); return true; }
        const name = u.full_name || u.username;
        if (p.tier_id && u.role === 'student' && u.tier_id) {
          const from = st.tiers.find((t) => t.id === u.tier_id); const to = st.tiers.find((t) => t.id === p.tier_id);
          const promote = (to ? to.position : 0) > (from ? from.position : 0);
          const ok = await confirmDialog(`${name} will move from ${from ? from.name : u.tier_id} to ${to ? to.name : p.tier_id} and start seeing its modules. Their progress, stars and submissions in ${from ? from.name : 'the old tier'} are kept and reappear if they move back.`,
            { title: promote ? `Promote to ${to ? to.name : p.tier_id}?` : `Move to ${to ? to.name : p.tier_id}?`, ok: promote ? 'Promote' : 'Move' });
          if (!ok) return true;
        }
        if (p.role) {
          const ok = await confirmDialog(`Change ${name}'s role from ${ROLE_LABEL[u.role]} to ${ROLE_LABEL[p.role]}? This changes what they can see the next time they load the portal.`, { title: 'Change role', ok: 'Change role' });
          if (!ok) return true;
        }
        try {
          await busy(el.querySelector('.modal-foot .btn-primary'), () => api.rpc('admin_update_user', p));
          toast('Saved', 'success'); close(); await refresh();
        } catch (e) { return fail(e.message); }
        return true;
      } },
    ],
  });
  wireSegmented(m.el);
  const showStudent = () => { m.el.querySelector('[data-student]').hidden = m.el.querySelector('[name=role]:checked').value !== 'student'; };
  m.el.querySelector('.adm-seg').addEventListener('change', showStudent);
  if (self) m.el.querySelectorAll('[name=role]').forEach((i) => { if (i.value !== 'admin') i.disabled = true; });
  showStudent();
}

// ---------- Reviewer assignments ----------
function reviewersModal(u, st, refresh) {
  const staff = staffList(st).sort((a, b) => (a.role === b.role ? a.full_name.localeCompare(b.full_name) : a.role === 'reviewer' ? -1 : 1));
  const current = new Set(u.reviewers.map((r) => r.id));
  const m = modal({
    title: `Reviewers for ${u.full_name || u.username}`,
    body: staff.length ? `<p class="muted small">Assigned reviewers can see this student's work, review submissions and read their Compass log.</p>
      <label class="adm-search adm-search-block">${icon('search')}<input type="search" placeholder="Filter reviewers" data-f></label>
      <div class="adm-checklist">${staff.map((r) => `<label class="adm-check-row" data-name="${esc((r.full_name + ' ' + r.username).toLowerCase())}">
        <input type="checkbox" value="${r.id}" ${current.has(r.id) ? 'checked' : ''}>
        <span class="avatar sm">${initials(r.full_name || r.username)}</span>
        <span class="adm-check-main"><strong>${esc(r.full_name || r.username)}</strong><span class="muted small">${esc(r.username)} · ${esc(ROLE_LABEL[r.role])}</span></span>
        <span class="muted small">${r.students_assigned || 0} students</span></label>`).join('')}</div>`
      : emptyState('No reviewers yet', 'Add a reviewer in People first.', 'users'),
    actions: [
      { label: 'Cancel' },
      ...(staff.length ? [{ label: 'Save assignments', kind: 'primary', onClick: async (el, close) => {
        const want = new Set(Array.from(el.querySelectorAll('.adm-checklist input:checked')).map((i) => i.value));
        const changes = [...[...want].filter((id) => !current.has(id)).map((id) => [id, true]), ...[...current].filter((id) => !want.has(id)).map((id) => [id, false])];
        if (!changes.length) { close(); return true; }
        try {
          await busy(el.querySelector('.modal-foot .btn-primary'), async () => {
            for (const [id, assign] of changes) await api.rpc('admin_assign_reviewer', { reviewer_id: id, student_id: u.id, assign });
          });
          toast('Reviewer assignments saved', 'success'); close(); await refresh();
        } catch { /* toast shown */ }
        return true;
      } }] : []),
    ],
  });
  const f = m.el.querySelector('[data-f]');
  if (f) f.addEventListener('input', () => { const q = f.value.toLowerCase(); m.el.querySelectorAll('.adm-check-row').forEach((r) => { r.hidden = q && !r.dataset.name.includes(q); }); });
}

// ---------- Reset attempts ----------
async function resetAttemptsModal(u) {
  const m = modal({ title: `Reset attempts for ${u.full_name || u.username}`, body: loading('Loading modules'), actions: [{ label: 'Cancel' }] });
  let data;
  try { data = await api.rpc('reviewer_student', { student_id: u.id }); }
  catch (e) { m.el.querySelector('.modal-body').innerHTML = `<div class="notice danger">${esc(e.message)}</div>`; return; }
  const mods = data.modules.filter((x) => x.kind !== 'info');
  const body = m.el.querySelector('.modal-body'); const foot = m.el.querySelector('.modal-foot');
  if (!mods.length) { body.innerHTML = emptyState('No modules', 'This student has no modules in their tier yet.', 'book'); return; }
  const sorted = mods.slice().sort((a, b) => (b.status === 'locked_out') - (a.status === 'locked_out') || b.attempts - a.attempts);
  body.innerHTML = `<p class="muted small">Sets the attempt count back to zero. A student who was locked out ("Talk to your reviewer") can submit again. Stars and feedback are not changed.</p>
    <div class="adm-radio-list">${sorted.map((x, i) => `<label class="adm-check-row ${x.attempts ? '' : 'muted-row'}"><input type="radio" name="mod" value="${esc(x.id)}" ${i === 0 && x.attempts ? 'checked' : ''}>
      <span class="adm-code">${esc(x.code)}</span><span class="adm-check-main"><strong>${esc(x.title)}</strong><span class="small muted">${x.attempts} attempt${x.attempts === 1 ? '' : 's'} used</span></span>
      ${statusBadge(x.status)}</label>`).join('')}</div>`;
  foot.innerHTML = '<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" data-go>Reset attempts</button>';
  foot.querySelector('[data-go]').onclick = async (e) => {
    const sel = body.querySelector('input[name=mod]:checked');
    if (!sel) return toast('Choose a module first', 'error');
    const mod = mods.find((x) => x.id === sel.value);
    try {
      await busy(e.currentTarget, () => api.rpc('admin_reset_progress', { student_id: u.id, module_id: mod.id }));
      toast(`Attempts reset for ${mod.code}`, 'success'); m.close();
    } catch { /* toast shown */ }
  };
}
