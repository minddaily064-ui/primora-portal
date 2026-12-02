// LOCAL TEST SERVER ONLY. Emulates the parts of Supabase the portal uses (Auth, PostgREST RPC,
// Storage, Edge Functions) on top of a real local Postgres, so the whole app can be tested
// end to end without any cloud account. Production uses real Supabase; see DEPLOY.md.
import http from 'node:http';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web');
const PORT = Number(process.env.PORT || 8787);
const DB = process.env.PGDATABASE || 'portal';
const STORE = path.join(ROOT, 'dev', `.storage-${DB}`);
const SECRET = 'local-dev-secret-not-for-production';
const ORIGIN = `http://localhost:${PORT}`;

const b64u = (b) => Buffer.from(b).toString('base64url');
function sign(payload) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64u(JSON.stringify(payload));
  const s = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}
function verify(token) {
  try {
    const [h, p, s] = String(token).split('.');
    const exp = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
    if (!s || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(exp))) return null;
    const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (claims.exp && claims.exp < Date.now() / 1000) return null;
    return claims;
  } catch { return null; }
}
export const ANON_KEY = sign({ role: 'anon', iss: 'local' });
export const SERVICE_KEY = sign({ role: 'service_role', iss: 'local' });

function lit(s) {
  const v = String(s ?? '');
  let tag;
  do { tag = 'q' + crypto.randomBytes(6).toString('hex'); } while (v.includes(tag));
  return `$${tag}$${v}$${tag}$`;
}
function psql(sql) {
  return new Promise((resolve) => {
    const ps = spawn('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', DB]);
    let out = ''; let err = '';
    ps.stdout.on('data', (d) => (out += d)); ps.stderr.on('data', (d) => (err += d));
    ps.on('close', (code) => resolve({ code, out: out.trim(), err }));
    ps.stdin.end(sql);
  });
}
function pgError(err) {
  const m = /ERROR:\s+(.*)/.exec(err);
  return m ? m[1].trim() : 'Database error';
}

async function rpc(fn, args, claims) {
  if (!/^[a-z_][a-z0-9_]*$/.test(fn)) return { status: 404, body: { message: 'Unknown function' } };
  const role = claims.role === 'service_role' ? 'service_role' : claims.role === 'authenticated' ? 'authenticated' : 'anon';
  const p = args && Object.prototype.hasOwnProperty.call(args, 'p') ? args.p : {};
  const sql = `begin; set local role ${role}; select set_config('request.jwt.claims', ${lit(JSON.stringify(claims))}, true) \\g /dev/null
select public.${fn}(${lit(JSON.stringify(p ?? {}))}::jsonb)::text; commit;`;
  const r = await psql(sql);
  if (r.code !== 0) {
    const msg = pgError(r.err);
    const status = /permission denied|42501|do not have permission|Not signed in|not assigned|Service role only|choose a new password/i.test(r.err) ? 403 : 400;
    return { status, body: { message: msg.replace(/^permission denied for function .*/, 'Permission denied') } };
  }
  const line = r.out.split('\n').filter(Boolean).pop() || 'null';
  return { status: 200, body: JSON.parse(line) };
}

async function storageAllowed(kind, objectName, claims) {
  if (claims.role === 'service_role') return true;
  if (claims.role !== 'authenticated') return false;
  const fn = kind === 'write' ? 'storage_can_write' : kind === 'admin_delete' ? 'storage_can_admin_delete' : 'storage_can_read';
  const sql = `begin; set local role authenticated; select set_config('request.jwt.claims', ${lit(JSON.stringify(claims))}, true) \\g /dev/null
select public.${fn}(${lit(objectName)}); commit;`;
  const r = await psql(sql);
  return r.code === 0 && r.out.split('\n').pop() === 't';
}

const refreshTokens = new Map();
function session(userId, email) {
  const access_token = sign({ sub: userId, role: 'authenticated', email, exp: Math.floor(Date.now() / 1000) + 3600 });
  const refresh_token = crypto.randomBytes(24).toString('hex');
  refreshTokens.set(refresh_token, { userId, email });
  return { access_token, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token, user: { id: userId, email } };
}

