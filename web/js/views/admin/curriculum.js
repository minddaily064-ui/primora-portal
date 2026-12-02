// #/admin/curriculum : tiers and their modules.
import { api } from '../../api.js';
import { esc, icon, emptyState, busy, toast, confirmDialog, modal } from '../../ui.js';
import { pageHead, kindBadge, actionMenu } from './common.js';

const MORE = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
const UP = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>';
const DOWN = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
export { UP, DOWN };

export async function renderCurriculum(main, ctx, { go }) {
  const st = { tiers: [], modules: [], counts: {}, sel: ctx.query.tier || '' };
  const load = async () => {
    const [cur, ov] = await Promise.all([api.rpc('list_curriculum'), api.rpc('admin_overview')]);
    st.tiers = cur.tiers; st.modules = cur.modules;
    st.counts = Object.fromEntries(ov.tiers.map((t) => [t.id, t]));
    if (!st.tiers.find((t) => t.id === st.sel)) st.sel = st.tiers.length ? st.tiers[0].id : '';
  };
  await load();
  if (ctx.isStale()) return;

  main.innerHTML = `
    ${pageHead({ title: 'Curriculum', sub: 'Tiers run in order. Select a tier to manage its modules, Star Gates and info pages. Changes are live for students as soon as you save.',
      actions: `<button class="btn btn-primary" data-add-tier>${icon('plus')} Add tier</button>` })}
    <div class="adm-tiers" data-tiers role="list"></div>
    <section class="card adm-table-card" data-mods></section>`;

  const drawTiers = () => {
    const host = main.querySelector('[data-tiers]');
    if (!st.tiers.length) { host.innerHTML = `<div class="card">${emptyState('No tiers yet', 'Add the first tier to start building the curriculum.', 'layers')}</div>`; return; }
    host.innerHTML = st.tiers.map((t) => {
      const c = st.counts[t.id] || {};
      return `<div class="card adm-tier ${t.id === st.sel ? 'selected' : ''} ${t.is_active ? '' : 'inactive'}" role="listitem">
        <button class="adm-tier-select" data-sel="${esc(t.id)}" aria-pressed="${t.id === st.sel}">
          <span class="row between"><span class="adm-tier-pos" title="Position">${esc(t.position)}</span>
            ${t.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-neutral">Inactive</span>'}</span>
          <span class="adm-tier-name">${esc(t.name)}</span>
          <span class="adm-tier-tag">${esc(t.tagline || 'No tagline yet')}</span>
          <span class="adm-tier-nums"><span><strong>${c.students || 0}</strong> ${c.students === 1 ? 'student' : 'students'}</span><span><strong>${c.modules ?? 0}</strong> ${c.modules === 1 ? 'module' : 'modules'}</span><span><strong>${t.pass_stars}</strong> stars to pass</span></span>
        </button>
        <button class="icon-btn adm-tier-more" data-tier-menu="${esc(t.id)}" aria-label="Actions for ${esc(t.name)}">${MORE}</button>
      </div>`;
    }).join('');
  };

  const drawModules = () => {
    const host = main.querySelector('[data-mods]');
    const t = st.tiers.find((x) => x.id === st.sel);
    if (!t) { host.innerHTML = ''; host.hidden = true; return; }
    host.hidden = false;
    const mods = st.modules.filter((m) => m.tier_id === t.id).sort((a, b) => a.position - b.position);
    host.innerHTML = `
      <div class="card-head"><div><h2>${esc(t.name)} modules</h2><p class="muted small adm-m0">${mods.length} item${mods.length === 1 ? '' : 's'} · id <span class="adm-mono">${esc(t.id)}</span></p></div>
        <a class="btn btn-primary btn-sm" href="#/admin/curriculum/new/${encodeURIComponent(t.id)}">${icon('plus')} Add module</a></div>
      ${mods.length ? `<div class="adm-table-scroll"><table class="data-table adm-table adm-mod-table">
        <thead><tr><th class="adm-w-order">Order</th><th>Code</th><th>Kind</th><th>Title</th><th>Stars</th><th>Sections</th><th>Criteria</th><th>Status</th><th class="actions"></th></tr></thead>
        <tbody>${mods.map((m, i) => `<tr data-id="${esc(m.id)}" class="${m.is_active ? '' : 'is-disabled'}">
          <td data-label="Order"><div class="adm-order"><span class="adm-pos">${esc(m.position)}</span>
            <button class="icon-btn sm" data-up="${esc(m.id)}" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(m.code)} up">${UP}</button>
            <button class="icon-btn sm" data-down="${esc(m.id)}" ${i === mods.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(m.code)} down">${DOWN}</button></div></td>
          <td data-label="Code"><span class="adm-code">${esc(m.code)}</span></td>
          <td data-label="Kind">${kindBadge(m.kind)}</td>
          <td data-label="Title"><a href="#/admin/curriculum/module/${encodeURIComponent(m.id)}" class="adm-strong-link">${esc(m.title)}</a>${m.arc ? `<div class="muted small">${esc(m.arc)}</div>` : ''}</td>
          <td data-label="Stars">${m.kind === 'module' ? `${m.stars_available} ${icon('star-fill', 'adm-star')}` : '<span class="muted">-</span>'}</td>
          <td data-label="Sections">${m.n_sections}</td>
          <td data-label="Criteria">${m.kind === 'info' ? '<span class="muted">-</span>' : m.n_criteria}</td>
          <td data-label="Status">${m.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-neutral">Hidden</span>'}</td>
          <td class="actions"><div class="adm-actions"><a class="btn btn-ghost btn-sm" href="#/admin/curriculum/module/${encodeURIComponent(m.id)}">${icon('edit')} Edit</a>
            <button class="icon-btn" data-mod-menu="${esc(m.id)}" aria-label="More actions for ${esc(m.code)}">${MORE}</button></div></td>
        </tr>`).join('')}</tbody></table></div>`
        : emptyState('No modules in this tier', 'Add a welcome info page, then the first module.', 'book')}`;
  };
  const draw = () => {
    drawTiers(); drawModules();
    const h = `#/admin/curriculum${st.sel ? `?tier=${encodeURIComponent(st.sel)}` : ''}`;
    if (location.hash !== h) history.replaceState(null, '', h);
  };
  const refresh = async () => { await load(); draw(); };
  draw();

  main.querySelector('[data-add-tier]').onclick = () => tierModal(null, st, async (id) => { st.sel = id; await refresh(); });

  main.querySelector('[data-tiers]').addEventListener('click', (e) => {
    const s = e.target.closest('[data-sel]');
    if (s) { st.sel = s.dataset.sel; draw(); return; }
    const mb = e.target.closest('[data-tier-menu]');
    if (mb) {
      const t = st.tiers.find((x) => x.id === mb.dataset.tierMenu);
      actionMenu(mb, [
        { label: 'Edit tier', icon: 'edit', onClick: () => tierModal(t, st, refresh) },
        { label: 'Add module', icon: 'plus', href: `#/admin/curriculum/new/${encodeURIComponent(t.id)}` },
        { label: 'People in this tier', icon: 'users', href: `#/admin/users?tier=${encodeURIComponent(t.id)}` },
        '-',
        { label: 'Delete tier', icon: 'trash', danger: true, onClick: async () => {
          const n = st.modules.filter((m) => m.tier_id === t.id).length;
          const ok = await confirmDialog(`Delete ${t.name}${n ? ` and its ${n} module${n === 1 ? '' : 's'}` : ''}? This cannot be undone. Tiers with students or submissions cannot be deleted; deactivate them instead.`,
            { title: `Delete ${t.name}?`, ok: 'Delete tier', danger: true });
          if (!ok) return;
          try {
            await api.rpc('admin_delete_tier', { id: t.id });
            toast(`${t.name} deleted`, 'success'); st.sel = ''; await refresh();
          } catch (err) {
            modal({ title: 'Could not delete tier', body: `<div class="notice danger">${icon('alert')}<div>${esc(err.message)}</div></div>`, actions: [{ label: 'OK', kind: 'primary' }] });
          }
        } },
      ]);
    }
  });

  main.querySelector('[data-mods]').addEventListener('click', async (e) => {
    const up = e.target.closest('[data-up]'); const down = e.target.closest('[data-down]');
    if (up || down) {
      const id = (up || down).dataset[up ? 'up' : 'down'];
      const mods = st.modules.filter((m) => m.tier_id === st.sel).sort((a, b) => a.position - b.position);
      const i = mods.findIndex((m) => m.id === id); const j = up ? i - 1 : i + 1;
      if (j < 0 || j >= mods.length) return;
      [mods[i], mods[j]] = [mods[j], mods[i]];
      main.querySelectorAll('[data-up],[data-down]').forEach((b) => { b.disabled = true; });
      try {
        await reorder(mods);
        await refresh();
        const row = main.querySelector(`tr[data-id="${CSS.escape(id)}"]`);
        if (row) { row.classList.add('adm-flash'); (row.querySelector(up ? '[data-up]' : '[data-down]') || row).focus(); }
      } catch (err) { toast(err.message, 'error'); await refresh(); }
      return;
    }
    const mb = e.target.closest('[data-mod-menu]');
    if (mb) {
      const m = st.modules.find((x) => x.id === mb.dataset.modMenu);
      actionMenu(mb, [
        { label: 'Edit', icon: 'edit', href: `#/admin/curriculum/module/${encodeURIComponent(m.id)}` },
        { label: 'Preview as student', icon: 'eye', href: `#/admin/curriculum/module/${encodeURIComponent(m.id)}?preview=1` },
        { label: m.is_active ? 'Hide from students' : 'Show to students', icon: m.is_active ? 'lock' : 'check', onClick: async () => {
          try { await api.rpc('admin_upsert_module', { ...baseModule(m), is_active: !m.is_active }); toast(m.is_active ? `${m.code} hidden` : `${m.code} visible`, 'success'); await refresh(); }
          catch (err) { toast(err.message, 'error'); }
        } },
        '-',
        { label: 'Delete', icon: 'trash', danger: true, onClick: async () => {
          const ok = await confirmDialog(`Delete ${m.code} "${m.title}"? Student progress on it is removed. Modules with submissions cannot be deleted; hide them instead.`, { title: 'Delete module?', ok: 'Delete', danger: true });
          if (!ok) return;
          try { await api.rpc('admin_delete_module', { id: m.id }); toast(`${m.code} deleted`, 'success'); await refresh(); }
          catch (err) { modal({ title: 'Could not delete module', body: `<div class="notice danger">${icon('alert')}<div>${esc(err.message)}</div></div>`, actions: [{ label: 'OK', kind: 'primary' }] }); }
        } },
      ]);
    }
  });
}

