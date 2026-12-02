// Submit panel: editor with autosave, "what to submit" summary, file uploads, AI and Human Help Disclosure.
import { api } from '../../api.js';
import { esc, icon, toast, confirmDialog, busy, fmtDate, debounce } from '../../ui.js';
import { extractText } from '../../extract.js';
import { compressFile, maybeDecompress, displayName } from '../../compress.js';
import { store, wordCount, fmtTime, fmtSize, plural, isConditional } from './common.js';

const MAX_BYTES = 10 * 1024 * 1024;
const TOOLS = ['Compass', 'ChatGPT', 'Gemini', 'Claude', 'Grammarly', 'Translation tool', 'Other'];
const OUTPUT_USE = [
  ['ignored', 'I ignored the output'],
  ['changed', 'I used it as a starting point and changed it'],
  ['as_is', 'I used it nearly as is'],
];
const EMPTY_DISCLOSURE = { tools: [], tools_other: '', used_for: '', output_use: '', people: '', own_work: '', honesty: false };

// One page-level handler: best-effort save of the open draft if the tab is closed.
let current = null;
window.addEventListener('pagehide', () => {
  if (current && current.M.main.isConnected && !current.d.isSaved()) current.d.flush();
});

// ---------- draft state + autosave (lives as long as the module page) ----------
export function createDraftController(M) {
  const p = M.data.progress || {};
  const d = {
    body: p.draft_body || '',
    disclosure: { ...EMPTY_DISCLOSURE, ...(p.draft_disclosure || {}) },
    savedAt: p.draft_saved_at || null,
    state: 'idle', // idle | dirty | saving | saved | error
    error: '',
    listeners: new Set(),
  };
  let last = JSON.stringify([d.body, d.disclosure]);
  let inflight = null;
  const emit = () => d.listeners.forEach((fn) => fn(d));
  // Local backup so text typed while offline or after the session expired survives a reload or a new sign in.
  const bkKey = `draft.${(M.ctx.session && M.ctx.session.profile.id) || 'me'}.${M.id}`;
  const backup = () => store.set(bkKey, { body: d.body, disclosure: d.disclosure, at: Date.now() });
  const bk = store.get(bkKey);
  if (bk && typeof bk.body === 'string') {
    const editable = !['submitted', 'passed', 'locked_out'].includes(M.status);
    const newer = !d.savedAt || bk.at > new Date(d.savedAt).getTime();
    if (editable && newer && JSON.stringify([bk.body, { ...EMPTY_DISCLOSURE, ...(bk.disclosure || {}) }]) !== last) {
      d.body = bk.body; d.disclosure = { ...EMPTY_DISCLOSURE, ...(bk.disclosure || {}) };
      d.state = 'dirty'; d.restored = true;
      setTimeout(() => { save(); toast('We restored writing from this device that had not been saved yet.', 'info', 6000); }, 0);
    } else store.set(bkKey, null);
  }

  async function save() {
    const snap = JSON.stringify([d.body, d.disclosure]);
    if (snap === last) { if (d.state === 'dirty') { d.state = 'saved'; emit(); } return; }
    if (inflight) { await inflight; return save(); }
    d.state = 'saving'; emit();
    inflight = api.rpc('save_draft', { module_id: M.id, body: d.body, disclosure: d.disclosure })
      .then((r) => { last = snap; d.savedAt = (r && r.saved_at) || new Date().toISOString(); d.state = JSON.stringify([d.body, d.disclosure]) === snap ? 'saved' : 'dirty'; d.error = ''; if (d.state === 'saved') store.set(bkKey, null); })
      .catch((e) => { d.state = 'error'; d.error = e.message || 'Could not save'; })
      .finally(() => { inflight = null; emit(); });
    await inflight;
    if (d.state === 'dirty') schedule();
  }
  const schedule = debounce(() => { save(); }, 1500);
  d.change = () => { d.state = 'dirty'; backup(); emit(); schedule(); };
  d.flush = () => save();
  d.isSaved = () => JSON.stringify([d.body, d.disclosure]) === last;
  // Save when leaving the page (route change or tab close).
  const onHash = () => { if (!d.isSaved()) save(); };
  window.addEventListener('hashchange', onHash, { once: true });
  current = { d, M };
  return d;
}

