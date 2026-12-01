// 复用主站 D1 的 users / sessions 表，PBKDF2-SHA256 加盐哈希。
var ITER_DEFAULT = 5000;
var SESSION_DAYS = 30;
var COOKIE = 'sf_session';

export function json(obj, status, headers) {
  return Response.json(obj, { status: status || 200, headers: Object.assign({ 'Cache-Control': 'no-store' }, headers || {}) });
}
function toHex(buf) { var b = new Uint8Array(buf), s = ''; for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16); return s; }
function randomHex(bytes) { var a = new Uint8Array(bytes); crypto.getRandomValues(a); return toHex(a.buffer); }
async function sha256Hex(text) { return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))); }
function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 120; }
function iterOf(env) { var n = parseInt(env && env.PBKDF2_ITER, 10); return (n >= 1000 && n <= 500000) ? n : ITER_DEFAULT; }
async function hashPassword(pw, salt, env) {
  var pepper = (env && env.PEPPER) || '';
  var key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw + pepper), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: iterOf(env), hash: 'SHA-256' }, key, 256));
}
async function createSession(env, userId) {
  var token = randomHex(32);
  await env.DB.prepare("INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,datetime('now','+" + SESSION_DAYS + " days'))").bind(await sha256Hex(token), userId).run();
  return token;
}
async function destroySession(env, token) { await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256Hex(token)).run(); }
async function getUser(req, env) {
  if (!env || !env.DB) return null;
  var m = /(?:^|;\s*)sf_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.get('Cookie') || '');
  if (!m) return null;
  var h = await sha256Hex(m[1]);
  try {
    var u = await env.DB.prepare(
      "SELECT u.id,u.email,u.created_at,u.last_login_at,u.download_count FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now')"
    ).bind(h).first();
    return u || null;
  } catch (e) { return null; }
}
function cookie(req, token, maxAge) {
  var secure = false; try { secure = new URL(req.url).protocol === 'https:'; } catch (e) {}
  return COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '') + (maxAge ? '; Max-Age=' + maxAge : '');
}

async function sendResetEmail(env, to, token, origin) {
  const key = env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not configured');
  const from = env.RESEND_FROM_EMAIL || 'onboarding@resend.dev';
  const link = origin + '/?reset=' + encodeURIComponent(token);
  const html = '<div style="font-family:sans-serif;max-width:560px;margin:auto">' +
    '<h2>Wulin Arena · Password Reset</h2>' +
    '<p>We received a request to reset your password. Click the button below to choose a new one.</p>' +
    '<p><a href="' + link + '" style="background:#b8862f;color:#fff;padding:12px 22px;border-radius:6px;text-decoration:none;font-weight:bold">Reset Password</a></p>' +
    '<p style="color:#666;font-size:13px">This link expires in 30 minutes. If you did not request it, simply ignore this email.</p>' +
    '<p style="color:#999;font-size:12px">Or paste this link in your browser:<br>' + link + '</p></div>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: 'Reset your Wulin Arena password', html })
  });
  if (!res.ok) throw new Error('Email provider returned ' + res.status);
}

