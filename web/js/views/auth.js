// Sign in, forgot password, change password.
import { api } from '../api.js';
import { esc, icon, toast, busy, $ } from '../ui.js';

function authCard(inner, sub = '') {
  return `<div class="auth-wrap">
    <div class="auth-side">
      <img src="assets/logo.svg" alt="" class="auth-logo">
      <h1>Primora Research</h1>
      <p class="auth-tag">Learn research. Build knowledge. Publish your work.</p>
      <ul class="auth-points">
        <li>${icon('star-fill')} Earn stars for real, reviewed work</li>
        <li>${icon('compass')} Compass, your research coach, on every module</li>
        <li>${icon('shield')} A private space for your own research</li>
      </ul>
    </div>
    <div class="auth-main"><div class="auth-card">${inner}</div>${sub}</div>
  </div>`;
}

const pwField = (id, label, auto) => `<label class="field"><span>${label}</span>
  <span class="pw"><input id="${id}" type="password" autocomplete="${auto}" required>
  <button type="button" class="icon-btn pw-toggle" aria-label="Show password" data-for="${id}">${icon('eye')}</button></span></label>`;

function wirePwToggles(root) {
  root.querySelectorAll('.pw-toggle').forEach((b) => {
    b.onclick = () => { const i = root.querySelector('#' + b.dataset.for); i.type = i.type === 'password' ? 'text' : 'password'; };
  });
}

export function register({ route, go, state, loadSession, homeFor }) {
  route('/login', { public: true, bare: true, title: 'Sign in' }, async (main, ctx) => {
    main.innerHTML = authCard(`
      <h2>Welcome back</h2>
      <p class="muted">Sign in with the username and password from your Primora team.</p>
      <form id="login" novalidate>
        <label class="field"><span>Username</span><input id="username" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        ${pwField('password', 'Password', 'current-password')}
        <div class="form-error" role="alert" hidden></div>
        <button class="btn btn-primary btn-block" type="submit">Sign in</button>
      </form>
      <p class="center small"><a href="#/forgot">Forgot password?</a></p>`);
    wirePwToggles(main);
    const form = $('#login', main); const err = $('.form-error', main);
    form.onsubmit = async (e) => {
      e.preventDefault(); err.hidden = true;
      const u = $('#username', main).value.trim(); const pw = $('#password', main).value;
      if (!u || !pw) { err.textContent = 'Enter your username and password.'; err.hidden = false; return; }
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Signing in...';
      try {
        await api.signIn(u, pw);
        const s = await loadSession();
        const next = ctx.query.next || '';
        const back = /^#\/[^\s<>"']*$/.test(next) && !/^#\/(login|forgot|account)/.test(next) ? next : '';
        go(s.profile.must_change_password ? '#/account/password' : back || homeFor(s.profile.role));
      } catch (ex) {
        await api.signOut().catch(() => {}); state.session = null;
        err.textContent = /disabled|permission|Not signed in/i.test(ex.message) ? 'This account is disabled. Please contact an admin.' : ex.message;
        err.hidden = false;
      } finally { btn.disabled = false; btn.textContent = 'Sign in'; }
    };
    $('#username', main).focus();
  });

  route('/forgot', { public: true, bare: true, title: 'Forgot password' }, async (main) => {
    main.innerHTML = authCard(`
      <h2>Forgot your password?</h2>
      <p class="muted">Enter your username. An admin will reset it and give you a new temporary password, usually within a day.</p>
      <form id="forgot" novalidate>
        <label class="field"><span>Username</span><input id="username" autocomplete="username" autocapitalize="none" required></label>
        <button class="btn btn-primary btn-block" type="submit">Request a reset</button>
      </form>
      <div class="notice" hidden></div>
      <p class="center small"><a href="#/login">${icon('chevron-left')} Back to sign in</a></p>`);
    const form = $('#forgot', main);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const u = $('#username', main).value.trim();
      if (!u) return toast('Enter your username first', 'error');
      await busy(form.querySelector('button'), () => api.rpc('request_password_reset', { username: u }));
      form.hidden = true;
      const n = $('.notice', main);
      n.hidden = false;
      n.innerHTML = `${icon('check')} <div><strong>Request sent.</strong> If <em>${esc(u)}</em> is a Primora account, an admin will reset it and share a new temporary password with you (or your parent). You will choose your own password when you next sign in.</div>`;
    };
  });

  route('/account/password', { title: 'Change password' }, async (main, ctx) => {
    const forced = ctx.session.profile.must_change_password;
    const html = `
      <h2>${forced ? 'Choose your own password' : 'Change password'}</h2>
      <p class="muted">${forced ? 'You signed in with a temporary password. Pick a new one that only you know.' : 'Use at least 8 characters. A short phrase is easy to remember and hard to guess.'}</p>
      <form id="pw" novalidate>
        ${pwField('pw1', 'New password', 'new-password')}
        ${pwField('pw2', 'Repeat new password', 'new-password')}
        <ul class="pw-rules small muted"><li data-r="len">At least 8 characters</li><li data-r="user">Not your username</li><li data-r="match">Both entries match</li></ul>
        <div class="form-error" role="alert" hidden></div>
        <button class="btn btn-primary btn-block" type="submit">Save password</button>
      </form>
      ${forced ? `<p class="center small"><a href="#" data-out>Sign out</a></p>` : ''}`;
    if (forced) { main.closest('#app').innerHTML = `<main id="main" class="bare">${authCard(html)}</main>`; main = $('#main'); }
    else main.innerHTML = `<div class="narrow"><div class="card pad">${html}</div></div>`;
    wirePwToggles(main);
    const uname = ctx.session.profile.username;
    const check = () => {
      const a = $('#pw1', main).value; const b = $('#pw2', main).value;
      const rules = { len: a.length >= 8, user: a && a.toLowerCase() !== uname.toLowerCase(), match: a && a === b };
      Object.entries(rules).forEach(([k, ok]) => main.querySelector(`[data-r=${k}]`).classList.toggle('ok', !!ok));
      return Object.values(rules).every(Boolean);
    };
    main.addEventListener('input', check);
    const out = main.querySelector('[data-out]');
    if (out) out.onclick = async (e) => { e.preventDefault(); await api.signOut(); state.session = null; go('#/login'); };
    $('#pw', main).onsubmit = async (e) => {
      e.preventDefault();
      const err = $('.form-error', main);
      if (!check()) { err.textContent = 'Please meet all three rules above.'; err.hidden = false; return; }
      err.hidden = true;
      await busy(e.target.querySelector('button[type=submit]'), () => api.changePassword($('#pw1', main).value));
      await loadSession();
      toast('Password saved', 'success');
      go(homeFor(state.session.profile.role));
    };
  });
}
