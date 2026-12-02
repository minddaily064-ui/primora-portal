// Research profile form: the student's idea, question, tracks and constraints (read by Compass and reviewers).
import { api } from '../../api.js';
import { esc, icon, toast, busy } from '../../ui.js';
import { TRACKS, trackLabel } from './common.js';

const FIELDS = ['broad_idea', 'current_question', 'track_primary', 'track_secondary', 'hours_per_week', 'keywords', 'constraints', 'method', 'notes'];

export async function renderResearch(main, ctx, { loadSession }) {
  // Fresh copy so the form shows the latest saved values.
  const sess = await loadSession().catch(() => ctx.session);
  if (ctx.isStale()) return;
  const r = (sess && sess.profile && sess.profile.research) || {};
  const opt = (sel, allowNone) => `${allowNone ? '<option value="">None</option>' : '<option value="">Choose a track</option>'}
    ${TRACKS.map(([k, l]) => `<option value="${esc(l)}" ${sel === k || sel === l ? "selected" : ""}>${esc(l)}</option>`).join('')}`;
  const txt = (name, label, hint, rows = 3, ph = '') => `<label class="field"><span>${label}</span>
    <textarea name="${name}" rows="${rows}" maxlength="2000" placeholder="${esc(ph)}">${esc(r[name] || '')}</textarea>${hint ? `<small>${hint}</small>` : ''}</label>`;

  main.innerHTML = `<div class="s-research">
    <a class="back" href="#/student">${icon('chevron-left')} Dashboard</a>
    <div class="page-head"><div><p class="eyebrow">My research</p><h1>Research profile</h1>
      <p class="muted">A living record of where your project is right now. Update it whenever your thinking moves.</p></div></div>
    <div class="split">
      <form class="card pad-lg s-research-form" novalidate>
        <h2 class="s-form-h">The idea</h2>
        ${txt('broad_idea', 'Broad idea', 'The area you are curious about, in a sentence or two.', 3, 'For example: how noise in school canteens affects how much students eat.')}
        ${txt('current_question', 'Current research question', 'It is fine if this is still rough. It will sharpen module by module.', 3, 'For example: Do students in louder canteens leave more food uneaten?')}
        ${txt('keywords', 'Keywords', 'Words and phrases you search with, separated by commas.', 1, 'canteen noise, food waste, adolescents')}
        <h2 class="s-form-h">Track and method</h2>
        <div class="s-form-2">
          <label class="field"><span>Primary track</span><select name="track_primary">${opt(r.track_primary)}</select></label>
          <label class="field"><span>Secondary track <em class="muted">(optional)</em></span><select name="track_secondary">${opt(r.track_secondary, true)}</select></label>
        </div>
        ${txt('method', 'Likely method', 'Survey, experiment, interviews, data analysis, archive work, building a prototype...', 2)}
        <h2 class="s-form-h">Your situation</h2>
        <div class="s-form-2">
          <label class="field"><span>Hours per week</span><input type="number" name="hours_per_week" min="0" max="60" step="0.5" value="${esc(r.hours_per_week || '')}" placeholder="6">
            <small>Realistic time you can give each week.</small></label>
        </div>
        ${txt('constraints', 'Constraints', 'Equipment, money, travel, permissions, school timetable, safety limits.', 3)}
        ${txt('notes', 'Notes', 'Anything else your reviewer should know.', 3)}
        <div class="s-form-foot">
          <span class="small muted" data-status>${r.broad_idea || r.current_question ? 'Saved profile loaded' : 'Not saved yet'}</span>
          <button type="submit" class="btn btn-primary">${icon('check')} Save research profile</button>
        </div>
      </form>
      <aside class="stack sticky">
        <div class="card pad s-why">
          <span class="s-why-ico">${icon('compass')}</span>
          <h3>Who reads this</h3>
          <p class="small"><strong>Compass</strong> reads your profile before every answer, so its questions and search ideas fit your actual project.</p>
          <p class="small"><strong>Your reviewer</strong> sees it next to every submission, so feedback can build on where you are heading.</p>
        </div>
        <div class="card pad s-snapshot-mini" data-mini>${mini(r)}</div>
      </aside>
    </div>
  </div>`;

  const form = main.querySelector('form');
  const status = main.querySelector('[data-status]');
  form.addEventListener('input', () => { status.textContent = 'Unsaved changes'; status.classList.add('is-dirty'); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const p = {};
    FIELDS.forEach((k) => { const el = form.elements[k]; if (el) p[k] = String(el.value || '').trim(); });
    if (p.track_secondary && p.track_secondary === p.track_primary) { toast('Pick a different secondary track, or choose None.', 'error'); return; }
    try {
      const res = await busy(btn, () => api.rpc('update_research_profile', p));
      if (ctx.session && ctx.session.profile) ctx.session.profile.research = res.research;
      status.textContent = 'Saved just now'; status.classList.remove('is-dirty');
      main.querySelector('[data-mini]').innerHTML = mini(res.research || p);
      toast('Research profile saved', 'success');
    } catch { /* toast shown by busy */ }
  });
}

function mini(r) {
  return `<p class="eyebrow">At a glance</p>
    <p class="s-snap-lbl">Question</p><p class="s-snap-val s-snap-q">${r.current_question ? esc(r.current_question) : '<span class="muted">Not written yet</span>'}</p>
    <p class="s-snap-lbl">Tracks</p><div class="row">${r.track_primary ? `<span class="badge badge-brand">${esc(trackLabel(r.track_primary))}</span>` : '<span class="muted small">None chosen</span>'}
      ${r.track_secondary ? `<span class="badge badge-neutral">${esc(trackLabel(r.track_secondary))}</span>` : ''}</div>
    ${r.hours_per_week ? `<p class="s-snap-lbl">Time</p><p class="s-snap-val">${esc(r.hours_per_week)} hours a week</p>` : ''}`;
}
