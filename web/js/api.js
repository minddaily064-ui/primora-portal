// Tiny Supabase client (no dependencies): auth session, RPC calls, edge functions, storage.
const CFG = window.PRIMORA_CONFIG || {};
const BASE = (CFG.SUPABASE_URL || '').replace(/\/$/, '');
const ANON = CFG.SUPABASE_ANON_KEY || '';
const DOMAIN = CFG.LOGIN_EMAIL_DOMAIN || 'users.primora.app';
const KEY = 'primora.session';
// New Supabase keys (sb_publishable_...) are not JWTs and must not be sent as a Bearer token.
const ANON_IS_JWT = ANON.split('.').length === 3;

let session = null;
try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { session = null; }
let refreshing = null;
const listeners = new Set();

function save(s) {
  session = s;
  try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch { /* private mode */ }
  listeners.forEach((fn) => fn(s));
}

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function parse(res) {
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.message || data.msg || data.error_description || data.error)) || `Request failed (${res.status})`;
    throw new ApiError(friendly(msg), res.status);
  }
  return data;
}

function friendly(msg) {
  if (/Invalid login credentials/i.test(msg)) return 'That username and password do not match.';
  if (/JWT expired|Invalid JWT|invalid claim/i.test(msg)) return 'Your session has expired. Please sign in again.';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Cannot reach the server. Check your internet connection.';
  return msg;
}

async function refresh() {
  if (!session || !session.refresh_token) throw new ApiError('Please sign in again.', 401);
  if (!refreshing) {
    refreshing = fetch(`${BASE}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    }).then(parse).then((s) => { save({ ...s, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + s.expires_in }); return s; })
      .catch((e) => { save(null); try { window.dispatchEvent(new CustomEvent('primora:session-expired')); } catch { /* no window */ } throw new ApiError('Your session has expired. Please sign in again.', 401); })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function token() {
  if (!session) return null;
  if (session.expires_at && session.expires_at - 60 < Date.now() / 1000) await refresh();
  return session && session.access_token;
}

async function authed(url, opts = {}, retry = true) {
  let res;
  try {
    const t = await token();
    const auth = t ? { Authorization: `Bearer ${t}` } : (ANON_IS_JWT ? { Authorization: `Bearer ${ANON}` } : {});
    res = await fetch(url, { ...opts, headers: { apikey: ANON, ...auth, ...(opts.headers || {}) } });
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError('Cannot reach the server. Check your internet connection.', 0);
  }
  if (res.status === 401 && retry && session) {
    await refresh();
    return authed(url, opts, false);
  }
  return res;
}

export const api = {
  get session() { return session; },
  onAuthChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emailFor(username) { return `${String(username).trim().toLowerCase()}@${DOMAIN}`; },

  async signIn(username, password) {
    const res = await fetch(`${BASE}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: this.emailFor(username), password }),
    }).catch(() => { throw new ApiError('Cannot reach the server. Check your internet connection.', 0); });
    const s = await parse(res);
    save({ ...s, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + s.expires_in });
    return s;
  },

  async signOut() {
    try { await authed(`${BASE}/auth/v1/logout`, { method: 'POST' }, false); } catch { /* ignore */ }
    save(null);
  },

  async changePassword(newPassword) {
    const res = await authed(`${BASE}/auth/v1/user`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: newPassword }),
    });
    await parse(res);
    return this.rpc('password_changed');
  },

  async rpc(fn, p = {}) {
    const res = await authed(`${BASE}/rest/v1/rpc/${fn}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p }),
    });
    return parse(res);
  },

  async fn(name, body = {}) {
    const res = await authed(`${BASE}/functions/v1/${name}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return parse(res);
  },

  async upload(path, file) {
    const res = await authed(`${BASE}/storage/v1/object/uploads/${path.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false' }, body: file,
    });
    return parse(res);
  },

  async download(path) {
    const res = await authed(`${BASE}/storage/v1/object/authenticated/uploads/${path.split('/').map(encodeURIComponent).join('/')}`);
    if (!res.ok) throw new ApiError('Could not open this file.', res.status);
    return res.blob();
  },

  async removeFile(path) {
    const res = await authed(`${BASE}/storage/v1/object/uploads`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [path] }),
    });
    return parse(res);
  },
};
