// #/admin/curriculum/module/:id and #/admin/curriculum/new/:tierId : full-page module editor.
import { api } from '../../api.js';
import { esc, icon, busy, toast, confirmDialog, modal, enhanceContent, debounce, emptyState } from '../../ui.js';
import { kindBadge, segmented, wireSegmented, KIND_LABEL } from './common.js';
import { mdToHtml, htmlToMd } from './markdown.js';
import { UP, DOWN } from './curriculum.js';
import { mountReader } from '../../reader.js';

const KNOWN = {
  overview: ['Overview', 'all'], why: ['Why this module exists', 'all'], outcomes: ['Learning outcomes', 'all'], lesson: ['Core lesson', 'all'],
  example: ['Worked example', 'all'], activities: ['Step-by-step activities', 'all'], tracks: ['Track adaptations', 'all'],
  copilot: ['How Compass helps in this module', 'all'], resources: ['Resources', 'all'], deliverable: ['Deliverable and submission', 'all'],
  quality_gate: ['How stars are awarded', 'all'], gate_rubric: ['Gate rubric', 'all'], reviewer_notes: ['Reviewer notes', 'staff'],
  question_bank: ['Oral defense question bank', 'staff'],
};
const DEFAULT_LEVELS = { module: ['Not yet (0)', 'Meets (1 star)', 'Strong (2 stars)', 'Exceptional (3 stars)'], gate: ['Not yet', 'Meets', 'Strong', 'Exceptional'] };
const MD_HELP = '**bold**  *italic*  [link](https://...)  # Heading  - list  1. list  > quote  `code`  | a | b | table';

let leaveGuard = null;