// ---------- eligibility ----------
function eligibility(M) {
  const st = M.status;
  const mods = (M.ov && M.ov.modules) || [];
  const idx = mods.findIndex((m) => m.id === M.id);
  const waiting = idx > 0 ? mods.slice(0, idx).filter((m) => m.kind !== 'info' && !['submitted', 'returned', 'passed'].includes(m.status)) : [];
  if (st === 'submitted') return { ok: false, readonly: true, kind: 'success', title: 'Submitted. Your reviewer will award stars later. You can start the next module now',
    text: 'You do not need to wait for your stars. If your reviewer asks for changes, you will see their feedback here and can revise.' };
  if (st === 'passed') return { ok: false, readonly: true, kind: 'success', title: 'Stars awarded',
    text: 'Your reviewer has awarded stars for this module. Your submission and feedback are saved in the Feedback tab.' };
  if (st === 'locked_out' || M.attempts >= M.maxAttempts) return { ok: false, readonly: true, kind: 'danger', title: 'No attempts left',
    text: `You have used all ${M.maxAttempts} attempts for this module. Please talk to your reviewer or an admin about the next step.` };
  if (!M.data.state.can_submit) return { ok: false, readonly: false, kind: 'warn', title: 'Submit the module before this one first',
    text: `Write and save your draft now. You can submit this module as soon as the one before it is submitted. It does not need its stars yet.${waiting.length
      ? ` Still to submit: ${waiting.map((m) => m.code).join(', ')}.` : ''}` };
  return { ok: true, readonly: false };
}

function whatToSubmit(M) {
  const sec = (M.mod.sections || []).find((s) => s.key === 'deliverable');
  const items = [];
  if (sec && sec.html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = sec.html;
    const list = tpl.content.querySelector('ol, ul');
    if (list) {
      [...list.children].forEach((li) => {
        const strong = li.querySelector('strong');
        const t = (strong ? strong.textContent : li.textContent).replace(/[:.\s]+$/, '').trim();
        if (t) items.push(t.length > 110 ? t.slice(0, 107) + '...' : t);
      });
    }
  }
  const metaD = (M.mod.meta || []).find((r) => /deliverable/i.test(r.label));
  if (!items.length && !metaD && !sec) return '';
  return `<div class="s-wts">
    <div class="s-wts-head"><span class="s-wts-ico">${icon('flag')}</span><div><h3>What to submit</h3>
      <p class="small muted">Everything below goes to your reviewer in one submission.</p></div></div>
    ${items.length ? `<ol class="s-wts-list">${items.slice(0, 9).map((t) => `<li>${esc(t)}</li>`).join('')}</ol>`
      : `<p class="small">${esc(metaD ? metaD.value : M.mod.summary || '')}</p>`}
    ${sec ? `<button type="button" class="btn btn-ghost btn-sm" data-goto="sec:deliverable">${icon('book')} Read the full deliverable section</button>` : ''}
  </div>`;
}

