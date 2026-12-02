// Student dashboard: hero with star progress, alerts, journey map, research snapshot, Compass entry.
import { api } from '../../api.js';
import { esc, icon, stars, statusBadge, emptyState } from '../../ui.js';
import { parseArc, splitTitle, firstName, trackLabel, pickNext, plural } from './common.js';
import { mountCompass } from './compass.js';
import { recoveryNudge } from '../auth.js';

export async function renderDashboard(main, ctx) {
  const ov = await api.rpc('student_overview');
  if (ctx.isStale()) return;
  const tier = ov.tier || ctx.session.tier;
  const p = ctx.session.profile;
  if (!tier) {
    main.innerHTML = `<div class="card pad-lg">${emptyState('You are not in a tier yet',
      'An admin needs to place you in a tier before your modules appear. Please check back soon.', 'layers')}</div>`;
    return;
  }
  const mods = ov.modules || [];
  const next = pickNext(ov);
  const research = ov.research || p.research || {};

  main.innerHTML = `
    <div class="s-dash">
      ${ov.complete ? celebration(tier) : ''}
      ${hero(ov, tier, p, next)}
      <div data-recovery-nudge></div>
      ${alerts(mods)}
      ${awaiting(mods)}
      <div class="s-dash-grid">
        <section class="s-journey" aria-labelledby="journey-h">
          <div class="s-section-head">
            <div><p class="eyebrow">Your journey</p><h2 id="journey-h">${esc(tier.name)} map</h2></div>
            <p class="muted small">${plural(mods.filter((m) => m.kind !== 'info').length, 'step')} from first idea to finished ${esc(tier.name)}</p>
          </div>
          ${mods.length ? journey(mods, next) : `<div class="card">${emptyState('No modules yet', 'Your curriculum is being prepared.', 'layers')}</div>`}
        </section>
        <aside class="s-dash-side">
          ${snapshot(research)}
          <div class="card s-compass-card">
            <div class="s-compass-card-ico">${icon('compass')}</div>
            <div>
              <h3>Ask Compass</h3>
              <p class="muted small">Your research coach. Ask it to explain an idea, question your plan, or point you to what to search for next.</p>
              <button class="btn btn-ghost btn-sm" data-open-compass>${icon('compass')} Open Compass</button>
            </div>
          </div>
          ${tier.description ? `<div class="card pad s-about-tier"><p class="eyebrow">About ${esc(tier.name)}</p><p class="small muted">${esc(tier.description)}</p></div>` : ''}
        </aside>
      </div>
    </div>`;

  recoveryNudge(main.querySelector('[data-recovery-nudge]'), p);
  const compass = mountCompass(main, { moduleId: null, title: 'General questions' });
  main.querySelectorAll('[data-open-compass]').forEach((b) => b.addEventListener('click', () => compass.open()));
}

function celebration(tier) {
  return `<div class="s-celebrate" role="status">
    <div class="s-celebrate-stars" aria-hidden="true">${icon('star-fill')}${icon('star-fill')}${icon('star-fill')}</div>
    <div><h2>You completed ${esc(tier.name)}</h2>
    <p>Every module passed and the star target reached. That is real research work, done well. Your reviewer will be in touch about what comes next.</p></div>
  </div>`;
}