export async function renderModuleEditor(main, ctx, { go }) {
  const isNew = !ctx.params.id;
  let m;
  let cur;
  if (isNew) {
    cur = await api.rpc('list_curriculum', { tier_id: ctx.params.tierId });
    const tier = cur.tiers.find((t) => t.id === ctx.params.tierId);
    if (!tier) { main.innerHTML = emptyState('Tier not found', 'It may have been deleted.', 'layers'); return; }
    const mods = cur.modules.filter((x) => x.tier_id === tier.id);
    m = { tier_id: tier.id, code: '', title: '', kind: 'module', arc: '', summary: '', stars_available: 3, is_active: true,
      position: mods.reduce((mx, x) => Math.max(mx, x.position), -1) + 1, meta: [], sections: [],
      rubric: { levels: DEFAULT_LEVELS.module.slice(), criteria: [] } };
  } else {
    const [mod, c] = await Promise.all([api.rpc('admin_get_module', { id: ctx.params.id }), api.rpc('list_curriculum')]);
    cur = c;
    if (!mod) { main.innerHTML = emptyState('Module not found', 'It may have been deleted.', 'book') + '<p class="center"><a href="#/admin/curriculum">Back to curriculum</a></p>'; return; }
    m = mod;
  }
  if (ctx.isStale()) return;
  const tier = cur.tiers.find((t) => t.id === m.tier_id) || { id: m.tier_id, name: m.tier_id };
  m.meta = Array.isArray(m.meta) ? m.meta : [];
  m.rubric = m.rubric && typeof m.rubric === 'object' ? m.rubric : { criteria: [] };
  if (!Array.isArray(m.rubric.levels) || m.rubric.levels.length !== 4) m.rubric.levels = (DEFAULT_LEVELS[m.kind] || DEFAULT_LEVELS.module).slice();
  m.rubric.criteria = (m.rubric.criteria || []).map((c) => ({ name: c.name || '', levels: [0, 1, 2, 3].map((k) => (c.levels || [])[k] || '') }));
  m.sections = (m.sections || []).map((s) => ({ key: s.key || '', title: s.title || '', audience: s.audience === 'staff' ? 'staff' : 'all',
    html: s.html || '', md: s.md, _mode: typeof s.md === 'string' ? 'md' : 'html', _src: typeof s.md === 'string' ? s.md : (s.html || ''), _open: false }));
  if (isNew) m.sections.push(newSection(m.sections, true));

  let dirty = false;
  const setDirty = (v = true) => { dirty = v; const b = main.querySelector('[data-dirty]'); if (b) b.hidden = !dirty; };

  main.innerHTML = `
    <div class="adm-editor">
      <div class="adm-savebar">
        <a class="back adm-m0" href="#/admin/curriculum?tier=${encodeURIComponent(m.tier_id)}">${icon('chevron-left')} ${esc(tier.name)}</a>
        <div class="adm-savebar-title"><strong data-head-title>${esc(isNew ? 'New module' : `${m.code} · ${m.title}`)}</strong>
          <span class="adm-dirty" data-dirty hidden>Unsaved changes</span></div>
        <div class="row adm-savebar-actions">
          <button class="btn btn-ghost btn-sm" data-preview>${icon('eye')} Preview as student</button>
          <button class="btn btn-primary btn-sm" data-save>${icon('check')} ${isNew ? 'Create module' : 'Save'}</button>
        </div>
      </div>
      <div class="adm-editor-grid">
        <nav class="adm-outline" aria-label="Editor sections">
          <a href="#ed-details" data-jump>Details</a><a href="#ed-meta" data-jump>Header rows <span data-n-meta></span></a>
          <a href="#ed-sections" data-jump>Sections <span data-n-sec></span></a><a href="#ed-rubric" data-jump data-rubric-link>Rubric <span data-n-crit></span></a>
          <p class="small muted">Tip: press Ctrl+S to save.</p>
        </nav>
        <div class="adm-editor-main">
          <section class="card adm-ed-card" id="ed-details">
            <div class="card-head"><h3>Details</h3>${isNew ? '' : `<span class="muted small adm-mono">${esc(m.id)}</span>`}</div>
            <div class="card-body">
              <div class="field"><span>Kind</span>${segmented('kind', [['module', 'Module (stars)'], ['gate', 'Star Gate'], ['info', 'Info page']], m.kind)}
                <small data-kind-help></small></div>
              <div class="adm-form-grid adm-grid-3">
                <label class="field"><span>Code</span><input data-f="code" class="adm-mono" value="${esc(m.code)}" placeholder="C1, GATE1, WELCOME" ${isNew ? '' : ''}></label>
                <label class="field adm-span-2"><span>Title</span><input data-f="title" value="${esc(m.title)}" placeholder="The Research Profile and Idea Audit"></label>
                <label class="field"><span>Arc</span><input data-f="arc" value="${esc(m.arc || '')}" placeholder="Arc I: Map the Sky"></label>
                <label class="field" data-stars-field><span>Stars available</span><input data-f="stars_available" type="number" min="1" max="5" step="1" value="${esc(m.stars_available || 3)}"></label>
                <label class="field"><span>Position</span><input data-f="position" type="number" min="0" step="1" value="${esc(m.position)}"></label>
              </div>
              <label class="field"><span>Summary</span><textarea data-f="summary" rows="2" placeholder="One or two sentences students see on their dashboard">${esc(m.summary || '')}</textarea></label>
              <label class="check adm-m0"><input type="checkbox" data-f="is_active" ${m.is_active ? 'checked' : ''}><span><strong>Visible to students</strong> <span class="muted small">Hidden modules are skipped in the student's path.</span></span></label>
            </div>
          </section>

          <section class="card adm-ed-card" id="ed-meta">
            <div class="card-head"><div><h3>Header rows</h3><p class="muted small adm-m0">Short facts shown at the top of the module, such as Time, Prerequisites and Deliverable.</p></div>
              <button class="btn btn-ghost btn-sm" data-add-meta>${icon('plus')} Add row</button></div>
            <div class="card-body" data-meta></div>
          </section>

          <section class="adm-ed-block" id="ed-sections">
            <div class="row between adm-section-head"><div><h2 class="adm-m0">Sections</h2><p class="muted small adm-m0">Shown to students in this order. Staff-only sections are hidden from students.</p></div>
              <div class="row"><button class="btn btn-ghost btn-sm" data-expand>Expand all</button><button class="btn btn-primary btn-sm" data-add-sec>${icon('plus')} Add section</button></div></div>
            <div data-sections></div>
          </section>

          <section class="card adm-ed-card" id="ed-rubric">
            <div class="card-head"><div><h3>Rubric</h3><p class="muted small adm-m0">Reviewers score each criterion at one of four levels.</p></div>
              <button class="btn btn-ghost btn-sm" data-add-crit>${icon('plus')} Add criterion</button></div>
            <div class="card-body" data-rubric></div>
          </section>
          <div class="adm-editor-foot"><button class="btn btn-primary" data-save>${icon('check')} ${isNew ? 'Create module' : 'Save module'}</button></div>
        </div>
      </div>
    </div>`;
  wireSegmented(main);

  // ---------- details ----------
  const kindHelp = () => {
    const help = { module: 'Students submit work and earn 0 to the stars available.', gate: 'Students pass, pass with conditions or get "not yet". No stars.', info: 'Reading only, no submission and no rubric.' };
    main.querySelector('[data-kind-help]').textContent = help[m.kind];
    main.querySelector('[data-stars-field]').hidden = m.kind !== 'module';
    main.querySelector('#ed-rubric').hidden = m.kind === 'info';
    main.querySelector('[data-rubric-link]').hidden = m.kind === 'info';
  };
  kindHelp();
  main.querySelector('#ed-details').addEventListener('input', (e) => {
    const f = e.target.dataset.f;
    if (e.target.name === 'kind') {
      const was = m.kind; m.kind = e.target.value;
      const defaultsOf = (k) => JSON.stringify(DEFAULT_LEVELS[k] || DEFAULT_LEVELS.module);
      if (m.kind !== 'info' && JSON.stringify(m.rubric.levels) === defaultsOf(was)) { m.rubric.levels = (DEFAULT_LEVELS[m.kind]).slice(); drawRubric(); }
      kindHelp(); setDirty(); return;
    }
    if (!f) return;
    if (f === 'is_active') m.is_active = e.target.checked;
    else if (f === 'stars_available' || f === 'position') m[f] = parseInt(e.target.value, 10);
    else m[f] = e.target.value;
    if (f === 'code' || f === 'title') main.querySelector('[data-head-title]').textContent = `${m.code || 'New'} · ${m.title || 'Untitled module'}`;
    setDirty();
  });

  // ---------- header rows ----------
  const drawMeta = () => {
    main.querySelector('[data-n-meta]').textContent = m.meta.length || '';
    main.querySelector('[data-meta]').innerHTML = m.meta.length ? `<div class="adm-meta-list">${m.meta.map((r, i) => `
      <div class="adm-meta-row" data-i="${i}">
        <input data-mf="label" value="${esc(r.label)}" placeholder="Label, e.g. Time" aria-label="Row ${i + 1} label">
        <input data-mf="value" value="${esc(r.value)}" placeholder="Value, e.g. About 5 hours over 1 week" aria-label="Row ${i + 1} value">
        <div class="adm-row-tools">
          <button class="icon-btn sm" data-mup ${i === 0 ? 'disabled' : ''} aria-label="Move up">${UP}</button>
          <button class="icon-btn sm" data-mdown ${i === m.meta.length - 1 ? 'disabled' : ''} aria-label="Move down">${DOWN}</button>
          <button class="icon-btn sm adm-del" data-mdel aria-label="Remove row">${icon('trash')}</button></div>
      </div>`).join('')}</div>` : '<p class="muted small adm-m0">No header rows yet.</p>';
  };
  drawMeta();
  const metaHost = main.querySelector('[data-meta]');
  metaHost.addEventListener('input', (e) => {
    const row = e.target.closest('[data-i]'); if (!row || !e.target.dataset.mf) return;
    m.meta[Number(row.dataset.i)][e.target.dataset.mf] = e.target.value; setDirty();
  });
  metaHost.addEventListener('click', (e) => {
    const row = e.target.closest('[data-i]'); if (!row) return; const i = Number(row.dataset.i);
    if (e.target.closest('[data-mup]')) swap(m.meta, i, i - 1);
    else if (e.target.closest('[data-mdown]')) swap(m.meta, i, i + 1);
    else if (e.target.closest('[data-mdel]')) m.meta.splice(i, 1);
    else return;
    setDirty(); drawMeta();
  });
  main.querySelector('[data-add-meta]').onclick = () => {
    m.meta.push({ label: '', value: '' }); setDirty(); drawMeta();
    const ins = metaHost.querySelectorAll('[data-mf=label]'); ins[ins.length - 1].focus();
  };

  // ---------- sections ----------
  const secHost = main.querySelector('[data-sections]');
  const previewOf = (s) => (s._mode === 'md' ? mdToHtml(s._src) : s._src);
  const sectionCard = (s, i) => `
    <article class="card adm-sec ${s._open ? 'open' : ''} ${s.audience === 'staff' ? 'staff' : ''}" data-i="${i}">
      <header class="adm-sec-head">
        <button class="adm-sec-toggle" data-toggle aria-expanded="${s._open}">
          <span class="adm-sec-num">${i + 1}</span>
          <span class="adm-sec-title">${esc(s.title || 'Untitled section')}</span>
          <span class="adm-mono adm-sec-key">${esc(s.key || 'no-key')}</span>
          ${s.audience === 'staff' ? '<span class="badge badge-warn">Staff only</span>' : ''}
          <span class="badge badge-neutral adm-sec-mode">${s._mode === 'md' ? 'Markdown' : 'HTML'}</span>
        </button>
        <div class="adm-row-tools">
          <button class="icon-btn sm" data-sup ${i === 0 ? 'disabled' : ''} aria-label="Move section up">${UP}</button>
          <button class="icon-btn sm" data-sdown ${i === m.sections.length - 1 ? 'disabled' : ''} aria-label="Move section down">${DOWN}</button>
          <button class="icon-btn sm adm-del" data-sdel aria-label="Delete section">${icon('trash')}</button>
        </div>
      </header>
      ${s._open ? `<div class="adm-sec-body">
        <div class="adm-form-grid adm-grid-3">
          <label class="field"><span>Key</span><input data-sf="key" class="adm-mono" list="adm-sec-keys" value="${esc(s.key)}" placeholder="lesson"></label>
          <label class="field"><span>Title</span><input data-sf="title" value="${esc(s.title)}" placeholder="Core lesson"></label>
          <label class="field"><span>Audience</span><select data-sf="audience"><option value="all" ${s.audience === 'all' ? 'selected' : ''}>Everyone</option><option value="staff" ${s.audience === 'staff' ? 'selected' : ''}>Staff only</option></select></label>
        </div>
        <div class="row between adm-sec-modebar">
          ${segmented(`mode-${i}`, [['md', 'Write in Markdown'], ['html', 'Edit as HTML']], s._mode)}
          <span class="muted small adm-md-help">${s._mode === 'md' ? esc(MD_HELP) : 'Raw HTML, saved exactly as written.'}</span>
        </div>
        <div class="adm-split-editor">
          <label class="adm-src"><span class="sr-only">Content</span><textarea data-sf="src" spellcheck="${s._mode === 'md'}" class="${s._mode === 'html' ? 'adm-mono' : ''}" rows="14" placeholder="${s._mode === 'md' ? 'Write the section in Markdown...' : '<p>...</p>'}">${esc(s._src)}</textarea></label>
          <div class="adm-preview"><div class="adm-preview-label">Preview</div><div class="prose" data-prev>${previewOf(s)}</div></div>
        </div>
      </div>` : ''}
    </article>`;
  const drawSections = () => {
    main.querySelector('[data-n-sec]').textContent = m.sections.length || '';
    secHost.innerHTML = (m.sections.length ? m.sections.map(sectionCard).join('') : `<div class="card">${emptyState('No sections yet', 'Add the first section of content.', 'book')}</div>`)
      + `<datalist id="adm-sec-keys">${Object.keys(KNOWN).map((k) => `<option value="${k}">${esc(KNOWN[k][0])}</option>`).join('')}</datalist>`;
    wireSegmented(secHost);
    secHost.querySelectorAll('[data-prev]').forEach((p) => enhanceContent(p));
    main.querySelector('[data-expand]').textContent = m.sections.every((s) => s._open) && m.sections.length ? 'Collapse all' : 'Expand all';
  };
  drawSections();
  const refreshPreview = debounce((card, s) => { const p = card.querySelector('[data-prev]'); if (p) { p.innerHTML = previewOf(s); enhanceContent(p); } }, 160);
  secHost.addEventListener('input', (e) => {
    const card = e.target.closest('.adm-sec'); if (!card) return;
    const s = m.sections[Number(card.dataset.i)];
    const f = e.target.dataset.sf;
    if (f === 'src') { s._src = e.target.value; refreshPreview(card, s); }
    else if (f === 'key') {
      s.key = e.target.value.trim();
      const k = KNOWN[s.key];
      if (k && (!s.title.trim() || Object.values(KNOWN).some((v) => v[0] === s.title))) { s.title = k[0]; card.querySelector('.adm-sec-title').textContent = k[0]; card.querySelector('[data-sf=title]').value = k[0]; }
      if (k) { s.audience = k[1]; card.querySelector('[data-sf=audience]').value = k[1]; }
      card.querySelector('.adm-sec-key').textContent = s.key || 'no-key';
    } else if (f === 'title') { s.title = e.target.value; card.querySelector('.adm-sec-title').textContent = s.title || 'Untitled section'; }
    else if (f === 'audience') { s.audience = e.target.value; card.classList.toggle('staff', s.audience === 'staff'); }
    setDirty();
  });
  secHost.addEventListener('change', async (e) => {
    if (!e.target.name || !e.target.name.startsWith('mode-')) return;
    const card = e.target.closest('.adm-sec'); const s = m.sections[Number(card.dataset.i)];
    const want = e.target.value;
    if (want === s._mode) return;
    if (want === 'html') { s._src = mdToHtml(s._src); s._mode = 'html'; }
    else {
      const html = s._src;
      if (typeof s.md === 'string' && mdToHtml(s.md) === html) s._src = s.md;
      else if (html.trim()) {
        const ok = await confirmDialog('The HTML will be converted to Markdown. Simple formatting (headings, lists, links, tables) carries over; special layout or classes may be lost. Check the preview before saving.', { title: 'Switch to Markdown?', ok: 'Convert' });
        if (!ok) { drawSections(); return; }
        s._src = htmlToMd(html);
      }
      s._mode = 'md';
    }
    setDirty(); drawSections();
    const ta = secHost.querySelector(`.adm-sec[data-i="${card.dataset.i}"] textarea`); if (ta) ta.focus();
  });
  secHost.addEventListener('click', async (e) => {
    const card = e.target.closest('.adm-sec'); if (!card) return;
    const i = Number(card.dataset.i); const s = m.sections[i];
    if (e.target.closest('[data-toggle]')) { s._open = !s._open; drawSections(); return; }
    if (e.target.closest('[data-sup]')) { swap(m.sections, i, i - 1); setDirty(); drawSections(); return; }
    if (e.target.closest('[data-sdown]')) { swap(m.sections, i, i + 1); setDirty(); drawSections(); return; }
    if (e.target.closest('[data-sdel]')) {
      if (s._src.trim() && !(await confirmDialog(`Delete the section "${s.title || s.key}"? Its content is removed when you save.`, { title: 'Delete section?', ok: 'Delete', danger: true }))) return;
      m.sections.splice(i, 1); setDirty(); drawSections();
    }
  });
  main.querySelector('[data-add-sec]').onclick = () => {
    m.sections.push(newSection(m.sections)); setDirty(); drawSections();
    const last = secHost.querySelector('.adm-sec:last-of-type');
    if (last) { last.scrollIntoView({ behavior: 'smooth', block: 'center' }); const k = last.querySelector('[data-sf=key]'); if (k) k.focus({ preventScroll: true }); }
  };
  main.querySelector('[data-expand]').onclick = () => {
    const open = !m.sections.every((s) => s._open); m.sections.forEach((s) => { s._open = open; }); drawSections();
  };

  // ---------- rubric ----------
  const rubHost = main.querySelector('[data-rubric]');
  const drawRubric = () => {
    const r = m.rubric;
    main.querySelector('[data-n-crit]').textContent = r.criteria.length || '';
    rubHost.innerHTML = `
      <div class="adm-levels"><span class="adm-levels-label">Level labels</span>
        ${r.levels.map((l, k) => `<input data-level="${k}" value="${esc(l)}" aria-label="Level ${k + 1} label" placeholder="Level ${k + 1}">`).join('')}</div>
      ${r.criteria.length ? r.criteria.map((c, i) => `
        <div class="adm-crit" data-i="${i}">
          <div class="adm-crit-head"><span class="adm-sec-num">${i + 1}</span>
            <input data-cname value="${esc(c.name)}" placeholder="Criterion name, e.g. Idea Audit depth" aria-label="Criterion ${i + 1} name">
            <div class="adm-row-tools">
              <button class="icon-btn sm" data-cup ${i === 0 ? 'disabled' : ''} aria-label="Move criterion up">${UP}</button>
              <button class="icon-btn sm" data-cdown ${i === r.criteria.length - 1 ? 'disabled' : ''} aria-label="Move criterion down">${DOWN}</button>
              <button class="icon-btn sm adm-del" data-cdel aria-label="Delete criterion">${icon('trash')}</button></div></div>
          <div class="adm-crit-levels">${c.levels.map((d, k) => `<label><span>${esc(r.levels[k] || `Level ${k + 1}`)}</span>
            <textarea data-clevel="${k}" rows="3" placeholder="What this level looks like">${esc(d)}</textarea></label>`).join('')}</div>
        </div>`).join('') : '<p class="muted small adm-m0">No criteria yet. Add at least one so reviewers can score submissions.</p>'}`;
  };
  drawRubric();
  rubHost.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.level !== undefined) {
      m.rubric.levels[Number(t.dataset.level)] = t.value;
      rubHost.querySelectorAll(`.adm-crit-levels label:nth-child(${Number(t.dataset.level) + 1}) > span`).forEach((sp) => { sp.textContent = t.value || `Level ${Number(t.dataset.level) + 1}`; });
    } else {
      const c = m.rubric.criteria[Number(t.closest('[data-i]').dataset.i)];
      if (t.dataset.cname !== undefined) c.name = t.value; else if (t.dataset.clevel !== undefined) c.levels[Number(t.dataset.clevel)] = t.value;
    }
    setDirty();
  });
  rubHost.addEventListener('click', async (e) => {
    const box = e.target.closest('.adm-crit'); if (!box) return; const i = Number(box.dataset.i);
    if (e.target.closest('[data-cup]')) swap(m.rubric.criteria, i, i - 1);
    else if (e.target.closest('[data-cdown]')) swap(m.rubric.criteria, i, i + 1);
    else if (e.target.closest('[data-cdel]')) {
      const c = m.rubric.criteria[i];
      if ((c.name || c.levels.some(Boolean)) && !(await confirmDialog(`Delete the criterion "${c.name || 'untitled'}"?`, { title: 'Delete criterion?', ok: 'Delete', danger: true }))) return;
      m.rubric.criteria.splice(i, 1);
    } else return;
    setDirty(); drawRubric();
  });
  main.querySelector('[data-add-crit]').onclick = () => {
    m.rubric.criteria.push({ name: '', levels: ['', '', '', ''] }); setDirty(); drawRubric();
    const ins = rubHost.querySelectorAll('[data-cname]'); ins[ins.length - 1].focus();
  };

  // ---------- outline jump links ----------
  main.querySelector('.adm-outline').addEventListener('click', (e) => {
    const a = e.target.closest('[data-jump]'); if (!a) return;
    e.preventDefault(); main.querySelector(a.getAttribute('href')).scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // ---------- save ----------
  const validate = () => {
    if (!m.code || !m.code.trim()) return 'Enter a code, for example C7 or GATE2.';
    if (!/^[A-Za-z0-9_-]+$/.test(m.code.trim())) return 'The code can only use letters, numbers, dash and underscore.';
    if (!m.title || !m.title.trim()) return 'Enter a title.';
    if (m.kind === 'module' && !(m.stars_available >= 1 && m.stars_available <= 5)) return 'Stars available must be between 1 and 5.';
    const keys = new Set();
    for (const [i, s] of m.sections.entries()) {
      if (!/^[a-z0-9_]+$/.test(s.key || '')) return `Section ${i + 1}: the key must be lowercase letters, numbers or underscores (for example lesson).`;
      if (keys.has(s.key)) return `Section ${i + 1}: the key "${s.key}" is used twice.`;
      keys.add(s.key);
      if (!s.title.trim()) return `Section ${i + 1}: add a title.`;
    }
    if (m.kind !== 'info') {
      for (const [i, c] of m.rubric.criteria.entries()) if (!c.name.trim()) return `Rubric criterion ${i + 1} needs a name.`;
    }
    return null;
  };
  const payload = () => ({
    ...(isNew ? {} : { id: m.id }),
    tier_id: m.tier_id, code: m.code.trim(), title: m.title.trim(), kind: m.kind, arc: (m.arc || '').trim(), summary: (m.summary || '').trim(),
    stars_available: m.kind === 'module' ? m.stars_available : 0, is_active: !!m.is_active, position: Number.isFinite(m.position) ? m.position : 0,
    meta: m.meta.filter((r) => r.label.trim() || r.value.trim()).map((r) => ({ label: r.label.trim(), value: r.value.trim() })),
    sections: m.sections.map((s) => {
      const out = { key: s.key, title: s.title.trim(), audience: s.audience, html: s._mode === 'md' ? mdToHtml(s._src) : s._src };
      if (s._mode === 'md') out.md = s._src;
      return out;
    }),
    rubric: m.kind === 'info' ? { criteria: [] } : { levels: m.rubric.levels.map((l) => l.trim()), criteria: m.rubric.criteria.map((c) => ({ name: c.name.trim(), levels: c.levels.map((d) => d.trim()) })) },
  });
  const save = async (btn) => {
    const problem = validate();
    if (problem) { toast(problem, 'error', 6000); return; }
    if (isNew && cur.modules.some((x) => x.tier_id === m.tier_id && x.code.toLowerCase() === m.code.trim().toLowerCase())) {
      toast(`This tier already has a module with code ${m.code}. Choose another code.`, 'error', 6000); return;
    }
    const buttons = main.querySelectorAll('[data-save]');
    try {
      const r = await busy(btn, () => api.rpc('admin_upsert_module', payload()));
      buttons.forEach((b) => { b.disabled = false; });
      setDirty(false);
      toast(isNew ? `${m.code} created` : `${m.code} saved`, 'success');
      if (isNew) go(`#/admin/curriculum/module/${encodeURIComponent(r.id)}`);
      else m.sections.forEach((s) => { s.html = s._mode === 'md' ? mdToHtml(s._src) : s._src; s.md = s._mode === 'md' ? s._src : undefined; });
    } catch { /* toast shown by busy */ }
  };
  main.querySelectorAll('[data-save]').forEach((b) => { b.onclick = () => save(b); });
  main.querySelector('[data-preview]').onclick = () => previewModal(m, tier, previewOf);
  const onKey = (e) => {
    if (!document.body.contains(main.querySelector('.adm-editor'))) { document.removeEventListener('keydown', onKey); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(main.querySelector('.adm-savebar [data-save]')); }
  };
  document.addEventListener('keydown', onKey);

  // ---------- leaving with unsaved changes ----------
  if (leaveGuard) { document.removeEventListener('click', leaveGuard[0], true); window.removeEventListener('beforeunload', leaveGuard[1]); }
  const editorEl = main.querySelector('.adm-editor');
  const onLeaveClick = async (e) => {
    if (!document.body.contains(editorEl)) { document.removeEventListener('click', onLeaveClick, true); window.removeEventListener('beforeunload', onUnload); return; }
    const a = e.target.closest('a[href^="#/"]');
    if (!a || !dirty || a.target === '_blank' || a.closest('.prose')) return;
    e.preventDefault(); e.stopPropagation();
    if (await confirmDialog('You have unsaved changes in this module. Leave without saving?', { title: 'Discard changes?', ok: 'Leave without saving', danger: true })) {
      dirty = false; location.hash = a.getAttribute('href');
    }
  };
  const onUnload = (e) => { if (dirty && document.body.contains(editorEl)) { e.preventDefault(); e.returnValue = ''; } };
  document.addEventListener('click', onLeaveClick, true);
  window.addEventListener('beforeunload', onUnload);
  leaveGuard = [onLeaveClick, onUnload];

  if (ctx.query.preview) previewModal(m, tier, previewOf);
}

function newSection(existing, open = true) {
  const used = new Set(existing.map((s) => s.key));
  const key = ['why', 'outcomes', 'lesson', 'activities', 'deliverable'].find((k) => !used.has(k)) || '';
  return { key, title: key ? KNOWN[key][0] : '', audience: 'all', html: '', _mode: 'md', _src: '', _open: open };
}
function swap(arr, i, j) { if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; }

// Renders the module the way a student sees it (sections for "all" only), from the current unsaved state.
function previewModal(m, tier, previewOf) {
  const secs = (staff) => m.sections.filter((s) => staff || s.audience !== 'staff');
  const draw = (staff) => `
    <div class="adm-pv">
      <div class="adm-pv-hero">
        <div class="row"><span class="adm-code light">${esc(m.code || '?')}</span>${kindBadge(m.kind)}<span class="adm-pv-tier">${esc(tier.name)}${m.arc ? ` · ${esc(m.arc)}` : ''}</span></div>
        <h2>${esc(m.title || 'Untitled module')}</h2>
        ${m.summary ? `<p>${esc(m.summary)}</p>` : ''}
        ${m.kind === 'module' ? `<div class="adm-pv-stars">${'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>'.repeat(m.stars_available || 0)} up to ${esc(m.stars_available)} stars</div>` : ''}
      </div>
      ${m.meta.filter((r) => r.label || r.value).length ? `<dl class="adm-pv-meta">${m.meta.filter((r) => r.label || r.value).map((r) => `<div><dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`).join('')}</dl>` : ''}
      ${secs(staff).length ? `<nav class="adm-pv-toc">${secs(staff).map((s, i) => `<a href="#" data-goto="${i}">${esc(s.title || s.key)}</a>`).join('')}</nav>` : ''}
      ${secs(staff).map((s, i) => `<section class="adm-pv-sec ${s.audience === 'staff' ? 'staff' : ''}" data-sec="${i}">
        <h3>${esc(s.title || s.key)}${s.audience === 'staff' ? ' <span class="badge badge-warn">Staff only</span>' : ''}</h3>
        <div data-pvr="${i}"></div></section>`).join('') || emptyState('No sections', 'This module has no student-visible sections yet.', 'book')}
      ${m.kind === 'info' ? '' : `<div class="notice info adm-pv-submit">${icon('upload')}<div><strong>Submission area</strong><br>Students write and submit their ${m.kind === 'gate' ? 'Gate Packet' : 'deliverable'} here.</div></div>`}
    </div>`;
  const md = modal({
    title: `Student preview: ${m.code || 'new module'}`, wide: true,
    body: `<div class="row between adm-pv-bar"><span class="muted small">${icon('eye')} Unsaved changes are included.</span>
      <label class="check adm-m0"><input type="checkbox" data-staff> <span>Show staff-only sections</span></label></div><div data-pv>${draw(false)}</div>`,
    actions: [{ label: 'Close preview', kind: 'primary' }],
  });
  md.el.classList.add('adm-preview-modal');
  const host = md.el.querySelector('[data-pv]');
  const mountAll = (staff) => {
    const list = secs(staff);
    host.querySelectorAll('[data-pvr]').forEach((el) => mountReader(el, previewOf(list[Number(el.dataset.pvr)]), { compact: true }));
  };
  mountAll(false);
  md.el.querySelector('[data-staff]').addEventListener('change', (e) => { host.innerHTML = draw(e.target.checked); mountAll(e.target.checked); });
  host.addEventListener('click', (e) => {
    const a = e.target.closest('[data-goto]'); if (!a) return; e.preventDefault();
    const s = host.querySelector(`[data-sec="${a.dataset.goto}"]`); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

export { KIND_LABEL };