function disclosureForm(d, ro) {
  const dis = ro ? 'disabled' : '';
  return `<section class="card s-disc" aria-labelledby="disc-h">
    <div class="card-head"><div><p class="eyebrow">Required</p><h3 id="disc-h">AI and Human Help Disclosure</h3></div>${icon('shield', 's-disc-ico')}</div>
    <div class="card-body">
      <p class="small muted">Using tools and getting help is allowed. Being clear about it is what matters. Your reviewer reads this alongside your work.</p>
      <fieldset class="s-fieldset"><legend>AI tools you used</legend>
        <div class="s-pills">${TOOLS.map((t) => `<label class="s-pill"><input type="checkbox" name="tools" value="${esc(t)}" ${d.tools.includes(t) ? 'checked' : ''} ${dis}><span>${esc(t)}</span></label>`).join('')}</div>
        <input type="text" name="tools_other" placeholder="Which other tool?" value="${esc(d.tools_other)}" ${d.tools.includes('Other') ? '' : 'hidden'} ${dis} maxlength="200" aria-label="Other tool name">
        <small class="muted">Leave all unticked if you used no AI tools.</small>
      </fieldset>
      <div class="s-ai-only" ${d.tools.length ? '' : 'hidden'}>
        <label class="field"><span>What did you use them for?</span>
          <textarea name="used_for" rows="2" maxlength="1500" placeholder="For example: Compass helped me find search terms; Grammarly checked spelling." ${dis}>${esc(d.used_for)}</textarea></label>
        <fieldset class="s-fieldset"><legend>What did you do with the output?</legend>
          ${OUTPUT_USE.map(([v, l]) => `<label class="check"><input type="radio" name="output_use" value="${v}" ${d.output_use === v ? 'checked' : ''} ${dis}><span>${esc(l)}</span></label>`).join('')}
        </fieldset>
      </div>
      <label class="field"><span>People who helped, and how</span>
        <textarea name="people" rows="2" maxlength="1500" placeholder="For example: my mother checked the budget row; a teacher suggested a source. Write 'None' if nobody helped." ${dis}>${esc(d.people)}</textarea></label>
      <label class="field"><span>What is entirely yours?</span>
        <textarea name="own_work" rows="2" maxlength="1500" placeholder="For example: the idea, every sentence of the Idea Statement, and the sketch." ${dis}>${esc(d.own_work)}</textarea></label>
      <label class="check s-honesty"><input type="checkbox" name="honesty" ${d.honesty ? 'checked' : ''} ${dis}>
        <span>I confirm this disclosure is complete and honest, and that everything not listed above is my own work.</span></label>
    </div>
  </section>`;
}

function readDisclosure(root) {
  const f = (n) => root.querySelector(`[name="${n}"]`);
  return {
    tools: [...root.querySelectorAll('[name="tools"]:checked')].map((x) => x.value),
    tools_other: f('tools_other').value.trim() ? f('tools_other').value : '',
    used_for: f('used_for').value,
    output_use: (root.querySelector('[name="output_use"]:checked') || {}).value || '',
    people: f('people').value,
    own_work: f('own_work').value,
    honesty: f('honesty').checked,
  };
}

function validate(M, d) {
  const errs = [];
  if (d.body.trim().length < 50) errs.push('Write your submission in the editor (at least a few sentences).');
  const x = d.disclosure;
  if (x.tools.length && !x.used_for.trim()) errs.push('Say what you used the AI tools for.');
  if (x.tools.length && !x.output_use) errs.push('Choose what you did with the AI output.');
  if (x.tools.includes('Other') && !x.tools_other.trim()) errs.push('Name the other AI tool you used.');
  if (!x.own_work.trim()) errs.push('Describe what is entirely yours.');
  if (!x.honesty) errs.push('Tick the honesty statement at the end of the disclosure.');
  return errs;
}