function hero(ov, tier, p, next) {
  const possible = Math.max(ov.stars_possible || 0, 1);
  const earned = ov.stars || 0;
  const target = tier.pass_stars || 0;
  const pct = Math.min(100, (earned / possible) * 100);
  const markPct = Math.min(100, (target / possible) * 100);
  const need = Math.max(0, target - earned);
  const starMsg = need > 0 ? `<strong>${need}</strong> more ${need === 1 ? 'star' : 'stars'} to complete ${esc(tier.name)}`
    : `Star target reached${ov.complete ? '' : `. Pass every module to complete ${esc(tier.name)}`}`;
  const passPct = ov.total ? Math.round((ov.passed / ov.total) * 100) : 0;
  let cta = '';
  if (next) {
    const verb = next.kind === 'info' ? 'Start here' : (next.status === 'not_started' ? 'Start' : 'Continue');
    cta = `<a class="btn btn-accent s-cta" href="#/student/module/${encodeURIComponent(next.id)}">
      <span class="s-cta-text"><span class="s-cta-verb">${verb}</span><span class="s-cta-mod">${next.kind === 'info' ? esc(next.title) : `${esc(next.code)} · ${esc(next.title)}`}</span></span>${icon('chevron-right')}</a>`;
  } else if (ov.complete) {
    const fin = (ov.modules || []).slice().reverse().find((m) => m.kind === 'info' && m.can_view);
    if (fin && fin.sections_read < fin.sections_total) {
      cta = `<a class="btn btn-accent s-cta" href="#/student/module/${encodeURIComponent(fin.id)}">
      <span class="s-cta-text"><span class="s-cta-verb">Read next</span><span class="s-cta-mod">${esc(fin.title)}</span></span>${icon('chevron-right')}</a>`;
    }
  } else {
    cta = `<div class="s-cta-wait">${icon('clock')}<span>All caught up. Your latest work is with your reviewer.</span></div>`;
  }
  return `<section class="hero s-hero">
    <div class="s-hero-main">
      <p class="s-hello">${(ov.modules || []).some((m) => m.status !== 'not_started' || m.sections_read > 0) ? 'Welcome back' : 'Welcome'}${p.full_name ? ', ' + esc(firstName(p.full_name)) : ''}</p>
      <p class="eyebrow">Your tier</p>
      <h1>${esc(tier.name)}</h1>
      ${tier.tagline ? `<p class="s-tagline">${esc(tier.tagline)}</p>` : ''}
      ${cta}
    </div>
    <div class="s-hero-stats">
      <div class="s-starmeter" aria-label="${earned} of ${ov.stars_possible} stars earned. ${target} needed to complete.">
        <div class="s-starmeter-top">
          <span class="s-big">${icon('star-fill')} ${earned}<small> / ${ov.stars_possible}</small></span>
          <span class="s-lbl">stars earned</span>
        </div>
        <div class="s-track">
          <span class="s-fill" style="width:${pct}%"></span>
          <span class="s-mark" style="left:${markPct}%"><span class="s-mark-lbl">${target} to complete</span></span>
        </div>
        <p class="s-starmsg">${starMsg}</p>
        ${pendingLine(ov.modules || [])}
      </div>
      <div class="s-passmeter">
        <div class="s-ring" style="--p:${passPct}"><span>${ov.passed}<small>/${ov.total}</small></span></div>
        <div><span class="s-lbl">modules passed</span>
        <span class="s-sub">${ov.total - ov.passed > 0 ? `${ov.total - ov.passed} to go` : 'All passed'}</span></div>
      </div>
    </div>
  </section>`;
}

function pendingLine(mods) {
  const sub = mods.filter((m) => m.status === 'submitted' && m.kind !== 'info');
  if (!sub.length) return '';
  const upTo = sub.reduce((a, m) => a + (Number(m.stars_available) || 0), 0);
  return `<p class="s-pending" data-pending>${icon('clock')}<span><strong>${upTo ? `Up to ${upTo} ${upTo === 1 ? 'star' : 'stars'}` : 'Stars'} pending</strong> from ${plural(sub.length, 'submitted module')}</span></p>`;
}

// Submitted work waits for stars; the student does not need to wait for it.
const AWAIT = `<span class="badge badge-warn s-await">${icon('clock')} Awaiting stars</span>`;
function modBadge(m) { return m.status === 'submitted' ? AWAIT : statusBadge(m.status); }

function awaiting(mods) {
  const list = mods.filter((m) => m.status === 'submitted' && m.kind !== 'info');
  if (!list.length) return '';
  return `<section class="s-awaiting" aria-label="Awaiting stars">
    <span class="s-awaiting-ico">${icon('clock')}</span>
    <div><strong>${list.length === 1 ? '1 module is' : `${list.length} modules are`} awaiting stars</strong>
    <p>${list.map((m) => esc(m.code)).join(', ')} ${list.length === 1 ? 'is' : 'are'} with your reviewer. Keep going: you do not need to wait.</p></div>
  </section>`;
}

