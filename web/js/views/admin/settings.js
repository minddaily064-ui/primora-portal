// #/admin/settings : programme settings, audit log and deployment info.
import { api } from '../../api.js';
import { esc, icon, fmtDateTime, timeAgo, emptyState, busy, toast, debounce } from '../../ui.js';
import { mountAiCard } from './ai-card.js';
import { pageHead, auditText, auditTarget, AUDIT_ICON, copyText } from './common.js';

export async function renderSettings(main, ctx, { go, loadSession }) {
  const [settings, audit, users] = await Promise.all([api.rpc('admin_settings'), api.rpc('admin_audit'), api.rpc('admin_list_users')]);
  const names = Object.fromEntries(users.map((u) => [u.id, u.username]));
  audit.forEach((a) => { a.target = auditTarget(a, names); if (a.details) for (const k of ['reviewer_id', 'student_id']) if (names[a.details[k]]) a.details[k.replace('_id', '')] = names[a.details[k]], delete a.details[k]; });
  if (ctx.isStale()) return;
  const cfg = window.PRIMORA_CONFIG || {};
  const url = cfg.SUPABASE_URL || '(not set)';
  const local = /localhost|127\.0\.0\.1/.test(url);
  const actions = [...new Set(audit.map((a) => a.action))].sort();

  main.innerHTML = `
    ${pageHead({ title: 'Settings', sub: 'Programme-wide limits and names. Changes apply immediately for everyone.' })}
    <div class="split adm-settings">
      <div class="stack">
        <form class="card" data-settings novalidate>
          <div class="card-head"><h3>${icon('settings')} Programme</h3></div>
          <div class="card-body">
            <label class="field"><span>Programme name</span><input name="program_name" maxlength="60" value="${esc(settings.program_name ?? '')}">
              <small>Shown in the top bar, page titles and the footer.</small></label>
            <div class="adm-form-grid">
              <label class="field"><span>Compass questions per student per day</span><input name="copilot_daily_limit" type="number" min="0" max="500" step="1" value="${esc(settings.copilot_daily_limit ?? 30)}">
                <small>0 turns Compass off. Keeps AI costs inside the free tier.</small></label>
              <label class="field"><span>Attempts per module</span><input name="max_attempts" type="number" min="1" max="10" step="1" value="${esc(settings.max_attempts ?? 3)}">
                <small>After this many "not yet" reviews the student is asked to talk to their reviewer.</small></label>
            </div>
            <div class="form-error" role="alert" hidden></div>
          </div>
          <div class="adm-card-foot"><span class="muted small" data-saved></span><button class="btn btn-primary" type="submit">Save settings</button></div>
        </form>

        <div data-ai-card></div>
        <section class="card" id="audit">
          <div class="card-head"><div><h3>${icon('clock')} Audit log</h3><p class="muted small adm-m0">The last 200 actions by admins, reviewers and the system.</p></div></div>
          <div class="adm-filters adm-filters-tight">
            <label class="adm-search">${icon('search')}<input type="search" placeholder="Filter by person, action or target" data-q aria-label="Filter audit log"></label>
            <select data-action aria-label="Filter by action"><option value="">All actions</option>${actions.map((a) => `<option value="${esc(a)}">${esc(auditText(a))}</option>`).join('')}</select>
          </div>
          <div data-audit></div>
        </section>
      </div>
      <aside class="stack sticky">
        <div class="card pad adm-about">
          <h3>${icon('layers')} About this deployment</h3>
          <dl class="adm-kv">
            <dt>Supabase URL</dt><dd><code class="adm-mono">${esc(url)}</code> <button class="btn btn-ghost btn-sm" data-copy-url>Copy</button></dd>
            <dt>Login email domain</dt><dd><code class="adm-mono">${esc(cfg.LOGIN_EMAIL_DOMAIN || 'users.primora.app')}</code></dd>
            <dt>Portal address</dt><dd><code class="adm-mono">${esc(location.origin + location.pathname)}</code></dd>
            <dt>Environment</dt><dd>${local ? '<span class="badge badge-warn">Local test server</span>' : '<span class="badge badge-success">Supabase</span>'}</dd>
          </dl>
          <div class="notice warn">${icon('clock')}<div><strong>Keep-alive job must run.</strong> Free Supabase projects pause after 7 days without activity. The GitHub Action <code>Keep Supabase awake</code> pings the database every 3 days. Check it under the repository's Actions tab, and make sure the <code>SUPABASE_URL</code> and <code>SUPABASE_ANON_KEY</code> secrets are set.</div></div>
        </div>
      </aside>
    </div>`;
  mountAiCard(main.querySelector('[data-ai-card]'));

  // settings form
  const form = main.querySelector('[data-settings]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error'); err.hidden = true;
    const fail = (msg) => { err.textContent = msg; err.hidden = false; };
    const name = form.elements.program_name.value.trim();
    const limit = Number(form.elements.copilot_daily_limit.value); const att = Number(form.elements.max_attempts.value);
    if (!name) return fail('Enter a programme name.');
    if (!Number.isInteger(limit) || limit < 0 || limit > 500) return fail('Compass limit must be a whole number from 0 to 500.');
    if (!Number.isInteger(att) || att < 1 || att > 10) return fail('Attempts must be a whole number from 1 to 10.');
    const set = {};
    if (name !== settings.program_name) set.program_name = name;
    if (limit !== Number(settings.copilot_daily_limit)) set.copilot_daily_limit = limit;
    if (att !== Number(settings.max_attempts)) set.max_attempts = att;
    if (!Object.keys(set).length) { toast('No changes to save', 'info'); return; }
    try {
      const next = await busy(form.querySelector('button[type=submit]'), () => api.rpc('admin_settings', { set }));
      Object.assign(settings, next);
      toast('Settings saved', 'success');
      if (set.program_name) { await loadSession(); go(location.hash); }
      else form.querySelector('[data-saved]').textContent = `Saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } catch { /* toast shown */ }
  });

  main.querySelector('[data-copy-url]').onclick = async (e) => {
    const ok = await copyText(url); e.target.textContent = ok ? 'Copied' : 'Copy failed'; setTimeout(() => { e.target.textContent = 'Copy'; }, 1500);
  };

  // audit
  const $q = main.querySelector('[data-q]'); const $a = main.querySelector('[data-action]');
  const fmtDetails = (d) => {
    if (!d || typeof d !== 'object') return '';
    const entries = Object.entries(d).filter(([, v]) => v !== null && v !== '');
    return entries.slice(0, 6).map(([k, v]) => `<span class="adm-kvp"><span>${esc(k.replace(/_/g, ' '))}</span>${esc((typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, 80))}</span>`).join('');
  };
  const drawAudit = () => {
    const q = $q.value.trim().toLowerCase(); const act = $a.value;
    const rows = audit.filter((a) => (!act || a.action === act)
      && (!q || [a.actor, a.action, auditText(a.action), a.target, JSON.stringify(a.details || {})].join(' ').toLowerCase().includes(q)));
    const host = main.querySelector('[data-audit]');
    host.innerHTML = rows.length ? `<div class="adm-table-scroll"><table class="data-table adm-table adm-audit">
      <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
      <tbody>${rows.map((a) => `<tr>
        <td data-label="When"><span title="${esc(fmtDateTime(a.created_at))}">${esc(timeAgo(a.created_at))}</span></td>
        <td data-label="Who">${a.actor ? `<span class="adm-mono">${esc(a.actor)}</span>` : '<span class="muted">system</span>'}</td>
        <td data-label="Action"><span class="adm-action">${icon(AUDIT_ICON[a.action] || 'flag')} ${esc(auditText(a.action))}</span></td>
        <td data-label="Target"><span class="adm-mono">${esc(a.target || '')}</span></td>
        <td data-label="Details" class="adm-details">${fmtDetails(a.details)}</td></tr>`).join('')}</tbody></table></div>
      <div class="adm-table-foot muted small">${rows.length} of ${audit.length} entries</div>`
      : emptyState(audit.length ? 'No matching entries' : 'No activity yet', '', 'clock');
  };
  drawAudit();
  $q.addEventListener('input', debounce(drawAudit, 120));
  $a.addEventListener('change', drawAudit);
  if (ctx.query.section === 'audit') setTimeout(() => main.querySelector('#audit').scrollIntoView({ block: 'start' }), 30);
}