// ---------- panel ----------
export function renderSubmit(pane, M) {
  const d = M.draft;
  const el = eligibility(M);
  const ro = el.readonly;
  const detached = new Set(store.get('detach.' + M.id, []));

  pane.innerHTML = `<div class="s-submit">
    ${M.status === 'submitted' ? successPanel(M) : el.ok ? '' : `<div class="notice ${el.kind === 'success' ? '' : el.kind} s-elig">${icon(el.kind === 'success' ? 'check' : el.kind === 'info' ? 'clock' : el.kind === 'warn' ? 'lock' : 'alert')}
      <div><strong>${esc(el.title)}</strong><p>${esc(el.text)}</p>
      ${M.status === 'passed' ? nextUnlocked(M) : ''}</div></div>`}
    ${isConditional(M) ? `<div class="notice warn s-elig">${icon('flag')}<div><strong>Conditional pass: one fix needed</strong>
      <p>You nearly passed this gate. Read the feedback to see the one fix your reviewer asked for, add it to your work below, then submit again. This does not use up an attempt. You can already start reading the next module.</p>
      <button type="button" class="btn btn-ghost btn-sm" data-goto="feedback">${icon('inbox')} Read feedback</button></div></div>` : ''}
    ${M.status === 'returned' && !isConditional(M) ? `<div class="notice warn s-elig">${icon('edit')}<div><strong>Revise and resubmit</strong>
      <p>Your reviewer asked for changes. Read their feedback, improve your draft, then submit again. This will be attempt ${M.attempts + 1} of ${M.maxAttempts}.</p>
      <button type="button" class="btn btn-ghost btn-sm" data-goto="feedback">${icon('inbox')} Read feedback</button></div></div>` : ''}
    ${whatToSubmit(M)}

    <section class="card s-editor-card" aria-labelledby="ed-h">
      <div class="card-head"><h3 id="ed-h">Your submission</h3><span class="s-save" data-save aria-live="polite"></span></div>
      <textarea class="s-editor" aria-labelledby="ed-h" placeholder="${ro ? '' : 'Write or paste your work here. It saves automatically as you type.'}" ${ro ? 'readonly' : ''}>${esc(d.body)}</textarea>
      <div class="s-editor-foot"><span data-wc></span><span class="muted">${ro ? 'Read only' : 'Autosaves as you type'}</span></div>
    </section>

    <section class="card s-files" aria-labelledby="files-h">
      <div class="card-head"><div><h3 id="files-h">Files</h3><p class="small muted s-files-sub">Photos of sketches, tables, or documents. 10 MB max each. Ticked files are attached to your submission.</p></div></div>
      <div class="card-body">
        ${ro ? '' : `<label class="s-drop" data-drop>
          <input type="file" multiple data-file class="sr-only">
          <span class="s-drop-ico">${icon('upload')}</span>
          <span><strong>Choose files</strong> or drag them here<br><small class="muted">TXT, MD, CSV, JSON, DOCX and PDF text is read so Compass can help with it.</small></span>
        </label>`}
        <div class="s-upl-list" data-uploads></div>
      </div>
    </section>

    ${disclosureForm(d.disclosure, ro)}

    <div class="card s-submit-bar" ${ro ? 'hidden' : ''}>
      <div class="s-submit-info">
        <strong>${el.ok ? `Attempt ${M.attempts + 1} of ${M.maxAttempts}` : esc(el.title)}</strong>
        <span class="small muted" data-submit-why>${el.ok ? 'Your reviewer is notified and you can go straight on to the next module. Stars come later.' : esc(shortWhy(M, el))}</span>
        <ul class="s-errs" data-errs hidden></ul>
      </div>
      <button type="button" class="btn btn-primary s-submit-btn" data-submit ${el.ok ? '' : 'disabled'}>${icon('send')} Submit for review</button>
    </div>
  </div>`;

  const editor = pane.querySelector('.s-editor');
  const wc = pane.querySelector('[data-wc]');
  const saveEl = pane.querySelector('[data-save]');
  const updWc = () => { const n = wordCount(editor.value); wc.textContent = `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`; };
  const updSave = () => {
    if (!saveEl.isConnected) { d.listeners.delete(updSave); return; }
    const t = d.state === 'saving' ? `<span class="spinner sm"></span> Saving...`
      : d.state === 'dirty' ? `${icon('edit')} Unsaved changes`
      : d.state === 'error' ? `${icon('alert')} Not saved. <button type="button" class="s-linkbtn" data-retry>Retry</button>`
      : d.savedAt ? `${icon('check')} Saved ${fmtTime(d.savedAt)}` : 'Not saved yet';
    saveEl.className = `s-save is-${d.state}`;
    saveEl.innerHTML = t;
    if (d.state === 'error') saveEl.title = d.error;
  };
  d.listeners.add(updSave);
  updWc(); updSave();
  if (!ro) {
    editor.addEventListener('input', () => { d.body = editor.value; updWc(); d.change(); });
    editor.addEventListener('blur', () => d.flush());
  }
  saveEl.addEventListener('click', (e) => { if (e.target.closest('[data-retry]')) d.flush(); });

  pane.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => M.show(b.dataset.goto)));

  const errsEl = pane.querySelector('[data-errs]');
  // disclosure
  const disc = pane.querySelector('.s-disc');
  const onDisc = () => {
    d.disclosure = readDisclosure(disc);
    disc.querySelector('[name="tools_other"]').hidden = !d.disclosure.tools.includes('Other');
    disc.querySelector('.s-ai-only').hidden = !d.disclosure.tools.length;
    errsEl.hidden = true;
    d.change();
  };
  if (!ro) {
    disc.addEventListener('change', onDisc);
    disc.addEventListener('input', (e) => { if (e.target.matches('textarea, input[type=text]')) onDisc(); });
    disc.addEventListener('focusout', (e) => { if (e.target.matches('textarea, input[type=text]')) d.flush(); });
  }

  // uploads
  const listEl = pane.querySelector('[data-uploads]');
  const inSubmission = new Set((M.data.submissions || []).flatMap((s) => s.file_ids || []));
  const renderUploads = () => {
    if (!M.uploads.length) { listEl.innerHTML = `<p class="s-upl-empty">No files yet.</p>`; return; }
    listEl.innerHTML = M.uploads.map((u) => `<div class="s-upl" data-id="${esc(u.id)}">
      <span class="s-upl-ico">${icon('file')}</span>
      <div class="s-upl-main">
        <button type="button" class="s-upl-name" data-open title="Download ${esc(displayName(u.name))}">${esc(displayName(u.name))}</button>
        <span class="s-upl-meta">${u.original_size && u.original_size > u.size ? `<span class="s-upl-zip" title="Compressed to save space">Compressed ${fmtSize(u.original_size)} to ${fmtSize(u.size)}</span>` : fmtSize(u.size || 0)} · ${fmtDate(u.created_at)}${u.has_text ? ` · <span class="s-upl-ok">${icon('check')} Text readable</span>` : ''}${inSubmission.has(u.id) ? ' · In a submission' : ''}</span>
      </div>
      <label class="s-attach" title="Attach to this submission"><input type="checkbox" data-attach ${detached.has(u.id) ? '' : 'checked'} ${ro ? 'disabled' : ''}><span>Attach</span></label>
      ${ro || inSubmission.has(u.id) ? '' : `<button type="button" class="icon-btn s-upl-del" data-del aria-label="Delete ${esc(u.name)}">${icon('trash')}</button>`}
    </div>`).join('');
  };
  renderUploads();
  listEl.addEventListener('change', (e) => {
    const cb = e.target.closest('[data-attach]'); if (!cb) return;
    const id = cb.closest('.s-upl').dataset.id;
    if (cb.checked) detached.delete(id); else detached.add(id);
    store.set('detach.' + M.id, [...detached]);
  });
  listEl.addEventListener('click', async (e) => {
    const row = e.target.closest('.s-upl'); if (!row) return;
    const u = M.uploads.find((x) => x.id === row.dataset.id); if (!u) return;
    if (e.target.closest('[data-open]')) {
      try {
        const raw = await api.download(u.path);
        const blob = await maybeDecompress(raw, u.path, u.mime);
        const url = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' })); // download only, never render
        const a = document.createElement('a'); a.href = url; a.download = displayName(u.name); document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      } catch (err) { toast(err.message, 'error'); }
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      if (!(await confirmDialog(`Delete "${displayName(u.name)}"? This cannot be undone.`, { title: 'Delete file', ok: 'Delete', danger: true }))) return;
      try {
        await busy(del, async () => {
          const r = await api.rpc('delete_upload', { id: u.id });
          if (r && r.path) { try { await api.removeFile(r.path); } catch { /* row removed; storage cleanup is best effort */ } }
        });
        M.uploads = M.uploads.filter((x) => x.id !== u.id);
        renderUploads(); M.compass && M.compass.refreshFiles();
        toast('File deleted', 'success');
      } catch { /* toast shown by busy */ }
    }
  });

  const fileInput = pane.querySelector('[data-file]');
  const drop = pane.querySelector('[data-drop]');
  if (fileInput) {
    fileInput.addEventListener('change', () => { uploadFiles(M, [...fileInput.files], listEl, renderUploads); fileInput.value = ''; });
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('is-over'); }));
    drop.addEventListener('drop', (e) => uploadFiles(M, [...(e.dataTransfer && e.dataTransfer.files || [])], listEl, renderUploads));
  }

  // submit
  const btn = pane.querySelector('[data-submit]');
  btn.addEventListener('click', async () => {
    if (!ro) { d.body = editor.value; d.disclosure = readDisclosure(disc); }
    const errs = validate(M, d);
    errsEl.hidden = !errs.length;
    errsEl.innerHTML = errs.map((x) => `<li>${esc(x)}</li>`).join('');
    if (errs.length) { errsEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
    const files = M.uploads.filter((u) => !detached.has(u.id)).map((u) => u.id);
    const ok = await confirmDialog(`Submit ${M.mod.code} for review with ${plural(wordCount(d.body), 'word')} and ${plural(files.length, 'file')}? This uses attempt ${M.attempts + 1} of ${M.maxAttempts}, and you cannot edit it while it is being reviewed.`,
      { title: `Submit ${M.mod.code}?`, ok: 'Submit for review' });
    if (!ok) return;
    const old = btn.innerHTML; btn.disabled = true;
    btn.innerHTML = `<span class="spinner sm"></span> Submitting...`;
    try {
      await d.flush();
      await api.rpc('submit_module', { module_id: M.id, body: d.body, disclosure: { ...d.disclosure, honesty: true }, file_ids: files });
    } catch (e) {
      btn.disabled = false; btn.innerHTML = old;
      toast(friendlySubmitError(e), 'error', 8000);
      if (/already|passed|waiting/i.test(e.message || '')) await M.reload('submit');
      return;
    }
    toast(`${M.mod.code} submitted. Your reviewer will award stars later.`, 'success');
    M.justSubmitted = true;
    await M.reload('submit');
    window.scrollTo(0, 0);
  });
}