// Fields admin_upsert_module needs; omitting meta/sections/rubric keeps them unchanged on the server.
export const baseModule = (m) => ({ id: m.id, tier_id: m.tier_id, code: m.code, position: m.position, kind: m.kind, arc: m.arc || '',
  title: m.title, summary: m.summary || '', stars_available: m.stars_available, is_active: m.is_active });

// Renumber positions to match the given order (keeping the tier's starting number) and save the changed ones.
async function reorder(mods) {
  const start = mods.some((m) => m.position <= 0) ? 0 : 1;
  for (let k = 0; k < mods.length; k++) {
    const want = start + k;
    if (mods[k].position !== want) await api.rpc('admin_upsert_module', { ...baseModule(mods[k]), position: want });
  }
}

function tierModal(t, st, onSaved) {
  const isNew = !t;
  const nextPos = st.tiers.reduce((mx, x) => Math.max(mx, x.position), 0) + 1;
  const v = t || { id: '', name: '', position: nextPos, tagline: '', description: '', pass_stars: 20, is_active: true };
  let idEdited = false;
  const m = modal({
    title: isNew ? 'Add tier' : `Edit ${t.name}`,
    body: `<form class="adm-form" data-form novalidate>
      <div class="adm-form-grid">
        <label class="field"><span>Name</span><input name="name" value="${esc(v.name)}" placeholder="Stardust" required></label>
        <label class="field"><span>Tier id</span><input name="id" value="${esc(v.id)}" ${isNew ? '' : 'disabled'} class="adm-mono" placeholder="stardust" autocapitalize="none" spellcheck="false">
          <small>${isNew ? 'Lowercase, used in links and module ids. Cannot be changed later.' : 'Fixed after creation.'}</small></label>
        <label class="field"><span>Position</span><input name="position" type="number" min="0" step="1" value="${esc(v.position)}"><small>Order in the programme (Stardust 1, Drift 2 ...)</small></label>
        <label class="field"><span>Stars to pass</span><input name="pass_stars" type="number" min="0" step="1" value="${esc(v.pass_stars)}"></label>
      </div>
      <label class="field"><span>Tagline</span><input name="tagline" value="${esc(v.tagline)}" placeholder="One line shown under the tier name"></label>
      <label class="field"><span>Description</span><textarea name="description" rows="4" placeholder="What students achieve in this tier">${esc(v.description)}</textarea></label>
      <label class="check"><input type="checkbox" name="is_active" ${v.is_active ? 'checked' : ''}><span><strong>Active</strong><br><span class="muted small">Inactive tiers stay in the curriculum but cannot be chosen for new students.</span></span></label>
      <div class="form-error" role="alert" hidden></div></form>`,
    actions: [
      { label: 'Cancel' },
      { label: isNew ? 'Create tier' : 'Save tier', kind: 'primary', onClick: async (el, close) => {
        const f = el.querySelector('[data-form]'); const err = el.querySelector('.form-error'); err.hidden = true;
        const fail = (msg) => { err.textContent = msg; err.hidden = false; return true; };
        const p = {
          id: isNew ? f.elements.id.value.trim().toLowerCase() : t.id, name: f.elements.name.value.trim(), position: parseInt(f.elements.position.value, 10) || 0,
          tagline: f.elements.tagline.value.trim(), description: f.elements.description.value.trim(), pass_stars: parseInt(f.elements.pass_stars.value, 10) || 0, is_active: f.elements.is_active.checked,
        };
        if (!p.name) return fail('Give the tier a name.');
        if (!/^[a-z0-9_-]{2,40}$/.test(p.id)) return fail('Tier id: 2 to 40 lowercase letters, numbers, dash or underscore.');
        if (isNew && st.tiers.some((x) => x.id === p.id)) return fail('A tier with that id already exists.');
        try {
          const r = await busy(el.querySelector('.modal-foot .btn-primary'), () => api.rpc('admin_upsert_tier', p));
          toast(isNew ? `${p.name} created` : 'Tier saved', 'success'); close(); await onSaved(r.id || p.id);
        } catch (e) { return fail(e.message); }
        return true;
      } },
    ],
  });
  const f = m.el.querySelector('[data-form]');
  if (isNew) {
    f.elements.name.addEventListener('input', () => { if (!idEdited) f.elements.id.value = f.elements.name.value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40); });
    f.elements.id.addEventListener('input', () => { idEdited = true; });
  }
  f.elements.name.focus();
}
