// App bootstrap: session, router, shell layout, role-based navigation.
import { api } from './api.js';
import { esc, icon, toast, loading, errorBox, initials, $ } from './ui.js';

const routes = [];
export const state = { session: null };

// route('/student/module/:id', { roles: ['student'] }, async (main, ctx) => {...})
export function route(pattern, opts, render) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([a-zA-Z_]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ pattern, re, keys, roles: opts.roles || null, public: !!opts.public, bare: !!opts.bare, title: opts.title || '', render });
}
export function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
export const homeFor = (role) => ({ student: '#/student', reviewer: '#/review', admin: '#/admin' }[role] || '#/login');

export async function loadSession() {
  state.session = await api.rpc('get_session');
  return state.session;
}

const NAV = {
  student: [['#/student', 'Dashboard', 'home'], ['#/student/research', 'My research', 'compass'], ['#/library', 'Library', 'book']],
  reviewer: [['#/review', 'Review queue', 'inbox'], ['#/review/students', 'My students', 'users'], ['#/library', 'Library', 'book']],
  admin: [['#/admin', 'Overview', 'grid'], ['#/admin/users', 'People', 'users'], ['#/review', 'Reviews', 'inbox'],
    ['#/admin/curriculum', 'Curriculum', 'layers'], ['#/admin/safeguarding', 'Safeguarding', 'shield'],
    ['#/admin/storage', 'Storage', 'file'], ['#/admin/settings', 'Settings', 'settings'], ['#/library', 'Library', 'book']],
};

function shell(bare) {
  const app = $('#app');
  if (bare || !state.session) {
    app.innerHTML = '<main id="main" class="bare"></main>';
    return $('#main');
  }
  const p = state.session.profile;
  const nav = NAV[p.role] || [];
  const here = location.hash.split('?')[0];
  const active = (h) => (here === h || (h !== '#/admin' && h !== '#/student' && h !== '#/review' && here.startsWith(h + '/'))
    || (h === '#/student' && here.startsWith('#/student/module')) || (h === '#/review' && here.startsWith('#/review/submission'))
    || (h === '#/review/students' && here.startsWith('#/review/student/')));
  app.innerHTML = `
  <header class="topbar">
    <a class="brand" href="${homeFor(p.role)}" aria-label="Home"><img src="assets/logo.svg" alt="" class="brand-mark"><span class="brand-name">${esc(state.session.program_name || 'Primora Research')}</span></a>
    <button class="icon-btn nav-toggle" aria-label="Menu" aria-expanded="false">${icon('menu')}</button>
    <nav class="mainnav" aria-label="Main">${nav.map(([h, l, i]) => `<a href="${h}" class="${active(h) ? 'active' : ''}">${icon(i)}<span>${l}</span></a>`).join('')}</nav>
    <div class="usermenu">
      <button class="user-btn" aria-haspopup="true" aria-expanded="false"><span class="avatar">${initials(p.full_name || p.username)}</span>
        <span class="user-meta"><span class="user-name">${esc(p.full_name || p.username)}</span><span class="user-role">${esc(p.role)}${state.session.tier ? ' · ' + esc(state.session.tier.name) : ''}</span></span>${icon('chevron-down')}</button>
      <div class="menu" hidden>
        <div class="menu-head">Signed in as <strong>${esc(p.username)}</strong></div>
        <a href="#/account">${icon('user')} Account</a>
        <a href="#/account/password">${icon('key')} Change password</a>
        <button data-signout>${icon('logout')} Sign out</button>
      </div>
    </div>
  </header>
  <main id="main" class="page"></main>
  <footer class="foot">${esc(state.session.program_name || 'Primora Research')} · Learn research. Build knowledge. Publish your work.</footer>`;
  const ub = $('.user-btn'); const menu = $('.menu');
  ub.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; ub.setAttribute('aria-expanded', String(!menu.hidden)); };
  $('[data-signout]').onclick = async () => { await api.signOut(); state.session = null; go('#/login'); };
  const nt = $('.nav-toggle');
  nt.onclick = () => { const open = document.body.classList.toggle('nav-open'); nt.setAttribute('aria-expanded', String(open)); };
  return $('#main');
}

let renderSeq = 0;
export async function render() {
  const seq = ++renderSeq;
  document.body.classList.remove('nav-open');
  const [path, qs] = (location.hash.replace(/^#/, '') || '/').split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  if (!api.session) state.session = null;
  if (api.session && !state.session) {
    try { await loadSession(); }
    catch (e) {
      await api.signOut(); state.session = null;
      if (e.status !== 0) toast(/disabled|permission|Not signed in/i.test(e.message) ? 'This account is disabled. Contact an admin.' : e.message, 'error');
      else { $('#app').innerHTML = `<main class="bare">${errorBox(e)}</main>`; return; }
    }
  }
  if (seq !== renderSeq) return;
  const p = state.session && state.session.profile;
  if (p && p.must_change_password && path !== '/account/password') return go('#/account/password');
  if (path === '/' || path === '') return go(p ? homeFor(p.role) : '#/login');

  let match = null; let params = {};
  for (const r of routes) {
    const m = r.re.exec(path);
    if (m) { match = r; r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); break; }
  }
  if (!match) { const main = shell(false); main.innerHTML = `<div class="empty">${icon('compass', 'big')}<h3>Page not found</h3><p><a href="#/">Go home</a></p></div>`; return; }
  if (!match.public && !p) return go('#/login');
  if (match.public && p && ['/login', '/forgot'].includes(path)) return go(homeFor(p.role));
  if (match.roles && p && !match.roles.includes(p.role)) return go(homeFor(p.role));

  const main = shell(match.bare);
  document.title = `${match.title ? match.title + ' · ' : ''}${(state.session && state.session.program_name) || 'Primora Research'}`;
  main.innerHTML = loading();
  try {
    await match.render(main, { params, query, session: state.session, isStale: () => seq !== renderSeq });
  } catch (e) {
    console.error(e);
    if (seq === renderSeq) main.innerHTML = errorBox(e);
  }
  if (seq === renderSeq) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
}

window.addEventListener('hashchange', render);
// Refresh token rejected: send the user to sign in, then bring them back to the same page.
window.addEventListener('primora:session-expired', () => {
  if (!state.session) return;
  state.session = null;
  toast('Your session has expired. Please sign in again. Your unsaved writing is kept on this device.', 'info', 8000);
  const back = location.hash;
  go('#/login' + (back && !back.startsWith('#/login') ? '?next=' + encodeURIComponent(back) : ''));
});
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-reload]')) { location.reload(); return; }
  const menu = $('.menu');
  if (menu && !e.target.closest('.usermenu')) { menu.hidden = true; const b = $('.user-btn'); if (b) b.setAttribute('aria-expanded', 'false'); }
});
window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); });

async function start() {
  const mods = ['./views/auth.js', './views/library.js', './views/student/index.js', './views/reviewer/index.js', './views/admin/index.js'];
  for (const m of mods) {
    try { const mod = await import(m); if (mod.register) mod.register({ route, go, state, loadSession, homeFor }); }
    catch (e) { console.error('Failed to load', m, e); }
  }
  render();
}
start();
