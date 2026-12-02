// #/admin/storage : usage meters, file manager and clean-up tools for the free Supabase limits.
import { api } from '../../api.js';
import { esc, icon, fmtDate, fmtDateTime, toast, modal, confirmDialog, emptyState, busy, debounce } from '../../ui.js';
import { displayName, maybeDecompress } from '../../compress.js';
import { pageHead, plural } from './common.js';

export const fmtBytes = (n) => {
  n = Number(n) || 0;
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} GB`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
};

const st = { q: '', days: '', passed: false, sel: new Set() };
const STATUS_TXT = { not_started: 'Not started', in_progress: 'In progress', submitted: 'Awaiting stars', returned: 'Revise and resubmit', passed: 'Passed', locked_out: 'Locked out' };

function meter(label, used, limit, what) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  const lvl = pct >= 90 ? 'red' : pct >= 70 ? 'amber' : 'ok';
  const advice = lvl === 'red'
    ? 'Over 90% full. Clean up now, or uploads and saving may start to fail.'
    : lvl === 'amber' ? `Over 70% full. Plan a clean-up soon, starting with the oldest and biggest ${what === 'files' ? 'files' : 'chats and logs'}.` : 'Plenty of room.';
  return `<div class="card adm-meter adm-meter-${lvl}" data-meter="${esc(what)}" data-level="${lvl}">
    <div class="adm-meter-top"><span class="lbl">${esc(label)}</span><span class="adm-meter-pct">${pct.toFixed(pct < 10 ? 1 : 0)}%</span></div>
    <div class="adm-meter-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="${esc(label)}"><span style="width:${pct.toFixed(1)}%"></span></div>
    <div class="adm-meter-nums"><strong>${esc(fmtBytes(used))}</strong> used of ${esc(fmtBytes(limit))}</div>
    <p class="adm-meter-advice small">${lvl === 'ok' ? '' : icon('alert')} ${esc(advice)}</p>
  </div>`;
}

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function downloadCsv(files) {
  const rows = [['File', 'Student', 'Username', 'Module', 'Module status', 'Size (bytes)', 'Uploaded', 'In a submission', 'Storage path']]
    .concat(files.map((f) => [displayName(f.name), f.student, f.username, f.module_code || '', STATUS_TXT[f.module_status] || f.module_status || '',
      f.size, f.created_at, f.in_submission ? 'yes' : 'no', f.path]));
  downloadBlob(new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv' }), `primora-files-${new Date().toISOString().slice(0, 10)}.csv`);
}

export async function renderStorage(main, ctx) {
  st.sel.clear();
  main.innerHTML = `
    ${pageHead({ title: 'Storage and clean-up', sub: 'See how much of the free plan is used, and remove old files and logs safely.' })}
    <p class="notice info adm-free-note">${icon('alert')}<span><strong>Free plan limits:</strong> 500 MB of database and 1 GB of files. If either fills up, saving or uploading can fail, so clean up when a meter turns amber (70%) and act quickly at red (90%).</span></p>
    <section class="adm-meters" data-meters aria-label="Usage"></section>

    <section class="card adm-panel">
      <div class="card-head"><h3>${icon('file')} Files</h3><span class="muted small" data-fcount></span></div>
      <div class="adm-filters adm-st-filters">
        <label class="adm-search">${icon('search')}<input type="search" data-sf="q" placeholder="Search file or student" aria-label="Search files" value="${esc(st.q)}"></label>
        <label class="adm-numf">Older than <input type="number" min="0" inputmode="numeric" data-sf="days" value="${esc(st.days)}" placeholder="any" aria-label="Older than how many days"> days</label>
        <label class="check adm-passed-f"><input type="checkbox" data-sf="passed" ${st.passed ? 'checked' : ''}> <span>Only modules already passed</span></label>
      </div>
      <div class="adm-selbar" data-selbar hidden>
        <span data-selinfo></span>
        <div class="adm-selbar-actions">
          <label class="check"><input type="checkbox" data-dlfirst checked> <span>Download before deleting</span></label>
          <button class="btn btn-ghost btn-sm" data-dlsel>${icon('download')} Download</button>
          <button class="btn btn-ghost btn-sm" data-csv>${icon('file')} CSV list</button>
          <button class="btn btn-danger btn-sm" data-delsel>${icon('trash')} Delete selected</button>
        </div>
      </div>
      <div data-files></div>
    </section>

    <section class="card adm-panel">
      <div class="card-head"><h3>${icon('trash')} Database clean-up</h3></div>
      <div class="adm-quick adm-quick-2">
        <div class="adm-quick-item"><div><strong>Old Compass chats</strong><p class="muted small">Delete Compass messages older than <input type="number" min="30" value="180" class="adm-days" data-copilot-days aria-label="Days for Compass chats"> days (minimum 30). Messages flagged for safeguarding are kept. <span data-copilot-n></span></p></div>
          <button class="btn btn-ghost" data-prune="copilot">${icon('trash')} Clear old chats</button></div>
        <div class="adm-quick-item"><div><strong>Old audit log</strong><p class="muted small">Delete audit entries older than <input type="number" min="30" value="365" class="adm-days" data-audit-days aria-label="Days for audit log"> days (minimum 30). <span data-audit-n></span></p></div>
          <button class="btn btn-ghost" data-prune="audit">${icon('trash')} Clear old log</button></div>
      </div>
    </section>`;

  let data = null;
  const metersHost = main.querySelector('[data-meters]');
  const filesHost = main.querySelector('[data-files]');
  const selbar = main.querySelector('[data-selbar]');
  const shown = () => (data ? data.files.filter((f) => !st.passed || f.module_status === 'passed') : []);

  const drawMeters = (d) => {
    metersHost.innerHTML = `${meter('Database', d.db_bytes, d.db_limit, 'database')}${meter('File storage', d.files_bytes, d.files_limit, 'files')}
      <div class="card adm-meter adm-meter-facts"><dl>
        <div><dt>Files</dt><dd data-total-files>${esc(Number(d.files_count).toLocaleString())}</dd></div>
        <div><dt>Compass messages</dt><dd>${esc(Number(d.copilot_messages).toLocaleString())}</dd></div>
        <div><dt>Audit rows</dt><dd>${esc(Number(d.audit_rows).toLocaleString())}</dd></div></dl></div>`;
    main.querySelector('[data-copilot-n]').textContent = `Now: ${Number(d.copilot_messages).toLocaleString()} messages.`;
    main.querySelector('[data-audit-n]').textContent = `Now: ${Number(d.audit_rows).toLocaleString()} entries.`;
  };

  const drawSel = () => {
    const files = shown();
    const chosen = files.filter((f) => st.sel.has(f.id));
    selbar.hidden = !chosen.length;
    main.querySelector('[data-selinfo]').textContent = `${plural(chosen.length, 'file')} selected, ${fmtBytes(chosen.reduce((a, f) => a + Number(f.size || 0), 0))}`;
    const all = main.querySelector('[data-selall]');
    if (all) { all.checked = chosen.length > 0 && chosen.length === files.length; all.indeterminate = chosen.length > 0 && chosen.length < files.length; }
  };

  const drawFiles = () => {
    const files = shown();
    main.querySelector('[data-fcount]').textContent = `${plural(files.length, 'file')}${data.files.length >= 500 ? ' (the 500 largest)' : ''}, largest first`;
    if (!files.length) { filesHost.innerHTML = emptyState('No files match', 'Try clearing the filters.', 'file'); drawSel(); return; }
    filesHost.innerHTML = `<div class="adm-table-scroll"><table class="data-table adm-table adm-files-table">
      <thead><tr><th class="adm-w-check"><input type="checkbox" data-selall aria-label="Select all files"></th><th>File</th><th>Student</th><th>Module</th><th>Status</th><th>Size</th><th>Uploaded</th><th>Submission</th></tr></thead>
      <tbody>${files.map((f) => `<tr data-fid="${esc(f.id)}">
        <td class="adm-w-check"><input type="checkbox" data-sel="${esc(f.id)}" ${st.sel.has(f.id) ? 'checked' : ''} aria-label="Select ${esc(displayName(f.name))}"></td>
        <td data-label="File"><span class="adm-fname">${icon('file')}<span>${esc(displayName(f.name))}</span></span></td>
        <td data-label="Student">${esc(f.student || f.username)}<div class="muted small adm-mono">${esc(f.username)}</div></td>
        <td data-label="Module">${f.module_code ? `<span class="adm-mono">${esc(f.module_code)}</span>` : '<span class="muted">None</span>'}</td>
        <td data-label="Status">${f.module_status ? `<span class="badge ${f.module_status === 'passed' ? 'badge-success' : f.module_status === 'submitted' ? 'badge-warn' : 'badge-neutral'}">${esc(STATUS_TXT[f.module_status] || f.module_status)}</span>` : '<span class="muted">-</span>'}</td>
        <td data-label="Size"><strong>${esc(fmtBytes(f.size))}</strong></td>
        <td data-label="Uploaded"><span title="${esc(fmtDateTime(f.created_at))}">${esc(fmtDate(f.created_at))}</span></td>
        <td data-label="Submission">${f.in_submission ? '<span class="badge badge-info">In a submission</span>' : '<span class="muted small">Not submitted</span>'}</td>
      </tr>`).join('')}</tbody></table></div>`;
    drawSel();
  };

  const load = async () => {
    const days = parseInt(st.days, 10);
    data = await api.rpc('admin_storage_overview', { q: st.q, older_than_days: days > 0 ? days : 0 });
    const ids = new Set(data.files.map((f) => f.id));
    [...st.sel].forEach((id) => { if (!ids.has(id)) st.sel.delete(id); });
    drawMeters(data); drawFiles();
  };
  await load();
  if (ctx.isStale()) return;

  const reload = debounce(() => load().catch((e) => toast(e.message, 'error')), 250);
  main.querySelectorAll('[data-sf]').forEach((el) => el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => {
    if (el.type === 'checkbox') { st.passed = el.checked; drawFiles(); return; }
    st[el.dataset.sf] = el.value.trim(); reload();
  }));

  filesHost.addEventListener('change', (e) => {
    if (e.target.matches('[data-selall]')) {
      shown().forEach((f) => (e.target.checked ? st.sel.add(f.id) : st.sel.delete(f.id)));
      filesHost.querySelectorAll('[data-sel]').forEach((c) => { c.checked = e.target.checked; });
    } else if (e.target.matches('[data-sel]')) {
      e.target.checked ? st.sel.add(e.target.dataset.sel) : st.sel.delete(e.target.dataset.sel);
    }
    drawSel();
  });

  const selected = () => shown().filter((f) => st.sel.has(f.id));

  // Download files one by one (the browser may ask once to allow several downloads). Returns the ones that failed.
  const downloadFiles = async (files, prog) => {
    const failed = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (prog) prog(`Downloading ${i + 1} of ${files.length}: ${displayName(f.name)}`, (i / files.length) * 100);
      try {
        const raw = await api.download(f.path);
        const blob = await maybeDecompress(raw, f.path, f.mime);
        downloadBlob(new Blob([blob], { type: 'application/octet-stream' }), displayName(f.name));
        await new Promise((r) => setTimeout(r, 350));
      } catch { failed.push(f); }
    }
    return failed;
  };

  const progressModal = (title) => {
    const m = modal({ title, body: `<p data-prog-txt aria-live="polite">Starting...</p><div class="adm-meter-bar"><span data-prog style="width:0%"></span></div>`, actions: [] });
    const x = m.el.querySelector('[data-close]'); if (x) x.hidden = true;
    return { m, set: (t, pct) => { m.el.querySelector('[data-prog-txt]').textContent = t; m.el.querySelector('[data-prog]').style.width = `${Math.round(pct)}%`; } };
  };

  main.querySelector('[data-csv]').onclick = () => downloadCsv(selected());
  main.querySelector('[data-dlsel]').onclick = async () => {
    const files = selected(); if (!files.length) return;
    const p = progressModal('Downloading files');
    const failed = await downloadFiles(files, p.set);
    p.m.close();
    toast(failed.length ? `Downloaded ${files.length - failed.length} of ${files.length}. ${failed.length} could not be downloaded.` : `Downloaded ${plural(files.length, 'file')}.`, failed.length ? 'error' : 'success');
  };

  main.querySelector('[data-delsel]').onclick = async () => {
    const files = selected();
    if (!files.length) return;
    const dlFirst = main.querySelector('[data-dlfirst]').checked;
    const total = files.reduce((a, f) => a + Number(f.size || 0), 0);
    const inSub = files.filter((f) => f.in_submission).length;
    const msg = `Delete ${plural(files.length, 'file')} (${fmtBytes(total)})? This cannot be undone.`
      + (inSub ? ` ${plural(inSub, 'file')} ${inSub === 1 ? 'is' : 'are'} part of a submission, so reviewers will no longer be able to open ${inSub === 1 ? 'it' : 'them'}.` : '')
      + (dlFirst ? ' The files will be downloaded to this device first.' : '');
    if (!(await confirmDialog(msg, { title: 'Delete selected files', ok: 'Delete', danger: true }))) return;
    const p = progressModal('Deleting files');
    let todo = files;
    if (dlFirst) {
      const failed = await downloadFiles(files, (t, pct) => p.set(t, pct / 2));
      if (failed.length) {
        const fid = new Set(failed.map((f) => f.id));
        todo = files.filter((f) => !fid.has(f.id));
        toast(`${plural(failed.length, 'file')} could not be downloaded, so ${failed.length === 1 ? 'it was' : 'they were'} not deleted.`, 'error', 7000);
      }
    }
    const removed = []; const failedDel = [];
    for (let i = 0; i < todo.length; i++) {
      p.set(`Deleting file ${i + 1} of ${todo.length}...`, (dlFirst ? 50 : 0) + ((i + 1) / Math.max(1, todo.length)) * (dlFirst ? 50 : 100));
      try { await api.removeFile(todo[i].path); removed.push(todo[i]); } catch { failedDel.push(todo[i]); }
    }
    let forgotten = 0;
    try {
      if (removed.length) forgotten = (await api.rpc('admin_forget_uploads', { ids: removed.map((f) => f.id) })).deleted || 0;
    } catch (e) { toast(e.message || 'Files were removed but the list could not be updated.', 'error', 7000); }
    p.m.close();
    removed.forEach((f) => st.sel.delete(f.id));
    toast(failedDel.length ? `Deleted ${forgotten} of ${todo.length}. ${failedDel.length} could not be removed from storage and were kept.` : `Deleted ${plural(forgotten, 'file')}, freeing ${fmtBytes(removed.reduce((a, f) => a + Number(f.size || 0), 0))}.`,
      failedDel.length ? 'error' : 'success', 7000);
    await load();
  };

  main.querySelectorAll('[data-prune]').forEach((b) => {
    b.onclick = async () => {
      const what = b.dataset.prune;
      const inp = main.querySelector(what === 'copilot' ? '[data-copilot-days]' : '[data-audit-days]');
      const days = Math.max(30, parseInt(inp.value, 10) || 180); inp.value = days;
      const label = what === 'copilot' ? 'Compass chat messages' : 'audit log entries';
      if (!(await confirmDialog(`Delete all ${label} older than ${days} days? This cannot be undone.`, { title: what === 'copilot' ? 'Clear old Compass chats' : 'Clear old audit log', ok: 'Delete', danger: true }))) return;
      let r;
      try { r = await busy(b, () => api.rpc('admin_prune', { what, older_than_days: days })); } catch { return; }
      toast(`Deleted ${Number(r.deleted).toLocaleString()} ${label}.`, 'success');
      await load();
    };
  });
}