function alerts(mods) {
  const ret = mods.filter((m) => m.status === 'returned');
  const lock = mods.filter((m) => m.status === 'locked_out');
  if (!ret.length && !lock.length) return '';
  const rows = [
    ...lock.map((m) => `<div class="s-alert s-alert-danger">
      <span class="s-alert-ico">${icon('alert')}</span>
      <div><strong>${esc(m.code)} · ${esc(m.title)}</strong><p>You have used every attempt for this module. Please talk to your reviewer about the next step.</p></div>
      <a class="btn btn-ghost btn-sm" href="#/student/module/${encodeURIComponent(m.id)}?panel=feedback">See feedback</a></div>`),
    ...ret.map((m) => `<div class="s-alert s-alert-warn">
      <span class="s-alert-ico">${icon('edit')}</span>
      <div><strong>${esc(m.code)} · ${esc(m.title)}</strong><p>${m.last_decision === 'conditional' ? 'Conditional pass: one fix is needed. Read the feedback, make the fix and resubmit (this does not use an attempt).' : 'Your reviewer asked you to revise and resubmit. Read their feedback, then improve your draft.'}</p></div>
      <a class="btn btn-primary btn-sm" href="#/student/module/${encodeURIComponent(m.id)}?panel=feedback">Read feedback</a></div>`),
  ];
  return `<section class="s-alerts" aria-label="Needs your attention">${rows.join('')}</section>`;
}

function nodeIcon(m) {
  if (!m.can_view) return icon('lock');
  if (m.status === 'passed') return icon('check');
  if (m.status === 'submitted') return icon('clock');
  if (m.status === 'returned' || m.status === 'locked_out') return icon('alert');
  return `<span>${esc(m.code.replace(/^[A-Z]+(?=\d)/, ''))}</span>`;
}

function moduleRow(m, next, prevCode, firstLocked) {
  const pct = m.sections_total ? Math.round((m.sections_read / m.sections_total) * 100) : 0;
  const isNext = next && next.id === m.id;
  const inner = `
    <span class="s-node s-node-${m.can_view ? m.status : 'locked'}">${nodeIcon(m)}</span>
    <span class="s-mod-body">
      <span class="s-mod-top"><span class="s-code">${esc(m.code)}</span>${isNext ? '<span class="badge badge-brand">Up next</span>' : ''}${m.can_view ? modBadge(m) : statusBadge('locked')}</span>
      <span class="s-mod-title">${esc(m.title)}</span>
      ${m.can_view
        ? (m.sections_read > 0 && m.status !== 'passed' ? `<span class="s-mod-read"><span class="progress"><span style="width:${pct}%"></span></span><span>${m.sections_read}/${m.sections_total} read</span></span>` : '')
        : (firstLocked ? `<span class="s-mod-lockmsg">${icon('lock')} Unlocks when you submit ${esc(prevCode || 'the previous module')}</span>` : '')}
    </span>
    <span class="s-mod-stars">${stars(m.stars || 0, m.stars_available || 3)}<span class="s-mod-starnum">${m.stars || 0} of ${m.stars_available}</span></span>`;
  return m.can_view
    ? `<a class="s-mod ${isNext ? 'is-next' : ''}" href="#/student/module/${encodeURIComponent(m.id)}">${inner}</a>`
    : `<div class="s-mod is-locked" aria-disabled="true">${inner}</div>`;
}

function gateRow(m, prevCode, firstLocked) {
  const t = splitTitle(m.title);
  const inner = `<span class="s-gate-diamond">${m.can_view ? (m.status === 'passed' ? icon('check') : icon('flag')) : icon('lock')}</span>
    <span class="s-gate-body">
      <span class="s-gate-eyebrow">${esc(m.code)} · ${esc(t.prefix || 'Milestone')}</span>
      <span class="s-gate-title">${esc(t.name)}</span>
      ${m.can_view || !firstLocked ? '' : `<span class="s-mod-lockmsg">${icon('lock')} Unlocks when you submit ${esc(prevCode || 'the previous module')}</span>`}
    </span>
    <span class="s-gate-status">${m.can_view ? modBadge(m) : statusBadge('locked')}</span>`;
  return m.can_view
    ? `<a class="s-gate" href="#/student/module/${encodeURIComponent(m.id)}">${inner}</a>`
    : `<div class="s-gate is-locked" aria-disabled="true">${inner}</div>`;
}