// Database messages written for an older rule ("has passed") get a clear, current explanation.
export function friendlySubmitError(e) {
  const m = String((e && e.message) || e || '');
  if (/already passed/i.test(m)) return 'This module already has its stars, so there is nothing more to submit here. You can carry on with the next module.';
  if (/already waiting/i.test(m)) return 'You already submitted this module. Your reviewer will award stars later. You can start the next module now.';
  if (/earlier module|passed|locked/i.test(m)) return 'Submit the module before this one first. It does not need its stars yet: as soon as it is submitted, you can submit this one.';
  return m || 'Could not submit. Please try again.';
}

function shortWhy(M, el) {
  if (M.status === 'submitted') return 'You can submit again only if your reviewer asks for a revision.';
  if (M.status === 'passed') return 'Nothing more to submit here.';
  if (el.kind === 'danger') return 'Talk to your reviewer about the next step.';
  return 'Keep drafting. The button turns on as soon as the module before this one is submitted.';
}

function successPanel(M) {
  const fresh = !!M.justSubmitted; M.justSubmitted = false;
  return `<section class="card s-done ${fresh ? 'is-fresh' : ''}" role="status" data-success>
    <span class="s-done-ico">${icon('check')}</span>
    <div class="s-done-main">
      <h2>Submitted. Your reviewer will award stars later. You can start the next module now</h2>
      <p class="muted">You do not need to wait for your stars. If your reviewer asks for changes, their feedback will appear in the Feedback tab and you can revise.</p>
      <div class="s-done-actions">${nextUnlocked(M)}<button type="button" class="btn btn-ghost" data-goto="feedback">${icon('inbox')} Feedback</button></div>
    </div>
  </section>`;
}