export async function handleAuth(path, req, env) {
  const url = new URL(req.url);
  const method = req.method;

  if (path === '/api/auth/me' && method === 'GET') {
    const u = await getUser(req, env);
    return json({ ok: !!u, user: u });
  }
  if (path === '/api/auth/register' && method === 'POST') {
    let body; try { body = await req.json(); } catch (e) { return json({ ok: false, error: 'Invalid request' }, 400); }
    const email = String(body.email || '').trim().toLowerCase();
    const pw = String(body.password || '');
    if (!validEmail(email)) return json({ ok: false, error: 'Invalid email address' }, 400);
    if (pw.length < 6 || pw.length > 64) return json({ ok: false, error: 'Password must be 6-64 characters' }, 400);
    try {
      const exist = await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(email).first();
      if (exist) return json({ ok: false, error: 'Email already registered' }, 409);
      const salt = randomHex(16);
      const hash = await hashPassword(pw, salt, env);
      const r = await env.DB.prepare('INSERT INTO users (email,pass_hash,salt) VALUES (?,?,?) RETURNING id').bind(email, hash, salt).first();
      const uid = r.id;
      await env.DB.prepare('INSERT OR IGNORE INTO arena_stats (user_id) VALUES (?)').bind(uid).run().catch(() => {});
      const token = await createSession(env, uid);
      return json({ ok: true, user: { id: uid, email } }, 200, { 'Set-Cookie': cookie(req, token, SESSION_DAYS * 86400) });
    } catch (e) { return json({ ok: false, error: 'Registration failed: ' + (e.message || 'Unknown error') }, 500); }
  }
  if (path === '/api/auth/login' && method === 'POST') {
    let body; try { body = await req.json(); } catch (e) { return json({ ok: false, error: 'Invalid request' }, 400); }
    const email = String(body.email || '').trim().toLowerCase();
    const pw = String(body.password || '');
    const u = await env.DB.prepare('SELECT id,email,pass_hash,salt FROM users WHERE email=?').bind(email).first();
    if (!u) return json({ ok: false, error: 'Invalid email or password' }, 401);
    const hash = await hashPassword(pw, u.salt, env);
    if (hash.length !== u.pass_hash.length) return json({ ok: false, error: 'Invalid email or password' }, 401);
    let diff = 0; for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ u.pass_hash.charCodeAt(i);
    if (diff !== 0) return json({ ok: false, error: 'Invalid email or password' }, 401);
    await env.DB.prepare('UPDATE users SET last_login_at=datetime(\'now\') WHERE id=?').bind(u.id).run();
    const token = await createSession(env, u.id);
    return json({ ok: true, user: { id: u.id, email: u.email } }, 200, { 'Set-Cookie': cookie(req, token, SESSION_DAYS * 86400) });
  }
  if (path === '/api/auth/forgot' && method === 'POST') {
    let body; try { body = await req.json(); } catch (e) { return json({ ok: false, error: 'Invalid request' }, 400); }
    const email = String(body.email || '').trim().toLowerCase();
    // Always answer the same way so the endpoint cannot be used to enumerate accounts.
    const generic = json({ ok: true, message: 'If the account exists, a reset link has been sent.' });
    if (!validEmail(email)) return generic;
    const u = await env.DB.prepare('SELECT id,email FROM users WHERE email=?').bind(email).first();
    if (!u) return generic;
    const recent = await env.DB.prepare("SELECT token_hash FROM arena_password_resets WHERE user_id=? AND created_at>datetime('now','-60 seconds') LIMIT 1").bind(u.id).first();
    if (recent) return generic;
    const token = randomHex(32);
    try {
      await env.DB.prepare('INSERT INTO arena_password_resets (token_hash,user_id,expires_at) VALUES (?,?,?)')
        .bind(await sha256Hex(token), u.id, Date.now() + 30 * 60 * 1000).run();
      await sendResetEmail(env, u.email, token, new URL(req.url).origin);
    } catch (e) {
      console.error('Password reset email failed: ' + (e && e.message));
      return json({ ok: false, error: 'Could not send the email. Please try again later.' }, 500);
    }
    return generic;
  }
  if (path === '/api/auth/reset' && method === 'POST') {
    let body; try { body = await req.json(); } catch (e) { return json({ ok: false, error: 'Invalid request' }, 400); }
    const token = String(body.token || '').trim();
    const pw = String(body.password || '');
    if (!/^[a-f0-9]{64}$/.test(token)) return json({ ok: false, error: 'Reset link is invalid or has expired' }, 400);
    if (pw.length < 6 || pw.length > 64) return json({ ok: false, error: 'Password must be 6-64 characters' }, 400);
    const th = await sha256Hex(token);
    const rec = await env.DB.prepare('SELECT user_id FROM arena_password_resets WHERE token_hash=? AND used=0 AND expires_at>?')
      .bind(th, Date.now()).first();
    if (!rec) return json({ ok: false, error: 'Reset link is invalid or has expired' }, 400);
    const salt = randomHex(16);
    const hash = await hashPassword(pw, salt, env);
    await env.DB.prepare('UPDATE users SET pass_hash=?,salt=? WHERE id=?').bind(hash, salt, rec.user_id).run();
    await env.DB.prepare('UPDATE arena_password_resets SET used=1 WHERE token_hash=?').bind(th).run();
    // Revoke every existing session, then sign the user in with a fresh one.
    await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(rec.user_id).run();
    const session = await createSession(env, rec.user_id);
    const u = await env.DB.prepare('SELECT id,email FROM users WHERE id=?').bind(rec.user_id).first();
    return json({ ok: true, user: { id: u.id, email: u.email } }, 200, { 'Set-Cookie': cookie(req, session, SESSION_DAYS * 86400) });
  }
  if (path === '/api/auth/logout' && method === 'POST') {
    var m = /(?:^|;\s*)sf_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.get('Cookie') || '');
    if (m) await destroySession(env, m[1]);
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, '', -1) });
  }
  return null;
}

export async function requireUser(req, env) { return getUser(req, env); }