function infoCard(m, which) {
  const done = m.sections_total && m.sections_read >= m.sections_total;
  const inner = `<span class="s-info-ico">${icon(which === 'intro' ? 'book' : 'star-fill')}</span>
    <span class="s-info-body">
      <span class="s-gate-eyebrow">${which === 'intro' ? 'Start here' : 'The finish line'}</span>
      <span class="s-info-title">${esc(m.title)}</span>
      <span class="s-info-meta">${m.can_view
        ? (done ? `<span class="s-ok">${icon('check')}</span> Read` : `${m.sections_read || 0} of ${m.sections_total} sections read`)
        : `${icon('lock')} Unlocks as you progress`}</span>
    </span>
    ${m.can_view ? `<span class="s-info-go">${icon('chevron-right')}</span>` : ''}`;
  return m.can_view
    ? `<a class="s-info s-info-${which}" href="#/student/module/${encodeURIComponent(m.id)}">${inner}</a>`
    : `<div class="s-info s-info-${which} is-locked">${inner}</div>`;
}

function journey(mods, next) {
  const out = [];
  let group = null;
  const firstContent = mods.findIndex((m) => m.kind !== 'info');
  const flush = () => {
    if (!group) return;
    const a = parseArc(group.arc);
    const passed = group.items.filter((m) => m.status === 'passed').length;
    out.push(`<div class="s-arc">
      <div class="s-arc-head">
        ${a.label ? `<span class="s-arc-label">${esc(a.label)}</span>` : ''}
        <h3>${esc(a.name || 'Modules')}</h3>
        <span class="s-arc-count">${passed} of ${group.items.length} passed</span>
      </div>
      <div class="s-arc-list">${group.rows.join('')}</div>
    </div>`);
    group = null;
  };
  const firstLockedId = (mods.find((m) => !m.can_view) || {}).id;
  mods.forEach((m, i) => {
    const fl = m.id === firstLockedId;
    const prev = mods.slice(0, i).reverse().find((x) => x.kind !== 'info');
    const prevCode = prev ? prev.code : '';
    if (m.kind === 'info') { flush(); out.push(infoCard(m, i < firstContent || firstContent < 0 ? 'intro' : 'finale')); return; }
    if (m.kind === 'gate') { flush(); out.push(gateRow(m, prevCode, fl)); return; }
    if (!group || group.arc !== m.arc) { flush(); group = { arc: m.arc, items: [], rows: [] }; }
    group.items.push(m); group.rows.push(moduleRow(m, next, prevCode, fl));
  });
  flush();
  return `<div class="s-map">${out.join('')}</div>`;
}

function snapshot(r) {
  const has = r.broad_idea || r.current_question;
  return `<div class="card s-snap">
    <div class="card-head"><h3>${icon('compass')} Research snapshot</h3><a class="small" href="#/student/research">${has ? 'Edit' : 'Set up'}</a></div>
    <div class="card-body">
      ${has ? `
        ${r.broad_idea ? `<p class="s-snap-lbl">Broad idea</p><p class="s-snap-val">${esc(r.broad_idea)}</p>` : ''}
        ${r.current_question ? `<p class="s-snap-lbl">Current question</p><p class="s-snap-val s-snap-q">${esc(r.current_question)}</p>` : ''}
        ${r.track_primary ? `<div class="row s-snap-tracks"><span class="badge badge-brand">${esc(trackLabel(r.track_primary))}</span>${r.track_secondary ? `<span class="badge badge-neutral">${esc(trackLabel(r.track_secondary))}</span>` : ''}</div>` : ''}
      ` : `<p class="muted small">Write down your broad idea and current question. Compass and your reviewer use it to give you advice that fits your project.</p>
        <a class="btn btn-primary btn-sm" href="#/student/research">Add your research idea</a>`}
    </div>
  </div>`;
}
