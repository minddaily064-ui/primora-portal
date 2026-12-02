// #/admin/safeguarding : open and resolved safeguarding alerts raised by Compass.
import { api } from '../../api.js';
import { esc, icon, fmtDateTime, timeAgo, emptyState, busy, toast, modal } from '../../ui.js';
import { pageHead } from './common.js';

export async function renderSafeguarding(main, ctx) {
  let alerts = await api.rpc('admin_list_alerts');
  if (ctx.isStale()) return;
  let tab = ctx.query.tab === 'resolved' ? 'resolved' : 'open';

  main.innerHTML = `
    ${pageHead({ title: 'Safeguarding', sub: 'Compass raises an alert when a student writes something that suggests they may be at risk. Every open alert needs a same-day response from a person.' })}
    <div class="split adm-sg">
      <div>
        <div class="adm-chips adm-tabs" role="tablist" data-tabs></div>
        <div data-list></div>
      </div>
      <aside class="stack sticky">
        <div class="card adm-guide">
          <div class="adm-guide-head">${icon('shield')}<h3>What to do</h3></div>
          <ol>
            <li><strong>Read the excerpt</strong> and the student's recent Compass messages for context.</li>
            <li><strong>Contact the student's guardian and the Safeguarding Lead the same day.</strong> Do not wait for the next session.</li>
            <li>If the student may be in immediate danger, call emergency services first.</li>
            <li>Write a short note of what you did, then resolve the alert.</li>
          </ol>
          <div class="adm-helplines">
            <a href="tel:14416" class="adm-helpline"><span>Tele-MANAS</span><strong>14416</strong><small>Free 24x7 mental health support, India</small></a>
            <a href="tel:112" class="adm-helpline danger"><span>Emergency</span><strong>112</strong><small>Police, ambulance, fire</small></a>
          </div>
        </div>
        <p class="small muted">Notes are visible to admins only and are kept with the alert in the audit trail.</p>
      </aside>
    </div>`;

  const draw = () => {
    const open = alerts.filter((a) => a.status === 'open'); const resolved = alerts.filter((a) => a.status !== 'open');
    main.querySelector('[data-tabs]').innerHTML = [['open', 'Open', open.length], ['resolved', 'Resolved', resolved.length]]
      .map(([k, l, n]) => `<button role="tab" aria-selected="${tab === k}" class="adm-chip ${tab === k ? 'on' : ''} ${k === 'open' && n ? 'danger' : ''}" data-tab="${k}">${l}<span>${n}</span></button>`).join('');
    const list = tab === 'open' ? open : resolved;
    const host = main.querySelector('[data-list]');
    if (!list.length) {
      host.innerHTML = `<div class="card">${tab === 'open' ? emptyState('No open alerts', 'Nothing needs attention right now.', 'shield') : emptyState('No resolved alerts yet', '', 'shield')}</div>`;
      return;
    }
    host.innerHTML = list.map((a) => `
      <article class="card adm-alert ${a.status === 'open' ? 'open' : ''}" data-id="${a.id}">
        <div class="adm-alert-head">
          <div><strong>${esc(a.student_name || 'Unknown student')}</strong> <span class="muted small adm-mono">${esc(a.username || '')}</span></div>
          <time class="muted small" title="${esc(fmtDateTime(a.created_at))}">${esc(fmtDateTime(a.created_at))} · ${esc(timeAgo(a.created_at))}</time>
        </div>
        <blockquote class="adm-quote">${esc(a.excerpt)}</blockquote>
        ${a.status === 'open' ? `<div class="row adm-alert-actions">
            <button class="btn btn-danger btn-sm" data-resolve="${a.id}">${icon('check')} Resolve with note</button>
            ${a.student_id ? `<a class="btn btn-ghost btn-sm" href="#/review/student/${esc(a.student_id)}">${icon('user')} Student record</a>` : ''}</div>`
          : `<div class="adm-note"><div class="small muted">${icon('check')} Resolved${a.resolved_by ? ` by <strong>${esc(a.resolved_by)}</strong>` : ''}${a.resolved_at ? ` · ${esc(fmtDateTime(a.resolved_at))}` : ''}</div>
            ${a.note ? `<p>${esc(a.note)}</p>` : '<p class="muted">No note.</p>'}</div>`}
      </article>`).join('');
  };
  draw();

  main.querySelector('[data-tabs]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab; draw();
    history.replaceState(null, '', `#/admin/safeguarding${tab === 'resolved' ? '?tab=resolved' : ''}`);
  });
  main.querySelector('[data-list]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-resolve]'); if (!b) return;
    const a = alerts.find((x) => String(x.id) === b.dataset.resolve);
    modal({
      title: `Resolve alert for ${a.student_name || 'student'}`,
      body: `<blockquote class="adm-quote small">${esc(a.excerpt)}</blockquote>
        <label class="field"><span>What did you do?</span><textarea rows="5" data-note placeholder="e.g. Called guardian at 4:10 pm, informed Safeguarding Lead (R. Iyer). Student is safe and has a follow-up with the school counsellor tomorrow."></textarea>
        <small>At least a sentence. Who you contacted, when, and the outcome.</small></label>
        <label class="check"><input type="checkbox" data-confirm> <span>The guardian and the Safeguarding Lead have been informed.</span></label>
        <div class="form-error" role="alert" hidden></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Resolve alert', kind: 'primary', onClick: async (el, close) => {
        const note = el.querySelector('[data-note]').value.trim(); const err = el.querySelector('.form-error');
        if (note.length < 10) { err.textContent = 'Write a short note of what you did.'; err.hidden = false; return true; }
        if (!el.querySelector('[data-confirm]').checked) { err.textContent = 'Confirm that the guardian and Safeguarding Lead have been informed.'; err.hidden = false; return true; }
        try {
          await busy(el.querySelector('.modal-foot .btn-primary'), () => api.rpc('admin_resolve_alert', { id: a.id, note }));
          toast('Alert resolved', 'success'); close();
          alerts = await api.rpc('admin_list_alerts'); draw();
        } catch { /* toast shown */ }
        return true;
      } }],
    });
  });
}