function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    // Over the limit: keep draining (so the client gets a proper 413 like real Supabase) but drop the bytes.
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n <= limit) chunks.push(c); });
    req.on('end', () => (n > limit ? reject(new Error('too large')) : resolve(Buffer.concat(chunks)))); req.on('error', reject);
  });
}
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS' };
function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  res.writeHead(status, { ...CORS, 'Content-Type': isBuf ? 'application/octet-stream' : 'application/json', ...headers });
  res.end(isBuf ? body : JSON.stringify(body));
}
function claimsFrom(req) {
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return verify(bearer) || verify(req.headers.apikey) || { role: 'anon' };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };

const fnCache = {};
async function edgeFunction(name) {
  if (!/^[a-z-]+$/.test(name)) return null;
  const file = path.join(ROOT, 'supabase', 'functions', '_shared', `${name}.js`);
  if (!fs.existsSync(file)) return null;
  fnCache[name] ||= (await import(pathToFileURL(file).href)).handle;
  return fnCache[name];
}
const FN_ENV = { SUPABASE_URL: ORIGIN, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, SUPABASE_ANON_KEY: ANON_KEY,
  LOGIN_EMAIL_DOMAIN: 'users.primora.app', AI_MOCK: process.env.AI_MOCK ?? '1',
  GROQ_API_KEY: process.env.GROQ_API_KEY || '', GEMINI_API_KEY: process.env.GEMINI_API_KEY || '' };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, ORIGIN);
    const p = url.pathname;
    if (req.method === 'OPTIONS') return send(res, 204, {});
    // Like PostgREST/GoTrue: a bearer token that fails verification (bad or expired) is a 401, never a silent anon fallback.
    const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (bearer && !verify(bearer) && /^\/(rest|functions|storage|auth)\/v1\//.test(p) && p !== '/auth/v1/token') {
      return send(res, 401, { message: 'JWT expired', code: 'PGRST301' });
    }

    // ---- Auth ----
    if (p === '/auth/v1/token' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString() || '{}');
      if (url.searchParams.get('grant_type') === 'password') {
        const r = await psql(`select id::text || '|' || email from auth.users where email = lower(${lit(body.email)})
          and encrypted_password = extensions.crypt(${lit(body.password)}, encrypted_password) and (banned_until is null or banned_until < now());`);
        if (!r.out) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
        const [id, email] = r.out.split('|');
        return send(res, 200, session(id, email));
      }
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        const t = refreshTokens.get(body.refresh_token);
        if (!t) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' });
        refreshTokens.delete(body.refresh_token);
        return send(res, 200, session(t.userId, t.email));
      }
      return send(res, 400, { error: 'unsupported_grant_type' });
    }
    if (p === '/auth/v1/user') {
      const c = claimsFrom(req);
      if (c.role !== 'authenticated') return send(res, 401, { message: 'Invalid JWT' });
      if (req.method === 'PUT') {
        const body = JSON.parse((await readBody(req)).toString() || '{}');
        if (!body.password || String(body.password).length < 6) return send(res, 422, { msg: 'Password should be at least 6 characters.' });
        await psql(`update auth.users set encrypted_password = extensions.crypt(${lit(body.password)}, extensions.gen_salt('bf')), updated_at = now() where id = ${lit(c.sub)}::uuid;`);
      }
      return send(res, 200, { id: c.sub, email: c.email });
    }
    if (p === '/auth/v1/logout') return send(res, 204, {});
    if (p.startsWith('/auth/v1/admin/users')) {
      if (claimsFrom(req).role !== 'service_role') return send(res, 401, { msg: 'Service role required' });
      const id = p.split('/')[5];
      const body = req.method === 'DELETE' ? {} : JSON.parse((await readBody(req)).toString() || '{}');
      if (req.method === 'POST') {
        const r = await psql(`insert into auth.users(email, encrypted_password, raw_user_meta_data) values (lower(${lit(body.email)}),
          extensions.crypt(${lit(body.password)}, extensions.gen_salt('bf')), ${lit(JSON.stringify(body.user_metadata || {}))}::jsonb) returning id;`);
        if (r.code !== 0) return send(res, 422, { msg: /duplicate/.test(r.err) ? 'A user with this email address has already been registered' : pgError(r.err) });
        return send(res, 200, { id: r.out.trim(), email: body.email });
      }
      if (req.method === 'PUT' && id) {
        if (body.password) await psql(`update auth.users set encrypted_password = extensions.crypt(${lit(body.password)}, extensions.gen_salt('bf')) where id = ${lit(id)}::uuid;`);
        return send(res, 200, { id });
      }
      if (req.method === 'DELETE' && id) { await psql(`delete from auth.users where id = ${lit(id)}::uuid;`); return send(res, 200, {}); }
      return send(res, 400, { msg: 'bad request' });
    }

    // ---- RPC ----
    if (p.startsWith('/rest/v1/rpc/') && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString() || '{}');
      const r = await rpc(p.slice('/rest/v1/rpc/'.length), body, claimsFrom(req));
      return send(res, r.status, r.body);
    }

    // ---- Storage ----
    if (p.startsWith('/storage/v1/object/')) {
      const c = claimsFrom(req);
      let rest = decodeURIComponent(p.slice('/storage/v1/object/'.length));
      if (req.method === 'DELETE' && rest === 'uploads') {
        const body = JSON.parse((await readBody(req)).toString() || '{}');
        for (const name of body.prefixes || []) {
          if (await storageAllowed('write', name, c) || await storageAllowed('admin_delete', name, c)) fs.rmSync(path.join(STORE, 'uploads', name), { force: true });
        }
        return send(res, 200, []);
      }
      if (rest.startsWith('authenticated/')) rest = rest.slice('authenticated/'.length);
      if (!rest.startsWith('uploads/')) return send(res, 404, { message: 'Bucket not found' });
      const name = rest.slice('uploads/'.length);
      if (name.includes('..')) return send(res, 400, { message: 'Invalid path' });
      const file = path.join(STORE, 'uploads', name);
      if (req.method === 'POST' || req.method === 'PUT') {
        if (!(await storageAllowed('write', name, c))) return send(res, 403, { message: 'new row violates row-level security policy' });
        let buf;
        try { buf = await readBody(req, 10 * 1024 * 1024); } catch { return send(res, 413, { message: 'The object exceeded the maximum allowed size' }); }
        // storage.sql has no UPDATE policy, so on real Supabase an upsert over an existing object is refused by RLS
        if (fs.existsSync(file)) return req.headers['x-upsert'] === 'true'
          ? send(res, 403, { message: 'new row violates row-level security policy' })
          : send(res, 409, { message: 'The resource already exists' });
        fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buf);
        return send(res, 200, { Key: `uploads/${name}` });
      }
      if (req.method === 'GET') {
        if (!(await storageAllowed('read', name, c)) || !fs.existsSync(file)) return send(res, 404, { message: 'Object not found' });
        return send(res, 200, fs.readFileSync(file));
      }
      return send(res, 405, { message: 'Method not allowed' });
    }

    // ---- static site ----
    if (p === '/config.js') {
      res.writeHead(200, { 'Content-Type': MIME['.js'] });
      return res.end(`window.PRIMORA_CONFIG = ${JSON.stringify({ SUPABASE_URL: ORIGIN, SUPABASE_ANON_KEY: ANON_KEY, LOGIN_EMAIL_DOMAIN: 'users.primora.app' })};`);
    }
    let file = path.join(WEB, p === '/' ? 'index.html' : p);
    if (!file.startsWith(WEB)) return send(res, 403, {});
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(WEB, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e);
    send(res, 500, { message: 'Local server error: ' + e.message });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`Primora portal (local) on ${ORIGIN}`));
}
