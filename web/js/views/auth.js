// Sign in, forgot password, change password.
import { api } from '../api.js';
import { esc, icon, toast, busy, confirmDialog, fmtDate, $ } from '../ui.js';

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

// Password rules shared by every "new password" form. Returns a checker bound to the form.
const pwRules = (extra = '') => `<ul class="pw-rules small muted"><li data-r="len">At least 8 characters</li><li data-r="user">Not your username</li><li data-r="match">Both entries match</li>${extra}</ul>`;
function bindRules(root, getUser, a = '#pw1', b = '#pw2') {
  return () => {
    const x = $(a, root).value; const y = $(b, root).value; const u = String(getUser() || '').trim().toLowerCase();
    const rules = { len: x.length >= 8 && x.length <= 72, user: !!x && x.toLowerCase() !== u, match: !!x && x === y };
    Object.entries(rules).forEach(([k, ok]) => { const li = root.querySelector(`[data-r=${k}]`); if (li) li.classList.toggle('ok', !!ok); });
    return Object.values(rules).every(Boolean);
  };
}

// ---------- recovery codes (no email): shown once, only a hash is stored ----------
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* fall back */ }
  try {
    const ta = Object.assign(document.createElement('textarea'), { value: t }); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}

/** The one-time code box with Copy and Download buttons. */
export function recoveryCodeBox(code, username) {
  return `<div class="rc-box" data-rc>
    <p class="rc-lbl">Your recovery code</p>
    <div class="secret rc-code" data-rc-code>${esc(code)}</div>
    <div class="rc-actions">
      <button type="button" class="btn btn-ghost" data-rc-copy>${icon('copy')} Copy</button>
      <button type="button" class="btn btn-ghost" data-rc-dl>${icon('download')} Download (.txt)</button>
    </div>
    <p class="rc-note">${icon('shield')} <span>Save this somewhere safe. If you forget your password you can reset it yourself with this code.</span></p>
    <p class="small muted">It is shown only once. Each code works one time.${username ? ` Your username is <strong>${esc(username)}</strong>.` : ''}</p>
  </div>`;
}
export function wireRecoveryCodeBox(root, code, username) {
  const c = root.querySelector('[data-rc-copy]');
  if (c) c.onclick = async () => {
    const ok = await copyText(code);
    c.innerHTML = ok ? `${icon('check')} Copied` : 'Copy failed';
    toast(ok ? 'Recovery code copied' : 'Could not copy. Select the code and copy it manually.', ok ? 'success' : 'error');
    setTimeout(() => { c.innerHTML = `${icon('copy')} Copy`; }, 1800);
  };
  const d = root.querySelector('[data-rc-dl]');
  if (d) d.onclick = () => {
    const txt = `Primora Research recovery code\r\n\r\nUsername: ${username || ''}\r\nRecovery code: ${code}\r\nMade on: ${new Date().toLocaleDateString()}\r\n\r\n`
      + 'If you forget your password, open the sign in page, choose "Forgot password?" then "I have my recovery code".\r\n'
      + 'The code works once. After using it, sign in and make a new one on your Account page.\r\n';
    const url = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'primora-recovery-code.txt' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
  };
}

