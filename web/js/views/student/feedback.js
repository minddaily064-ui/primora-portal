// Feedback panel: every submission version with its reviews; load an old version back into the editor.
import { esc, icon, md, stars, statusBadge, fmtDateTime, emptyState, confirmDialog, toast } from '../../ui.js';
import { decisionBadge, wordCount, plural } from './common.js';

const SUB_STATUS = { submitted: 'submitted', returned: 'returned', passed: 'passed' };
const TOOL_USE = { ignored: 'Ignored the output', changed: 'Used it as a starting point and changed it', as_is: 'Used it nearly as is' };

export function renderFeedback(pane, M) {
  const subs = M.data.submissions || [];
  if (!subs.length) {
    pane.innerHTML = `<div class="card s-fb-empty">${emptyState('No feedback yet',
      'When you submit this module, each version you send and your reviewer\'s feedback will appear here.', 'inbox')}
      <div class="center"><button type="button" class="btn btn-primary" data-goto="submit">${icon('upload')} Go to Submit</button></div></div>`;
    pane.querySelector('[data-goto]').onclick = () => M.show('submit');
    return;
  }
  const levels = (M.mod.rubric && M.mod.rubric.levels) || [];
  const canLoad = !['submitted', 'passed', 'locked_out'].includes(M.status);
  pane.innerHTML = `<div class="s-fb">
    <div class="s-fb-head"><div><p class="eyebrow">Feedback</p><h2>Your versions and reviews</h2></div>
      <p class="small muted">${plural(subs.length, 'version')} submitted. Newest first.</p></div>
    <ol class="s-fb-list">
      ${subs.map((s, i) => `<li class="card s-fb-item ${i === 0 ? 'is-latest' : ''}">
        <div class="s-fb-ver">
          <span class="s-fb-vnum">v${s.version}</span>
          <div class="s-fb-vmeta"><strong>Version ${s.version}${i === 0 ? ' <span class="badge badge-brand">Latest</span>' : ''}</strong>
            <span class="small muted">Submitted ${esc(fmtDateTime(s.created_at))} · ${plural(wordCount(s.body), 'word')}${(s.file_ids || []).length ? ` · ${plural(s.file_ids.length, 'file')}` : ''}</span></div>
          ${s.status === 'returned' && (s.reviews || []).some((r) => r.decision === 'conditional') ? '<span class="badge badge-warn">One fix needed</span>' : statusBadge(SUB_STATUS[s.status] || s.status)}
        </div>
        ${(s.reviews || []).length ? (s.reviews || []).map((r) => `<div class="s-review">
          <div class="s-review-head">
            ${decisionBadge(r.decision)}
            ${M.mod.kind === 'module' && r.decision === 'pass' ? `<span class="s-review-stars">${stars(r.stars || 0, M.mod.stars_available || 3)} <span>${r.stars} of ${M.mod.stars_available} stars</span></span>` : ''}
            <span class="s-review-by">${icon('user')} ${esc(r.reviewer || 'Your reviewer')} · ${esc(fmtDateTime(r.created_at))}</span>
          </div>
          <div class="s-review-body prose">${md(r.feedback)}</div>
          ${scoresTable(r.scores, levels)}
        </div>`).join('') : `<div class="s-review s-review-wait">${icon('clock')} Waiting for your reviewer. Most reviews arrive within a few days.</div>`}
        <details class="s-fb-text">
          <summary>${icon('file')} Show what you submitted</summary>
          <div class="s-fb-body">${esc(s.body)}</div>
          ${disclosureSummary(s.disclosure)}
          <div class="row">
            <button type="button" class="btn btn-ghost btn-sm" data-load="${esc(s.id)}" ${canLoad ? '' : 'disabled'}
              title="${canLoad ? 'Replace your current draft with this version' : 'You can load a version when the module is open for revision'}">${icon('edit')} Load this version into the editor</button>
          </div>
        </details>
      </li>`).join('')}
    </ol>
  </div>`;

  pane.querySelectorAll('[data-load]').forEach((b) => b.addEventListener('click', async () => {
    const s = subs.find((x) => x.id === b.dataset.load);
    if (!s) return;
    const cur = (M.draft.body || '').trim();
    if (cur && cur !== s.body.trim()) {
      const ok = await confirmDialog(`Replace your current draft with version ${s.version}? Your current draft text will be overwritten.`,
        { title: 'Load an earlier version', ok: 'Replace draft' });
      if (!ok) return;
    }
    M.draft.body = s.body;
    M.draft.change();
    await M.draft.flush();
    toast(`Version ${s.version} loaded into the editor`, 'success');
    M.show('submit');
  }));
}

function scoresTable(scores, levels) {
  if (!Array.isArray(scores) || !scores.length) return '';
  const lbl = (n) => levels[n] || `Level ${n}`;
  return `<div class="s-scores">${scores.map((x) => {
    const lv = Number(x.level);
    return `<div class="s-score"><span class="s-score-name">${esc(x.criterion || x.name || '')}</span>
      <span class="s-score-bar" aria-hidden="true">${[0, 1, 2, 3].map((i) => `<i class="${i <= lv ? 'on' : ''}"></i>`).join('')}</span>
      <span class="s-score-lvl">${esc(Number.isFinite(lv) ? lbl(lv) : '')}</span></div>`;
  }).join('')}</div>`;
}

function disclosureSummary(d) {
  if (!d || typeof d !== 'object') return '';
  const rows = [];
  if (Array.isArray(d.tools)) rows.push(['AI tools', d.tools.length ? d.tools.map((t) => (t === 'Other' && d.tools_other ? d.tools_other : t)).join(', ') : 'None']);
  if (d.used_for) rows.push(['Used for', d.used_for]);
  if (d.output_use) rows.push(['Output', TOOL_USE[d.output_use] || d.output_use]);
  if (d.people) rows.push(['People who helped', d.people]);
  if (d.own_work) rows.push(['Entirely mine', d.own_work]);
  if (!rows.length) return '';
  return `<dl class="s-meta s-fb-disc">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}