function nextUnlocked(M) {
  const mods = (M.ov && M.ov.modules) || [];
  const idx = mods.findIndex((m) => m.id === M.id);
  const nxt = idx >= 0 ? mods.slice(idx + 1).find((m) => m.can_view && !['passed', 'submitted'].includes(m.status)) : null;
  if (!nxt) return `<a class="btn btn-primary s-continue" href="#/student">${icon('home')} <span>Back to your journey</span></a>`;
  const label = nxt.kind === 'info' ? nxt.title : `${nxt.code} · ${nxt.title}`;
  return `<a class="btn btn-primary s-continue" data-continue href="#/student/module/${encodeURIComponent(nxt.id)}">
    <span class="s-continue-text"><small>Continue to</small><span>${esc(label)}</span></span>${icon('chevron-right')}</a>`;
}

function safeName(name) {
  const n = String(name || 'file').normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').replace(/^[._]+/, '');
  return (n || 'file').slice(-80);
}

async function uploadFiles(M, files, listEl, renderUploads) {
  for (const file of files) {
    if (file.size > MAX_BYTES) { toast(`"${file.name}" is ${fmtSize(file.size)}. Files must be 10 MB or smaller.`, 'error', 6000); continue; }
    if (!file.size) { toast(`"${file.name}" is empty.`, 'error'); continue; }
    const tmp = document.createElement('div');
    tmp.className = 's-upl is-uploading';
    tmp.innerHTML = `<span class="s-upl-ico"><span class="spinner sm"></span></span><div class="s-upl-main"><span class="s-upl-name">${esc(file.name)}</span><span class="s-upl-meta">Uploading ${fmtSize(file.size)}...</span></div>`;
    const empty = listEl.querySelector('.s-upl-empty'); if (empty) empty.remove();
    listEl.prepend(tmp);
    try {
      // read the text from the ORIGINAL file, then compress for storage
      const text = await extractText(file).catch(() => '');
      tmp.querySelector('.s-upl-meta').textContent = `Compressing ${fmtSize(file.size)}...`;
      const c = await compressFile(file);
      const size = c.blob.size;
      tmp.querySelector('.s-upl-meta').textContent = c.compressed ? `Uploading ${fmtSize(size)} (was ${fmtSize(file.size)})...` : `Uploading ${fmtSize(size)}...`;
      const path = `${M.ctx.session.profile.id}/${M.id}/${crypto.randomUUID()}-${safeName(c.storedName)}`;
      await api.upload(path, c.blob);
      const name = c.name.slice(-200);
      const mime = c.mime || file.type || '';
      const r = await api.rpc('register_upload', { module_id: M.id, name, size, original_size: c.originalSize, mime, path, extracted_text: text || '' });
      M.uploads.unshift({ id: r.id, name, size, original_size: c.originalSize, mime, path, has_text: !!(text && text.trim()), created_at: new Date().toISOString() });
      toast(c.compressed && size < c.originalSize ? `Uploaded "${displayName(name)}". Compressed ${fmtSize(c.originalSize)} to ${fmtSize(size)}.` : `Uploaded "${displayName(name)}"`, 'success', 5000);
    } catch (e) {
      toast(`Could not upload "${file.name}": ${e.message}`, 'error', 6000);
    }
    tmp.remove();
    renderUploads();
    if (M.compass) M.compass.refreshFiles();
  }
}