/** Gentle one-time banner on a dashboard when the signed-in user has no recovery code. */
export async function recoveryNudge(host, profile) {
  if (!host || !profile) return;
  const key = 'primora.recovery.nudge.' + profile.id;
  try { if (localStorage.getItem(key)) return; } catch { /* private mode: still show */ }
  let st;
  try { st = await api.rpc('recovery_status'); } catch { return; }
  if (!st || st.has_code || !host.isConnected) return;
  try { localStorage.setItem(key, '1'); } catch { /* ignore */ }
  host.innerHTML = `<div class="s-nudge" role="note">${icon('key')}
    <div><strong>Make a recovery code</strong><p>If you ever forget your password, a recovery code lets you reset it yourself, without waiting for an admin.</p></div>
    <a class="btn btn-ghost btn-sm" href="#/account">Make my code</a>
    <button type="button" class="icon-btn" data-nudge-x aria-label="Dismiss">${icon('x')}</button></div>`;
  host.querySelector('[data-nudge-x]').onclick = () => { host.innerHTML = ''; };
}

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
      <p class="muted">Choose how you would like to get back in.</p>
      <div class="auth-opts" role="tablist" aria-label="Reset options">
        <button type="button" class="auth-opt is-on" role="tab" aria-selected="true" data-opt="self">${icon('key')}<span><strong>I have my recovery code</strong><small>Reset it myself now</small></span></button>
        <button type="button" class="auth-opt" role="tab" aria-selected="false" data-opt="admin">${icon('users')}<span><strong>Ask an admin to reset it</strong><small>Usually within a day</small></span></button>
      </div>
      <form id="self" novalidate data-pane="self">
        <label class="field"><span>Username</span><input id="su" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        <label class="field"><span>Recovery code</span><input id="scode" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" maxlength="20" class="rc-input" required>
          <small>The 12-character code you saved. Dashes and capitals do not matter.</small></label>
        ${pwField('pw1', 'New password', 'new-password')}
        ${pwField('pw2', 'Repeat new password', 'new-password')}
        ${pwRules()}
        <div class="form-error" role="alert" hidden></div>
        <button class="btn btn-primary btn-block" type="submit">Reset my password</button>
        <p class="small muted auth-hint">No recovery code? Choose <a href="#" data-to="admin">Ask an admin to reset it</a> instead.</p>
      </form>
      <form id="forgot" novalidate data-pane="admin" hidden>
        <p class="small muted">Enter your username. An admin will reset it and give you a new temporary password.</p>
        <label class="field"><span>Username</span><input id="username" autocomplete="username" autocapitalize="none" required></label>
        <button class="btn btn-primary btn-block" type="submit">Request a reset</button>
      </form>
      <div class="notice" hidden></div>
      <p class="center small"><a href="#/login">${icon('chevron-left')} Back to sign in</a></p>`);
    wirePwToggles(main);
    const setOpt = (o) => {
      main.querySelectorAll('[data-opt]').forEach((b) => { const on = b.dataset.opt === o; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', String(on)); });
      main.querySelectorAll('[data-pane]').forEach((f) => { f.hidden = f.dataset.pane !== o; });
      $('.notice', main).hidden = true;
    };
    main.querySelectorAll('[data-opt]').forEach((b) => { b.onclick = () => setOpt(b.dataset.opt); });
    main.querySelector('[data-to]').onclick = (e) => { e.preventDefault(); setOpt('admin'); };

    const self = $('#self', main);
    const check = bindRules(self, () => $('#su', main).value);
    self.addEventListener('input', check);
    self.onsubmit = async (e) => {
      e.preventDefault();
      const err = $('.form-error', self); err.hidden = true;
      const u = $('#su', main).value.trim(); const code = $('#scode', main).value.trim();
      const fail = (m) => { err.textContent = m; err.hidden = false; };
      if (!u) return fail('Enter your username.');
      if (code.replace(/[^A-Za-z0-9]/g, '').length !== 12) return fail('Enter your 12-character recovery code.');
      if (!check()) return fail('Please meet all three password rules.');
      const btn = self.querySelector('button[type=submit]'); const old = btn.innerHTML;
      btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Checking...';
      try {
        const res = await api.rpc('reset_with_recovery_code', { username: u, code, new_password: $('#pw1', main).value });
        if (!res || res.ok !== true) return fail((res && res.error) || 'Could not reset your password.');
      } catch (ex) { return fail(ex.message || 'Could not reset your password.'); }
      finally { btn.disabled = false; btn.innerHTML = old; }
      toast('Password reset. Sign in with your new password, then make a new recovery code on your Account page (the old one has been used).', 'success', 9000);
      go('#/login');
    };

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

  function passwordForm(root, ctx, { forced, onSaved }) {
    root.insertAdjacentHTML('beforeend', `<form id="pw" novalidate>
        ${pwField('pw1', 'New password', 'new-password')}
        ${pwField('pw2', 'Repeat new password', 'new-password')}
        ${pwRules()}
        <div class="form-error" role="alert" hidden></div>
        <button class="btn btn-primary ${forced ? 'btn-block' : ''}" type="submit">Save password</button>
      </form>`);
    wirePwToggles(root);
    const f = $('#pw', root);
    const check = bindRules(f, () => ctx.session.profile.username);
    f.addEventListener('input', check);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const err = $('.form-error', f);
      if (!check()) { err.textContent = 'Please meet all three rules above.'; err.hidden = false; return; }
      err.hidden = true;
      try { await busy(f.querySelector('button[type=submit]'), () => api.changePassword($('#pw1', f).value)); } catch { return; }
      await loadSession();
      toast('Password saved', 'success');
      onSaved(f);
    };
  }

  route('/account/password', { title: 'Change password' }, async (main, ctx) => {
    const forced = ctx.session.profile.must_change_password;
    const html = `
      <div data-step-pw>
      ${forced ? '<p class="auth-stepper"><span class="on">1</span> Password <i></i> <span>2</span> Recovery code</p>' : ''}
      <h2>${forced ? 'Choose your own password' : 'Change password'}</h2>
      <p class="muted">${forced ? 'You signed in with a temporary password. Pick a new one that only you know.' : 'Use at least 8 characters. A short phrase is easy to remember and hard to guess.'}</p>
      </div>
      ${forced ? `<p class="center small"><a href="#" data-out>Sign out</a></p>` : ''}`;
    if (forced) { main.closest('#app').innerHTML = `<main id="main" class="bare">${authCard(html)}</main>`; main = $('#main'); }
    else main.innerHTML = `<div class="narrow"><a class="back" href="#/account">${icon('chevron-left')} Account</a><div class="card pad">${html}</div></div>`;
    const box = $('[data-step-pw]', main);
    const out = main.querySelector('[data-out]');
    if (out) out.onclick = async (e) => { e.preventDefault(); await api.signOut(); state.session = null; go('#/login'); };
    passwordForm(box, ctx, { forced, onSaved: async () => {
      if (!forced) return go('#/account');
      // step 2: a recovery code, so the user can reset a forgotten password without an admin
      const username = state.session.profile.username;
      if (out) out.closest('p').hidden = true;
      let code = null;
      try { code = (await api.rpc('create_recovery_code', {})).code; } catch { /* can be made later on #/account */ }
      box.innerHTML = `<p class="auth-stepper"><span class="done">${icon('check')}</span> Password <i></i> <span class="on">2</span> Recovery code</p>
        <h2>Save your recovery code</h2>
        ${code ? recoveryCodeBox(code, username) : `<div class="notice warn">${icon('alert')}<div>We could not make a recovery code just now. You can make one later on your Account page.</div></div>`}
        <label class="check rc-confirm" ${code ? '' : 'hidden'}><input type="checkbox" data-rc-saved> <span>I have saved my recovery code</span></label>
        <button type="button" class="btn btn-primary btn-block" data-rc-done ${code ? 'disabled' : ''}>Continue</button>`;
      if (code) wireRecoveryCodeBox(box, code, username);
      const done = box.querySelector('[data-rc-done]');
      const saved = box.querySelector('[data-rc-saved]');
      if (saved) saved.onchange = () => { done.disabled = !saved.checked; };
      done.onclick = () => go(homeFor(state.session.profile.role));
    } });
  });

  route('/account', { title: 'Account' }, async (main, ctx) => {
    let st = { has_code: false, set_at: null };
    try { st = await api.rpc('recovery_status', {}); } catch { /* show as not set */ }
    if (ctx.isStale()) return;
    const p = ctx.session.profile;
    main.innerHTML = `<div class="narrow acct">
      <p class="eyebrow">Your account</p>
      <h1>Account</h1>
      <p class="muted">Signed in as <strong>${esc(p.full_name || p.username)}</strong> (username <strong>${esc(p.username)}</strong>).</p>
      <section class="card pad acct-card">
        <div class="acct-head"><span class="acct-ico">${icon('key')}</span><div><h2>Password</h2><p class="small muted">At least 8 characters. A short phrase is easy to remember and hard to guess.</p></div></div>
        <a class="btn btn-ghost" href="#/account/password" data-change-pw>${icon('key')} Change password</a>
      </section>
      <section class="card pad acct-card">
        <div class="acct-head"><span class="acct-ico">${icon('shield')}</span><div><h2>Recovery code</h2>
          <p class="small muted">Lets you reset a forgotten password yourself from the sign in page. No email needed.</p></div>
          <span class="badge ${st.has_code ? 'badge-success' : 'badge-warn'}" data-rc-status>${st.has_code ? 'Active' : 'Not set'}</span></div>
        <div data-rc-host>
          <p class="small" data-rc-when>${st.has_code ? `You made your current code on <strong>${esc(fmtDate(st.set_at))}</strong>. If you have lost it, make a new one.`
            : 'You do not have a recovery code yet. Make one now and keep it somewhere safe.'}</p>
          <button type="button" class="btn ${st.has_code ? 'btn-ghost' : 'btn-primary'}" data-rc-new>${icon('key')} ${st.has_code ? 'Make a new code' : 'Make my recovery code'}</button>
        </div>
      </section>
    </div>`;
    const btn = main.querySelector('[data-rc-new]');
    btn.onclick = async () => {
      if (st.has_code && !(await confirmDialog('Your old recovery code will stop working straight away. Make a new one?', { title: 'Make a new recovery code?', ok: 'Make a new code' }))) return;
      let r;
      try { r = await busy(btn, () => api.rpc('create_recovery_code', {})); } catch { return; }
      st = { has_code: true, set_at: new Date().toISOString() };
      const host = main.querySelector('[data-rc-host]');
      host.innerHTML = recoveryCodeBox(r.code, p.username);
      wireRecoveryCodeBox(host, r.code, p.username);
      const b = main.querySelector('[data-rc-status]'); b.textContent = 'Active'; b.className = 'badge badge-success';
    };
  });

  // older links
  route('/account/security', { title: 'Account' }, async () => go('#/account'));
}
