require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const session = require('express-session');
const path = require('path');
const net = require('net');
const dns = require('dns').promises;
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const { Pool } = require('pg');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const HOST = process.env.HOST || '127.0.0.1';

// Optional PostgreSQL workspace persistence. For Supabase, trust its project CA
// certificate explicitly instead of disabling TLS certificate verification.
// Download the certificate from Supabase > Database > Settings > SSL Configuration.
const supabaseCaPath = process.env.SUPABASE_CA_CERT_PATH
  ? path.resolve(ROOT, process.env.SUPABASE_CA_CERT_PATH)
  : path.join(ROOT, 'database', 'prod-ca-2021.crt');
const supabaseCa = process.env.PGSSL === 'true' && fs.existsSync(supabaseCaPath)
  ? fs.readFileSync(supabaseCaPath, 'utf8')
  : null;
if (process.env.DATABASE_URL && process.env.PGSSL === 'true' && !supabaseCa) {
  console.warn('Supabase TLS: CA certificate not found. Download the project CA certificate and save it to ' + supabaseCaPath + '. Database connections will fail closed until it is installed.');
}
const workspacePool = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ...(process.env.PGSSL === 'true' ? {
    ssl: {
      ca: supabaseCa || undefined,
      rejectUnauthorized: true
    }
  } : {}),
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
}) : null;
let workspaceSchemaReady = null;
if (workspacePool) workspacePool.on('error', error => console.error('PostgreSQL pool error:', error.message));
async function ensureWorkspaceSchema() {
  if (!workspacePool) return false;
  if (!workspaceSchemaReady) workspaceSchemaReady = (async () => {
    await workspacePool.query(`
      CREATE TABLE IF NOT EXISTS avenor_users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT,
        email_verified_at TIMESTAMPTZ,
        account_type TEXT NOT NULL DEFAULT 'individual' CHECK (account_type IN ('individual','team')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','pending')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS avenor_workspaces (
        user_email TEXT PRIMARY KEY,
        history JSONB NOT NULL DEFAULT '[]'::jsonb,
        cases JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE avenor_workspaces ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES avenor_users(id);
      ALTER TABLE avenor_workspaces ADD COLUMN IF NOT EXISTS organization_id UUID;
      CREATE UNIQUE INDEX IF NOT EXISTS avenor_workspaces_owner_unique
        ON avenor_workspaces(owner_user_id) WHERE owner_user_id IS NOT NULL AND organization_id IS NULL;
      CREATE INDEX IF NOT EXISTS avenor_workspaces_org_idx ON avenor_workspaces(organization_id);
    `);
    return true;
  })().catch(error => { workspaceSchemaReady = null; throw error; });
  return workspaceSchemaReady;
}
const SESSION_SECRET = process.env.AVENOR_SESSION_SECRET || '';

// This build is intentionally restricted to a local, single-user workspace.
// Do not expose it on a public interface until a production deployment review is complete.
if (!['127.0.0.1', '::1', 'localhost'].includes(HOST)) {
  throw new Error('AVENOR single-user mode must bind to localhost only. Do not expose it publicly.');
}
if (SESSION_SECRET.length < 32 || SESSION_SECRET.includes('replace-with-')) {
  throw new Error('AVENOR_SESSION_SECRET is missing or too short. Run npm run setup-admin to generate a secure session secret.');
}

app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: '2mb' }));
// PostgreSQL-backed session storage. Migration 006 creates the backing table.
// The separate avenor_sessions table still enforces one active login per account.
if (!workspacePool) {
  throw new Error('PostgreSQL is required for AVENOR account sessions. Configure DATABASE_URL and run migrations 001–006.');
}
class PostgresSessionStore extends session.Store {
  constructor(pool) { super(); this.pool = pool; }
  get(sid, callback) {
    this.pool.query('SELECT sess FROM avenor_http_sessions WHERE sid=$1 AND expire>NOW()', [sid])
      .then(result => callback(null, result.rows[0]?.sess || null))
      .catch(error => callback(error));
  }
  set(sid, sess, callback = () => {}) {
    const expires = sess.cookie?.expires ? new Date(sess.cookie.expires) : new Date(Date.now() + (sess.cookie?.maxAge || 8 * 60 * 60 * 1000));
    this.pool.query(`INSERT INTO avenor_http_sessions(sid,sess,expire) VALUES($1,$2::jsonb,$3)
      ON CONFLICT(sid) DO UPDATE SET sess=EXCLUDED.sess,expire=EXCLUDED.expire`, [sid, JSON.stringify(sess), expires])
      .then(() => callback(null)).catch(callback);
  }
  destroy(sid, callback = () => {}) {
    this.pool.query('DELETE FROM avenor_http_sessions WHERE sid=$1', [sid]).then(() => callback(null)).catch(callback);
  }
  touch(sid, sess, callback = () => {}) {
    const expires = sess.cookie?.expires ? new Date(sess.cookie.expires) : new Date(Date.now() + (sess.cookie?.maxAge || 8 * 60 * 60 * 1000));
    this.pool.query('UPDATE avenor_http_sessions SET expire=$2 WHERE sid=$1', [sid, expires]).then(() => callback(null)).catch(callback);
  }
  clear(callback = () => {}) { this.pool.query('DELETE FROM avenor_http_sessions').then(() => callback(null)).catch(callback); }
  length(callback) { this.pool.query('SELECT COUNT(*)::int AS count FROM avenor_http_sessions').then(r => callback(null, r.rows[0].count)).catch(callback); }
  all(callback) { this.pool.query('SELECT sid,sess FROM avenor_http_sessions WHERE expire>NOW()').then(r => callback(null, r.rows.map(x => ({...x.sess, id:x.sid})))).catch(callback); }
}
app.use(session({
  name: 'avenor.sid', secret: SESSION_SECRET, store: new PostgresSessionStore(workspacePool),
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 60 * 60 * 1000, path: '/', priority: 'high' }
}));
app.use('/api/', rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  next();
});

// Same-origin protection for all state-changing API requests. Browser fetch requests
// from this application include Origin; reject cross-origin or missing-origin mutations.
app.use('/api', (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const origin = req.get('origin');
  const expectedOrigin = `${req.protocol}://${req.get('host')}`;
  if (!origin || origin !== expectedOrigin) {
    return res.status(403).json({ error: 'Request origin could not be verified. Refresh AVENOR and try again.' });
  }
  next();
});

function passwordMatches(password, stored) {
  if (typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

const AUTH_MODE = String(process.env.AUTH_MODE || 'legacy').toLowerCase();
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || '';
function supabaseConfigured() { return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY); }
async function supabaseRequest(route, options = {}) {
  if (!supabaseConfigured()) throw new Error('Supabase Auth is not configured. Check SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in .env.');
  const response = await fetch(`${SUPABASE_URL}/auth/v1/${route}`, {
    ...options,
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload.msg || payload.message || payload.error_description || payload.error || 'Supabase authentication request failed.';
    throw new Error(String(message).slice(0, 240));
  }
  return payload;
}
async function ensureIndividualUser(user) {
  if (!workspacePool) throw new Error('PostgreSQL is required for private account workspaces. Configure DATABASE_URL before using individual accounts.');
  await ensureWorkspaceSchema();
  const email = String(user.email || '').trim().toLowerCase();
  if (!email || !user.id) throw new Error('Supabase did not return a valid account identity.');
  const result = await workspacePool.query(
    `INSERT INTO avenor_users (email, email_verified_at, account_type, status)
     VALUES ($1, NOW(), 'individual', 'active')
     ON CONFLICT (email) DO UPDATE SET
       email_verified_at = COALESCE(avenor_users.email_verified_at, EXCLUDED.email_verified_at),
       updated_at = NOW()
     RETURNING id, status`, [email]
  );
  const row = result.rows[0];
  if (!row || row.status !== 'active') throw new Error('This AVENOR account is not active. Contact the platform administrator.');
  // Attach an existing same-email single-user workspace to this verified account once.
  await workspacePool.query(
    `UPDATE avenor_workspaces SET owner_user_id = $1
     WHERE lower(user_email) = $2 AND owner_user_id IS NULL AND organization_id IS NULL`,
    [row.id, email]
  );
  return row.id;
}
function setAuthenticatedSession(req, user, tokens, callback, internalUserId) {
  req.session.regenerate(err => {
    if (err) return callback(err);
    req.session.authenticated = true;
    req.session.user = String(user.email || '').trim().toLowerCase();
    req.session.userId = internalUserId || null;
    req.session.emailVerified = Boolean(user.email_confirmed_at || user.confirmed_at);
    req.session.authProvider = 'supabase';
    req.session.supabaseAccessToken = tokens.access_token;
    req.session.supabaseRefreshToken = tokens.refresh_token;
    req.session.supabaseUserId = user.id;
    req.session.save(async saveError => {
      if (saveError) return callback(saveError);
      try { await registerSingleActiveSession(internalUserId, req.sessionID); callback(null); }
      catch (sessionError) { req.session.destroy(() => callback(sessionError)); }
    });
  });
}

function sessionFingerprint(sessionId) {
  return crypto.createHash('sha256').update(String(sessionId)).digest('hex');
}
async function registerSingleActiveSession(userId, sessionId) {
  if (!workspacePool || !userId || !sessionId) throw new Error('Persistent session storage is required.');
  await workspacePool.query(
    `INSERT INTO avenor_sessions (user_id, session_hash, expires_at, created_at, last_seen_at)
     VALUES ($1,$2,NOW()+INTERVAL '8 hours',NOW(),NOW())
     ON CONFLICT (user_id) DO UPDATE SET session_hash=EXCLUDED.session_hash,
       expires_at=EXCLUDED.expires_at, created_at=NOW(), last_seen_at=NOW()`,
    [userId, sessionFingerprint(sessionId)]
  );
}
async function requireCurrentAccountSession(req, res, next) {
  if (!req.session?.authenticated || req.session.authProvider !== 'supabase') return next();
  if (!workspacePool || !req.session.userId) return res.status(503).json({ error: 'Secure account sessions require PostgreSQL. Sign in again after the database is available.' });
  try {
    const result = await workspacePool.query(
      `UPDATE avenor_sessions SET last_seen_at=NOW()
       WHERE user_id=$1 AND session_hash=$2 AND expires_at>NOW() RETURNING user_id`,
      [req.session.userId, sessionFingerprint(req.sessionID)]
    );
    if (!result.rowCount) {
      req.session.destroy(() => {});
      res.clearCookie('avenor.sid', { httpOnly:true, sameSite:'strict', secure:process.env.NODE_ENV==='production' });
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'This account was signed in elsewhere. Sign in again to continue.' });
      return res.redirect('/login.html');
    }
    next();
  } catch (error) {
    console.error('Session validation failed:', error.message);
    res.status(503).json({ error: 'Could not validate your secure session. Try again shortly.' });
  }
}
app.use(requireCurrentAccountSession);
app.get('/api/auth/status', (req, res) => res.json({ authenticated: Boolean(req.session?.authenticated), mode: AUTH_MODE }));
app.post('/api/auth/register', rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false }), async (req, res) => {
  if (AUTH_MODE !== 'supabase') return res.status(404).json({ error: 'Registration is not enabled in the current authentication mode.' });
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (password.length < 12 || password.length > 128 ||
        !/[A-Z]/.test(password) || !/[a-z]/.test(password) ||
        !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      return res.status(400).json({ error: 'Password must be 12–128 characters and include uppercase, lowercase, a number, and a special character.' });
    }
    const redirect = `${req.protocol}://${req.get('host')}/auth/confirm`;
    await supabaseRequest(`signup?redirect_to=${encodeURIComponent(redirect)}`, { method: 'POST', body: JSON.stringify({ email, password }) });
    res.json({ ok: true, message: 'Account request received. Check your email for the verification link. You can sign in after confirming your address.' });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});
app.get('/auth/confirm', async (req, res) => {
  if (AUTH_MODE !== 'supabase') return res.redirect('/login.html');
  try {
    const tokenHash = String(req.query.token_hash || '');
    const type = String(req.query.type || 'signup');
    if (!tokenHash || !['signup', 'email', 'magiclink'].includes(type)) throw new Error('This verification link is invalid or expired. Request a new one.');
    const result = await supabaseRequest('verify', { method: 'POST', body: JSON.stringify({ token_hash: tokenHash, type }) });
    if (!result.access_token || !result.refresh_token || !result.user?.email) throw new Error('Email verification succeeded but no sign-in session was returned. Return to login and sign in.');
    const internalUserId = await ensureIndividualUser(result.user);
    setAuthenticatedSession(req, result.user, result, err => {
      if (err) return res.status(500).send('Your email was verified, but AVENOR could not create a session. Return to the login page and sign in.');
      res.redirect('/index.html');
    }, internalUserId);
  } catch (error) {
    res.status(400).send(`<main style="font:16px system-ui;max-width:560px;margin:12vh auto;padding:24px;color:#eaf2fb;background:#0d1929;border-radius:12px"><h1>AVENOR email verification</h1><p>${String(error.message).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</p><a style="color:#55c8ff" href="/login.html">Return to sign in</a></main>`);
  }
});
app.post('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false }), async (req, res, next) => {
  if (AUTH_MODE === 'supabase') {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!email || !password) return res.status(400).json({ error: 'Enter your email and password.' });
      const result = await supabaseRequest('token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) });
      if (!result.access_token || !result.refresh_token || !result.user?.email) return res.status(401).json({ error: 'Email or password is incorrect, or email verification is still pending.' });
      const internalUserId = await ensureIndividualUser(result.user);
      return setAuthenticatedSession(req, result.user, result, err => err ? next(err) : res.json({ ok: true }), internalUserId);
    } catch (error) {
      const message = /confirm|verified|email not confirmed/i.test(error.message) ? 'Please verify your email address before signing in.' : 'Email or password is incorrect.';
      return res.status(401).json({ error: message });
    }
  }

  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const expectedEmail = String(process.env.AVENOR_ADMIN_EMAIL || '').trim().toLowerCase();
  const hash = process.env.AVENOR_ADMIN_PASSWORD_HASH || '';
  if (!expectedEmail || !hash || !passwordMatches(password, hash) || email !== expectedEmail) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  req.session.regenerate(err => {
    if (err) return next(err);
    req.session.authenticated = true;
    req.session.user = expectedEmail;
    req.session.save(saveErr => saveErr ? next(saveErr) : res.json({ ok: true }));
  });
});
app.post('/api/auth/logout', async (req, res, next) => {
  try {
    if (req.session?.authProvider === 'supabase' && workspacePool && req.session.userId) {
      await workspacePool.query('DELETE FROM avenor_sessions WHERE user_id=$1 AND session_hash=$2', [req.session.userId, sessionFingerprint(req.sessionID)]);
    }
    if (req.session?.authProvider === 'supabase' && req.session.supabaseAccessToken) {
      await supabaseRequest('logout', { method: 'POST', headers: { Authorization: `Bearer ${req.session.supabaseAccessToken}` }, body: '{}' });
    }
  } catch (error) { console.warn('Supabase sign-out notice:', error.message); }
  req.session.destroy(err => {
    if (err) return next(err);
    res.clearCookie('avenor.sid', { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' });
    res.json({ ok: true });
  });
});
function requireAuth(req, res, next) {
  if (req.session?.authenticated) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Please sign in to access AVENOR.' });
  return res.redirect('/login.html');
}
app.use('/api', (req, res, next) => {
  if (req.path === '/auth/status' || req.path === '/auth/login' || req.path === '/auth/logout') return next();
  return requireAuth(req, res, next);
});


// Organization and invitation APIs. All authorization is enforced server-side.
function requireVerifiedSupabaseAccount(req, res, next) {
  if (AUTH_MODE !== 'supabase' || req.session?.authProvider !== 'supabase' || !req.session?.userId) {
    return res.status(403).json({ error: 'A Supabase-authenticated account is required.' });
  }
  if (!req.session.emailVerified) return res.status(403).json({ error: 'Verify your email address before using team features.' });
  if (!workspacePool) return res.status(503).json({ error: 'Team features require the PostgreSQL database.' });
  next();
}
async function getActiveMembership(client, organizationId, userId) {
  const result = await client.query(
    `SELECT m.id, m.role, m.status, o.name, o.slug, o.status AS organization_status
     FROM avenor_memberships m JOIN avenor_organizations o ON o.id = m.organization_id
     WHERE m.organization_id = $1 AND m.user_id = $2 AND m.status = 'active'`,
    [organizationId, userId]
  );
  const membership = result.rows[0];
  return membership && membership.organization_status === 'active' ? membership : null;
}
function canManageOrganization(role) { return role === 'owner' || role === 'admin'; }

function canWriteInvestigations(role) { return ['owner','admin','analyst'].includes(role); }
function hashCasePassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyCasePassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (expected.length !== 64 || salt.length !== 16) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(expected, actual);
}
async function getCaseContext(client, caseId, userId) {
  const result = await client.query(
    `SELECT c.*, m.role FROM avenor_cases c
     LEFT JOIN avenor_memberships m ON m.organization_id=c.organization_id AND m.user_id=$2 AND m.status='active'
     WHERE c.id=$1 AND ((c.owner_user_id=$2 AND c.organization_id IS NULL) OR (c.organization_id IS NOT NULL AND m.user_id=$2))`,
    [caseId, userId]
  );
  return result.rows[0] || null;
}
app.get('/api/organizations', requireVerifiedSupabaseAccount, async (req, res) => {
  try {
    const result = await workspacePool.query(
      `SELECT o.id, o.name, o.slug, m.role, m.created_at AS joined_at,
              (SELECT COUNT(*)::int FROM avenor_memberships x WHERE x.organization_id=o.id AND x.status='active') AS member_count
       FROM avenor_memberships m JOIN avenor_organizations o ON o.id=m.organization_id
       WHERE m.user_id=$1 AND m.status='active' AND o.status='active' ORDER BY o.created_at`,
      [req.session.userId]
    );
    res.json({ organizations: result.rows });
  } catch (error) { console.error('Organization list failed:', error.message); res.status(503).json({ error: 'Could not load organizations.' }); }
});
app.post('/api/organizations', requireVerifiedSupabaseAccount, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (name.length < 2 || name.length > 120) return res.status(400).json({ error: 'Organization name must be 2–120 characters.' });
  const slugBase = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'organization';
  const client = await workspacePool.connect();
  try {
    await client.query('BEGIN');
    const user = await client.query(`SELECT id, email, status FROM avenor_users WHERE id=$1 FOR UPDATE`, [req.session.userId]);
    if (!user.rows[0] || user.rows[0].status !== 'active') throw new Error('Your AVENOR account is not active.');
    const slug = `${slugBase}-${crypto.randomBytes(3).toString('hex')}`;
    const org = await client.query(
      `INSERT INTO avenor_organizations (name, slug, created_by) VALUES ($1,$2,$3) RETURNING id,name,slug,created_at`,
      [name, slug, req.session.userId]
    );
    await client.query(
      `INSERT INTO avenor_memberships (organization_id,user_id,role,status) VALUES ($1,$2,'owner','active')`,
      [org.rows[0].id, req.session.userId]
    );
    await client.query(
      `INSERT INTO avenor_audit_logs (actor_user_id,organization_id,event_type,target_type,target_id)
       VALUES ($1,$2,'organization.created','organization',$3)`,
      [req.session.userId, org.rows[0].id, String(org.rows[0].id)]
    );
    await client.query('COMMIT');
    res.status(201).json({ organization: { ...org.rows[0], role: 'owner', member_count: 1 } });
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>{});
    console.error('Organization create failed:', error.message);
    res.status(400).json({ error: error.message || 'Could not create organization.' });
  } finally { client.release(); }
});
app.get('/api/organizations/:organizationId/members', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const membership = await getActiveMembership(workspacePool, req.params.organizationId, req.session.userId);
    if (!membership) return res.status(404).json({ error: 'Organization not found or you are not a member.' });
    const [members, invitations] = await Promise.all([
      workspacePool.query(
        `SELECT u.id,u.email,m.role,m.created_at AS joined_at FROM avenor_memberships m
         JOIN avenor_users u ON u.id=m.user_id WHERE m.organization_id=$1 AND m.status='active'
         ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'analyst' THEN 2 ELSE 3 END,u.email`, [req.params.organizationId]),
      canManageOrganization(membership.role) ? workspacePool.query(
        `SELECT id,email,role,expires_at,created_at FROM avenor_invitations
         WHERE organization_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>NOW() ORDER BY created_at DESC`, [req.params.organizationId]) : Promise.resolve({ rows: [] })
    ]);
    res.json({ organization: { id:req.params.organizationId,name:membership.name,slug:membership.slug,role:membership.role }, members:members.rows, invitations:invitations.rows });
  } catch (error) { console.error('Organization members failed:',error.message); res.status(503).json({error:'Could not load organization members.'}); }
});
app.post('/api/organizations/:organizationId/invitations', requireVerifiedSupabaseAccount, async (req,res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const role = String(req.body?.role || 'analyst').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:'Enter a valid email address.'});
  if (!['admin','analyst','viewer'].includes(role)) return res.status(400).json({error:'Choose Admin, Analyst or Viewer.'});
  const client = await workspacePool.connect();
  try {
    await client.query('BEGIN');
    const membership = await getActiveMembership(client, req.params.organizationId, req.session.userId);
    if (!membership || !canManageOrganization(membership.role)) { await client.query('ROLLBACK'); return res.status(403).json({error:'Only organization owners and admins can invite members.'}); }
    const existing = await client.query(
      `SELECT 1 FROM avenor_memberships m JOIN avenor_users u ON u.id=m.user_id
       WHERE m.organization_id=$1 AND lower(u.email)=$2 AND m.status='active'`, [req.params.organizationId,email]);
    if (existing.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({error:'This email is already an active organization member.'}); }
    await client.query(`UPDATE avenor_invitations SET revoked_at=NOW() WHERE organization_id=$1 AND lower(email)=$2 AND accepted_at IS NULL AND revoked_at IS NULL`,[req.params.organizationId,email]);
    const token=crypto.randomBytes(32).toString('base64url');
    const tokenHash=crypto.createHash('sha256').update(token).digest('hex');
    const invitation=await client.query(
      `INSERT INTO avenor_invitations (organization_id,email,role,token_hash,invited_by,expires_at)
       VALUES ($1,$2,$3,$4,$5,NOW()+INTERVAL '7 days') RETURNING id,email,role,expires_at`,
      [req.params.organizationId,email,role,tokenHash,req.session.userId]);
    await client.query(`INSERT INTO avenor_audit_logs (actor_user_id,organization_id,event_type,target_type,target_id,details)
      VALUES ($1,$2,'invitation.created','invitation',$3,jsonb_build_object('email',$4::text,'role',$5::text))`,[req.session.userId,req.params.organizationId,invitation.rows[0].id,email,role]);
    await client.query('COMMIT');
    const base=`${req.protocol}://${req.get('host')}`;
    // The link is bound to the exact invited email and is useless without that email's verified login.
    res.status(201).json({invitation:invitation.rows[0],inviteUrl:`${base}/organization.html?invite=${encodeURIComponent(token)}`,delivery:'manual',message:'Copy this link and send it to the invited email address. Email delivery is not configured in this free/local setup.'});
  } catch(error) { await client.query('ROLLBACK').catch(()=>{}); console.error('Invitation create failed:',error.message); res.status(400).json({error:'Could not create invitation.'}); }
  finally { client.release(); }
});
app.post('/api/invitations/accept', requireVerifiedSupabaseAccount, async (req,res) => {
  const token=String(req.body?.token || '');
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return res.status(400).json({error:'Invitation link is invalid or expired.'});
  const tokenHash=crypto.createHash('sha256').update(token).digest('hex');
  const client=await workspacePool.connect();
  try {
    await client.query('BEGIN');
    const invite=await client.query(
      `SELECT i.*,o.status AS organization_status FROM avenor_invitations i
       JOIN avenor_organizations o ON o.id=i.organization_id WHERE i.token_hash=$1 FOR UPDATE OF i`,[tokenHash]);
    const row=invite.rows[0];
    if (!row || row.accepted_at || row.revoked_at || new Date(row.expires_at)<=new Date() || row.organization_status!=='active') {
      await client.query('ROLLBACK'); return res.status(400).json({error:'Invitation link is invalid, expired, or has been revoked.'});
    }
    const account=await client.query(`SELECT email,status FROM avenor_users WHERE id=$1`,[req.session.userId]);
    if (!account.rows[0] || account.rows[0].status!=='active' || account.rows[0].email.toLowerCase()!==row.email.toLowerCase() || req.session.user.toLowerCase()!==row.email.toLowerCase()) {
      await client.query('ROLLBACK'); return res.status(403).json({error:'Sign in with the exact verified email address this invitation was sent to.'});
    }
    await client.query(
      `INSERT INTO avenor_memberships (organization_id,user_id,role,status) VALUES ($1,$2,$3,'active')
       ON CONFLICT (organization_id,user_id) DO UPDATE SET role=EXCLUDED.role,status='active'`,
      [row.organization_id,req.session.userId,row.role]);
    await client.query(`UPDATE avenor_invitations SET accepted_at=NOW() WHERE id=$1`,[row.id]);
    await client.query(`INSERT INTO avenor_audit_logs (actor_user_id,organization_id,event_type,target_type,target_id)
      VALUES ($1,$2,'invitation.accepted','invitation',$3)`,[req.session.userId,row.organization_id,row.id]);
    await client.query('COMMIT');
    res.json({ok:true,organizationId:row.organization_id,role:row.role});
  } catch(error) { await client.query('ROLLBACK').catch(()=>{}); console.error('Invitation acceptance failed:',error.message); res.status(400).json({error:'Could not accept this invitation.'}); }
  finally { client.release(); }
});
app.delete('/api/organizations/:organizationId/invitations/:invitationId', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const membership=await getActiveMembership(workspacePool,req.params.organizationId,req.session.userId);
    if (!membership || !canManageOrganization(membership.role)) return res.status(403).json({error:'Only owners and admins can revoke invitations.'});
    const result=await workspacePool.query(
      `UPDATE avenor_invitations SET revoked_at=NOW() WHERE id=$1 AND organization_id=$2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id`,
      [req.params.invitationId,req.params.organizationId]);
    if (!result.rowCount) return res.status(404).json({error:'Pending invitation not found.'});
    await workspacePool.query(`INSERT INTO avenor_audit_logs (actor_user_id,organization_id,event_type,target_type,target_id) VALUES ($1,$2,'invitation.revoked','invitation',$3)`,[req.session.userId,req.params.organizationId,req.params.invitationId]);
    res.json({ok:true});
  } catch(error) { console.error('Invitation revoke failed:',error.message); res.status(503).json({error:'Could not revoke invitation.'}); }
});
app.patch('/api/organizations/:organizationId/members/:memberId/role', requireVerifiedSupabaseAccount, async (req,res) => {
  const role=String(req.body?.role||'').toLowerCase();
  if (!['admin','analyst','viewer'].includes(role)) return res.status(400).json({error:'Choose Admin, Analyst or Viewer.'});
  try {
    const actor=await getActiveMembership(workspacePool,req.params.organizationId,req.session.userId);
    if (!actor || !canManageOrganization(actor.role)) return res.status(403).json({error:'Only owners and admins can change member roles.'});
    const target=await workspacePool.query(`SELECT role FROM avenor_memberships WHERE organization_id=$1 AND user_id=$2 AND status='active'`,[req.params.organizationId,req.params.memberId]);
    if (!target.rowCount) return res.status(404).json({error:'Active member not found.'});
    if (target.rows[0].role==='owner') return res.status(403).json({error:'The organization owner role cannot be changed here.'});
    if (actor.role==='admin' && target.rows[0].role==='admin') return res.status(403).json({error:'Admins cannot change another admin role.'});
    await workspacePool.query(`UPDATE avenor_memberships SET role=$1 WHERE organization_id=$2 AND user_id=$3`,[role,req.params.organizationId,req.params.memberId]);
    await workspacePool.query(`INSERT INTO avenor_audit_logs (actor_user_id,organization_id,event_type,target_type,target_id,details) VALUES ($1,$2,'member.role_changed','user',$3,jsonb_build_object('role',$4::text))`,[req.session.userId,req.params.organizationId,req.params.memberId,role]);
    res.json({ok:true,role});
  } catch(error) { console.error('Member role update failed:',error.message); res.status(503).json({error:'Could not update member role.'}); }
});

app.delete('/api/organizations/:organizationId/members/:memberId', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const actor=await getActiveMembership(workspacePool,req.params.organizationId,req.session.userId);
    if (!actor || !canManageOrganization(actor.role)) return res.status(403).json({error:'Only owners and admins can manage members.'});
    const target=await workspacePool.query(`SELECT role FROM avenor_memberships WHERE organization_id=$1 AND user_id=$2 AND status='active'`,[req.params.organizationId,req.params.memberId]);
    if (!target.rowCount) return res.status(404).json({error:'Active member not found.'});
    if (target.rows[0].role==='owner') return res.status(403).json({error:'The organization owner cannot be removed.'});
    if (actor.role==='admin' && target.rows[0].role==='admin') return res.status(403).json({error:'Admins cannot remove another admin.'});
    await workspacePool.query(`UPDATE avenor_memberships SET status='suspended' WHERE organization_id=$1 AND user_id=$2`,[req.params.organizationId,req.params.memberId]);
    await workspacePool.query(`INSERT INTO avenor_audit_logs (actor_user_id,organization_id,event_type,target_type,target_id) VALUES ($1,$2,'member.removed','user',$3)`,[req.session.userId,req.params.organizationId,req.params.memberId]);
    res.json({ok:true});
  } catch(error) { console.error('Member removal failed:',error.message); res.status(503).json({error:'Could not remove member.'}); }
});


// Organization case APIs: organization membership is necessary but not sufficient;
// each case also requires an explicit case-access grant and a case-password unlock.
app.get('/api/organizations/:organizationId/cases', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const membership=await getActiveMembership(workspacePool,req.params.organizationId,req.session.userId);
    if (!membership) return res.status(404).json({error:'Organization not found or you are not a member.'});
    const result=await workspacePool.query(
      `SELECT c.id,c.name,c.created_at,c.updated_at,c.created_by,
        EXISTS(SELECT 1 FROM avenor_case_access a WHERE a.case_id=c.id AND a.user_id=$2) AS has_access
       FROM avenor_cases c WHERE c.organization_id=$1
       AND ($3::text IN ('owner','admin') OR EXISTS(SELECT 1 FROM avenor_case_access a WHERE a.case_id=c.id AND a.user_id=$2))
       ORDER BY c.updated_at DESC`,[req.params.organizationId,req.session.userId,membership.role]);
    res.json({cases:result.rows});
  } catch(error) { console.error('Organization cases failed:',error.message); res.status(503).json({error:'Could not load cases.'}); }
});
app.post('/api/organizations/:organizationId/cases', requireVerifiedSupabaseAccount, async (req,res) => {
  const name=String(req.body?.name||'').trim(); const password=String(req.body?.password||'');
  if (name.length<1 || name.length>200) return res.status(400).json({error:'Case name must be 1–200 characters.'});
  if (password.length<12 || password.length>128) return res.status(400).json({error:'Case password must be 12–128 characters.'});
  try {
    const membership=await getActiveMembership(workspacePool,req.params.organizationId,req.session.userId);
    if (!membership || !canWriteInvestigations(membership.role)) return res.status(403).json({error:'Your role cannot create cases.'});
    const client=await workspacePool.connect();
    try {
      await client.query('BEGIN');
      const created=await client.query(`INSERT INTO avenor_cases (organization_id,name,created_by) VALUES ($1,$2,$3) RETURNING id,name,created_at`,[req.params.organizationId,name,req.session.userId]);
      const caseId=created.rows[0].id;
      await client.query(`INSERT INTO avenor_case_access (case_id,user_id,granted_by) VALUES ($1,$2,$2)`,[caseId,req.session.userId]);
      await client.query(`INSERT INTO avenor_case_passwords (case_id,password_hash,changed_by) VALUES ($1,$2,$3)`,[caseId,hashCasePassword(password),req.session.userId]);
      await client.query(`INSERT INTO avenor_audit_logs (actor_user_id,organization_id,event_type,target_type,target_id) VALUES ($1,$2,'case.created','case',$3)`,[req.session.userId,req.params.organizationId,caseId]);
      await client.query('COMMIT'); res.status(201).json({case:created.rows[0]});
    } catch(error) { await client.query('ROLLBACK').catch(()=>{}); throw error; } finally { client.release(); }
  } catch(error) { console.error('Case create failed:',error.message); res.status(503).json({error:'Could not create case.'}); }
});
app.delete('/api/cases/:caseId', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const c=await getCaseContext(workspacePool,req.params.caseId,req.session.userId);
    if(!c)return res.status(404).json({error:'Case not found or you do not have access.'});
    if((c.organization_id && !canManageOrganization(c.role)) || (!c.organization_id && c.owner_user_id!==req.session.userId))return res.status(403).json({error:'Only the case owner or organization owner/admin can delete this case.'});
    const files=await workspacePool.query('SELECT storage_name,storage_backend,storage_bucket,storage_path FROM avenor_case_files WHERE case_id=$1',[c.id]);
    for(const file of files.rows) await removePrivateEvidence(file,c.id);
    await workspacePool.query(`INSERT INTO avenor_audit_logs(actor_user_id,organization_id,event_type,target_type,target_id,details) VALUES($1,$2,'case.deleted','case',$3,jsonb_build_object('name',$4::text))`,[req.session.userId,c.organization_id,c.id,c.name]);
    await workspacePool.query('DELETE FROM avenor_cases WHERE id=$1',[c.id]);
    if(req.session.unlockedCases) delete req.session.unlockedCases[c.id];
    res.json({ok:true});
  } catch(error) { console.error('Case delete failed:',error.message); res.status(503).json({error:'Could not delete case and its evidence.'}); }
});

app.get('/api/cases/:caseId/access', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const current=await getCaseContext(workspacePool,req.params.caseId,req.session.userId);
    if (!current || !current.organization_id || !canManageOrganization(current.role)) return res.status(403).json({error:'Only organization owners and admins can view case access.'});
    const result=await workspacePool.query(
      `SELECT a.user_id AS "userId",u.email,a.created_at AS "grantedAt",g.email AS "grantedByEmail"
       FROM avenor_case_access a JOIN avenor_users u ON u.id=a.user_id
       LEFT JOIN avenor_users g ON g.id=a.granted_by
       WHERE a.case_id=$1 ORDER BY u.email`,[req.params.caseId]);
    res.json({access:result.rows});
  } catch(error) { console.error('Case access list failed:',error.message); res.status(503).json({error:'Could not load case access.'}); }
});

app.post('/api/cases/:caseId/access', requireVerifiedSupabaseAccount, async (req,res) => {
  const targetUserId=String(req.body?.userId||'');
  try {
    const current=await getCaseContext(workspacePool,req.params.caseId,req.session.userId);
    if (!current || !current.organization_id || !canManageOrganization(current.role)) return res.status(403).json({error:'Only organization owners and admins can grant case access.'});
    const target=await workspacePool.query(`SELECT id FROM avenor_memberships WHERE organization_id=$1 AND user_id=$2 AND status='active'`,[current.organization_id,targetUserId]);
    if (!target.rowCount) return res.status(400).json({error:'The selected user is not an active member of this organization.'});
    await workspacePool.query(`INSERT INTO avenor_case_access (case_id,user_id,granted_by) VALUES ($1,$2,$3) ON CONFLICT (case_id,user_id) DO NOTHING`,[req.params.caseId,targetUserId,req.session.userId]);
    await workspacePool.query(`INSERT INTO avenor_audit_logs (actor_user_id,organization_id,event_type,target_type,target_id,details) VALUES ($1,$2,'case.access_granted','case',$3,jsonb_build_object('userId',$4::text))`,[req.session.userId,current.organization_id,req.params.caseId,targetUserId]);
    res.json({ok:true});
  } catch(error) { console.error('Case access grant failed:',error.message); res.status(503).json({error:'Could not grant case access.'}); }
});
app.delete('/api/cases/:caseId/access/:userId', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const current=await getCaseContext(workspacePool,req.params.caseId,req.session.userId);
    if (!current || !current.organization_id || !canManageOrganization(current.role)) return res.status(403).json({error:'Only organization owners and admins can revoke case access.'});
    if (req.params.userId===req.session.userId) return res.status(400).json({error:'You cannot revoke your own case access.'});
    const result=await workspacePool.query(`DELETE FROM avenor_case_access WHERE case_id=$1 AND user_id=$2 RETURNING user_id`,[req.params.caseId,req.params.userId]);
    if (!result.rowCount) return res.status(404).json({error:'Case access grant not found.'});
    await workspacePool.query(`INSERT INTO avenor_audit_logs (actor_user_id,organization_id,event_type,target_type,target_id,details) VALUES ($1,$2,'case.access_revoked','case',$3,jsonb_build_object('userId',$4::text))`,[req.session.userId,current.organization_id,req.params.caseId,req.params.userId]);
    res.json({ok:true});
  } catch(error) { console.error('Case access revoke failed:',error.message); res.status(503).json({error:'Could not revoke case access.'}); }
});

app.post('/api/cases/:caseId/unlock', requireVerifiedSupabaseAccount, rateLimit({windowMs:15*60*1000,limit:8,standardHeaders:'draft-7',legacyHeaders:false}), async (req,res) => {
  const password=String(req.body?.password||'');
  try {
    const context=await getCaseContext(workspacePool,req.params.caseId,req.session.userId);
    if (!context) return res.status(404).json({error:'Case not found or you do not have access.'});
    const grant=await workspacePool.query(`SELECT 1 FROM avenor_case_access WHERE case_id=$1 AND user_id=$2`,[req.params.caseId,req.session.userId]);
    if (!['owner','admin'].includes(context.role) && !grant.rowCount) return res.status(403).json({error:'You do not have permission to access this case.'});
    const row=await workspacePool.query(`SELECT password_hash FROM avenor_case_passwords WHERE case_id=$1`,[req.params.caseId]);
    if (!row.rowCount || !verifyCasePassword(password,row.rows[0].password_hash)) return res.status(401).json({error:'Case password is incorrect.'});
    if (!req.session.unlockedCases) req.session.unlockedCases={};
    req.session.unlockedCases[req.params.caseId]=Date.now()+15*60*1000;
    req.session.save(error=>error?res.status(500).json({error:'Could not save case unlock.'}):res.json({ok:true,expiresIn:900}));
  } catch(error) { console.error('Case unlock failed:',error.message); res.status(503).json({error:'Could not unlock case.'}); }
});
app.get('/api/cases/:caseId', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const context=await getCaseContext(workspacePool,req.params.caseId,req.session.userId);
    if (!context) return res.status(404).json({error:'Case not found or you do not have access.'});
    const grant=await workspacePool.query(`SELECT 1 FROM avenor_case_access WHERE case_id=$1 AND user_id=$2`,[req.params.caseId,req.session.userId]);
    if (!['owner','admin'].includes(context.role) && !grant.rowCount) return res.status(403).json({error:'You do not have permission to access this case.'});
    if (!(req.session.unlockedCases?.[req.params.caseId]>Date.now())) return res.status(423).json({error:'Unlock this case with its password first.'});
    res.json({case:{id:context.id,name:context.name,organizationId:context.organization_id,ownerUserId:context.owner_user_id,createdAt:context.created_at,updatedAt:context.updated_at,reportIds:context.report_ids}});
  } catch(error) { console.error('Case read failed:',error.message); res.status(503).json({error:'Could not load case.'}); }
});
// Case workspace: all endpoints re-check organization membership, explicit case grant,
// and the short-lived password unlock before returning case content.
async function authorizeUnlockedCase(req, res, caseId) {
  const context = await getCaseContext(workspacePool, caseId, req.session.userId);
  if (!context) { res.status(404).json({error:'Case not found or you do not have access.'}); return null; }
  const grant = await workspacePool.query('SELECT 1 FROM avenor_case_access WHERE case_id=$1 AND user_id=$2',[caseId,req.session.userId]);
  if (!['owner','admin'].includes(context.role) && !grant.rowCount) { res.status(403).json({error:'You do not have permission to access this case.'}); return null; }
  if (!(req.session.unlockedCases?.[caseId] > Date.now())) { res.status(423).json({error:'Unlock this case with its password first.'}); return null; }
  return context;
}
app.get('/api/cases/:caseId/workspace', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    const [evidence,timeline,reports,members]=await Promise.all([
      workspacePool.query('SELECT id,kind,title,value,notes,created_at,created_by FROM avenor_case_evidence WHERE case_id=$1 ORDER BY created_at DESC',[c.id]),
      workspacePool.query('SELECT id,event_type,message,created_at,actor_user_id FROM avenor_case_timeline WHERE case_id=$1 ORDER BY created_at DESC LIMIT 200',[c.id]),
      workspacePool.query('SELECT id,title,body,created_by,updated_by,created_at,updated_at FROM avenor_case_reports WHERE case_id=$1 ORDER BY updated_at DESC LIMIT 20',[c.id]),
      c.organization_id ? workspacePool.query(`SELECT u.id,u.email,m.role FROM avenor_memberships m JOIN avenor_users u ON u.id=m.user_id WHERE m.organization_id=$1 AND m.status='active' ORDER BY u.email`,[c.organization_id]) : Promise.resolve({rows:[]})
    ]);
    res.json({case:{id:c.id,name:c.name,status:c.status||'Open',severity:c.severity||'Medium',assignedTo:c.assigned_to||null},evidence:evidence.rows,timeline:timeline.rows,reports:reports.rows,members:members.rows});
  } catch(e){console.error('Case workspace failed:',e.message);res.status(503).json({error:'Could not load case workspace.'});}
});
app.get('/api/cases/:caseId/investigations', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    const result=await workspacePool.query('SELECT id,investigation_id,snapshot,created_by,created_at FROM avenor_case_investigations WHERE case_id=$1 ORDER BY created_at DESC',[c.id]);
    res.json({investigations:result.rows});
  } catch(error) { console.error('Case investigations list failed:',error.message); res.status(503).json({error:'Could not load linked investigations.'}); }
});
app.post('/api/cases/:caseId/investigations', requireVerifiedSupabaseAccount, async (req,res) => {
  const investigationId=String(req.body?.investigationId||'').trim();
  if(!investigationId||investigationId.length>200)return res.status(400).json({error:'Choose a valid saved investigation.'});
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    if(!canWriteInvestigations(c.role)&&c.owner_user_id!==req.session.userId)return res.status(403).json({error:'Your role cannot link investigations.'});
    const personal=await workspacePool.query('SELECT history FROM avenor_workspaces WHERE owner_user_id=$1 AND organization_id IS NULL',[req.session.userId]);
    const history=Array.isArray(personal.rows[0]?.history)?personal.rows[0].history:[];
    const investigation=history.find(item=>String(item?.id||'')===investigationId);
    if(!investigation)return res.status(404).json({error:'That investigation is not in your personal saved history.'});
    const snapshot=JSON.stringify(investigation);
    if(Buffer.byteLength(snapshot,'utf8')>300000)return res.status(413).json({error:'This saved investigation is too large to attach to a case.'});
    const result=await workspacePool.query(`INSERT INTO avenor_case_investigations(case_id,investigation_id,snapshot,created_by) VALUES($1,$2,$3::jsonb,$4) ON CONFLICT(case_id,investigation_id) DO NOTHING RETURNING id,investigation_id,snapshot,created_by,created_at`,[c.id,investigationId,snapshot,req.session.userId]);
    if(!result.rowCount)return res.status(409).json({error:'This investigation is already linked to the case.'});
    await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'investigation.linked',$2,$3)`,[c.id,`Saved investigation linked: ${investigation.indicator?.value||investigationId}`,req.session.userId]);
    await workspacePool.query('UPDATE avenor_cases SET updated_at=NOW() WHERE id=$1',[c.id]);
    res.status(201).json({investigation:result.rows[0]});
  } catch(error) { console.error('Case investigation link failed:',error.message); res.status(503).json({error:'Could not link saved investigation.'}); }
});
app.delete('/api/cases/:caseId/investigations/:investigationId', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    const result=await workspacePool.query('SELECT id,created_by FROM avenor_case_investigations WHERE case_id=$1 AND investigation_id=$2',[c.id,req.params.investigationId]);
    if(!result.rowCount)return res.status(404).json({error:'Linked investigation not found.'});
    if(!canManageOrganization(c.role)&&result.rows[0].created_by!==req.session.userId&&c.owner_user_id!==req.session.userId)return res.status(403).json({error:'You can unlink only investigations you added.'});
    await workspacePool.query('DELETE FROM avenor_case_investigations WHERE id=$1',[result.rows[0].id]);
    await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'investigation.unlinked',$2,$3)`,[c.id,`Saved investigation unlinked: ${req.params.investigationId}`,req.session.userId]);
    res.json({ok:true});
  } catch(error) { console.error('Case investigation unlink failed:',error.message); res.status(503).json({error:'Could not unlink saved investigation.'}); }
});

app.get('/api/cases/:caseId/reports', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    const result=await workspacePool.query('SELECT id,title,body,created_by,updated_by,created_at,updated_at FROM avenor_case_reports WHERE case_id=$1 ORDER BY updated_at DESC',[c.id]);
    res.json({reports:result.rows});
  } catch(error) { console.error('Case reports list failed:',error.message); res.status(503).json({error:'Could not load case reports.'}); }
});
app.post('/api/cases/:caseId/reports', requireVerifiedSupabaseAccount, async (req,res) => {
  const title=String(req.body?.title||'').trim(); const body=String(req.body?.body||'').trim();
  if(!title||title.length>160||!body||body.length>100000)return res.status(400).json({error:'Report title and body are required (maximum 160 and 100,000 characters).'});
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    if(!canWriteInvestigations(c.role)&&c.owner_user_id!==req.session.userId)return res.status(403).json({error:'Your role cannot create reports.'});
    const result=await workspacePool.query(`INSERT INTO avenor_case_reports(case_id,title,body,created_by,updated_by) VALUES($1,$2,$3,$4,$4) RETURNING id,title,body,created_by,updated_by,created_at,updated_at`,[c.id,title,body,req.session.userId]);
    await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'report.created',$2,$3)`,[c.id,`Report created: ${title}`,req.session.userId]);
    await workspacePool.query('UPDATE avenor_cases SET updated_at=NOW() WHERE id=$1',[c.id]);
    res.status(201).json({report:result.rows[0]});
  } catch(error) { console.error('Case report create failed:',error.message); res.status(503).json({error:'Could not save report.'}); }
});
app.patch('/api/cases/:caseId/reports/:reportId', requireVerifiedSupabaseAccount, async (req,res) => {
  const title=String(req.body?.title||'').trim(); const body=String(req.body?.body||'').trim();
  if(!title||title.length>160||!body||body.length>100000)return res.status(400).json({error:'Report title and body are required (maximum 160 and 100,000 characters).'});
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    const existing=await workspacePool.query('SELECT created_by FROM avenor_case_reports WHERE id=$1 AND case_id=$2',[req.params.reportId,c.id]);
    if(!existing.rowCount)return res.status(404).json({error:'Report not found.'});
    if(!canManageOrganization(c.role)&&existing.rows[0].created_by!==req.session.userId&&c.owner_user_id!==req.session.userId)return res.status(403).json({error:'You can edit only reports you created.'});
    const result=await workspacePool.query(`UPDATE avenor_case_reports SET title=$1,body=$2,updated_by=$3,updated_at=NOW() WHERE id=$4 AND case_id=$5 RETURNING id,title,body,created_by,updated_by,created_at,updated_at`,[title,body,req.session.userId,req.params.reportId,c.id]);
    await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'report.updated',$2,$3)`,[c.id,`Report updated: ${title}`,req.session.userId]);
    res.json({report:result.rows[0]});
  } catch(error) { console.error('Case report update failed:',error.message); res.status(503).json({error:'Could not update report.'}); }
});
app.delete('/api/cases/:caseId/reports/:reportId', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    const existing=await workspacePool.query('SELECT title,created_by FROM avenor_case_reports WHERE id=$1 AND case_id=$2',[req.params.reportId,c.id]);
    if(!existing.rowCount)return res.status(404).json({error:'Report not found.'});
    if(!canManageOrganization(c.role)&&existing.rows[0].created_by!==req.session.userId&&c.owner_user_id!==req.session.userId)return res.status(403).json({error:'You can delete only reports you created.'});
    await workspacePool.query('DELETE FROM avenor_case_reports WHERE id=$1 AND case_id=$2',[req.params.reportId,c.id]);
    await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'report.deleted',$2,$3)`,[c.id,`Report deleted: ${existing.rows[0].title}`,req.session.userId]);
    res.json({ok:true});
  } catch(error) { console.error('Case report delete failed:',error.message); res.status(503).json({error:'Could not delete report.'}); }
});

app.post('/api/cases/:caseId/evidence', requireVerifiedSupabaseAccount, async (req,res) => {
  const kind=String(req.body?.kind||'note'); const title=String(req.body?.title||'').trim(); const value=String(req.body?.value||'').trim(); const notes=String(req.body?.notes||'').trim();
  if(!['url','domain','ip','hash','note'].includes(kind))return res.status(400).json({error:'Choose a supported evidence type.'});
  if(!title||title.length>160||!value||value.length>2000||notes.length>2000)return res.status(400).json({error:'Evidence title/value are required and must be within the size limits.'});
  if(kind==='url'){try{const u=new URL(value);if(!['http:','https:'].includes(u.protocol))throw Error();}catch{return res.status(400).json({error:'Enter a valid http or https URL.'});}}
  if(kind==='ip' && !net.isIP(value))return res.status(400).json({error:'Enter a valid IPv4 or IPv6 address.'});
  if(kind==='domain' && (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(value)))return res.status(400).json({error:'Enter a valid domain name.'});
  try{const c=await authorizeUnlockedCase(req,res,req.params.caseId);if(!c)return;if(!canWriteInvestigations(c.role) && c.owner_user_id!==req.session.userId)return res.status(403).json({error:'Your role cannot add evidence.'});
    const r=await workspacePool.query(`INSERT INTO avenor_case_evidence(case_id,kind,title,value,notes,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,kind,title,value,notes,created_at,created_by`,[c.id,kind,title,value,notes,req.session.userId]);
    await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'evidence.added',$2,$3)`,[c.id,`Evidence added: ${title}`,req.session.userId]);
    await workspacePool.query('UPDATE avenor_cases SET updated_at=NOW() WHERE id=$1',[c.id]);res.status(201).json({evidence:r.rows[0]});
  }catch(e){console.error('Evidence create failed:',e.message);res.status(503).json({error:'Could not save evidence.'});}
});
app.delete('/api/cases/:caseId/evidence/:evidenceId', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    const result=await workspacePool.query('SELECT id,title,created_by FROM avenor_case_evidence WHERE id=$1 AND case_id=$2',[req.params.evidenceId,c.id]);
    if(!result.rowCount)return res.status(404).json({error:'Evidence item not found.'});
    if(!canManageOrganization(c.role) && result.rows[0].created_by!==req.session.userId && c.owner_user_id!==req.session.userId)return res.status(403).json({error:'You can remove only evidence you created.'});
    await workspacePool.query('DELETE FROM avenor_case_evidence WHERE id=$1 AND case_id=$2',[req.params.evidenceId,c.id]);
    await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'evidence.removed',$2,$3)`,[c.id,`Evidence removed: ${result.rows[0].title}`,req.session.userId]);
    await workspacePool.query(`INSERT INTO avenor_audit_logs(actor_user_id,organization_id,event_type,target_type,target_id) VALUES($1,$2,'case.evidence_deleted','case_evidence',$3)`,[req.session.userId,c.organization_id,req.params.evidenceId]);
    res.json({ok:true});
  } catch(error) { console.error('Case evidence delete failed:',error.message); res.status(503).json({error:'Could not remove evidence item.'}); }
});

// Private case-file evidence. Files are stored outside all static asset directories and
// are only streamed after the same membership, case-grant and unlock checks as case data.
const PRIVATE_EVIDENCE_DIR = process.env.AVENOR_PRIVATE_EVIDENCE_DIR
  ? path.resolve(ROOT, process.env.AVENOR_PRIVATE_EVIDENCE_DIR)
  : path.join(ROOT, 'private-evidence');
const MAX_EVIDENCE_FILE_BYTES = 10 * 1024 * 1024;
const SUPABASE_STORAGE_BUCKET = String(process.env.SUPABASE_PRIVATE_EVIDENCE_BUCKET || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
function cloudEvidenceStorageEnabled() {
  return Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY && SUPABASE_STORAGE_BUCKET);
}
function evidenceObjectPath(caseId, storageName) {
  if (!/^[0-9a-f-]{36}$/i.test(String(caseId)) || !/^[0-9a-f-]{36}\.(pdf|png|jpg|webp|txt|csv)$/i.test(String(storageName))) {
    throw new Error('Invalid private evidence storage reference.');
  }
  return `${caseId}/${storageName}`;
}
async function supabaseStorageRequest(method, objectPath, options = {}) {
  if (!cloudEvidenceStorageEnabled()) throw new Error('Private Supabase Storage is not configured.');
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
  const isDelete = method === 'DELETE';
  const endpoint = isDelete
    ? `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(SUPABASE_STORAGE_BUCKET)}`
    : `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(SUPABASE_STORAGE_BUCKET)}/${encodedPath}`;
  const response = await fetch(endpoint, {
    method,
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      ...(options.contentType ? { 'Content-Type': options.contentType } : {}),
      ...(isDelete ? { 'Content-Type': 'application/json' } : {}),
      ...(options.upsert ? { 'x-upsert': 'true' } : {})
    },
    body: isDelete ? JSON.stringify({ prefixes: [objectPath] }) : options.body
  });
  if (!response.ok && !(isDelete && response.status === 404)) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Supabase Storage ${method} failed (${response.status}): ${detail.slice(0, 180)}`);
  }
  return response;
}
async function savePrivateEvidence(caseId, storageName, buffer, contentType) {
  if (cloudEvidenceStorageEnabled()) {
    await supabaseStorageRequest('POST', evidenceObjectPath(caseId, storageName), { body: buffer, contentType });
    return { backend: 'supabase', bucket: SUPABASE_STORAGE_BUCKET, objectPath: evidenceObjectPath(caseId, storageName) };
  }
  if (process.env.NODE_ENV === 'production') throw new Error('Production evidence storage requires a private Supabase Storage bucket and service-role configuration.');
  await fs.promises.mkdir(PRIVATE_EVIDENCE_DIR, { recursive: true, mode: 0o700 });
  await fs.promises.writeFile(path.join(PRIVATE_EVIDENCE_DIR, storageName), buffer, { flag: 'wx', mode: 0o600 });
  return { backend: 'local', bucket: null, objectPath: storageName };
}
async function readPrivateEvidence(file) {
  if (file.storage_backend === 'supabase') {
    if (!cloudEvidenceStorageEnabled() || file.storage_bucket !== SUPABASE_STORAGE_BUCKET) throw new Error('Private evidence storage configuration does not match this file.');
    const response = await supabaseStorageRequest('GET', file.storage_path);
    return Buffer.from(await response.arrayBuffer());
  }
  return fs.promises.readFile(path.join(PRIVATE_EVIDENCE_DIR, path.basename(file.storage_name)));
}
async function removePrivateEvidence(file, caseId) {
  if (file.storage_backend === 'supabase') {
    if (!cloudEvidenceStorageEnabled() || file.storage_bucket !== SUPABASE_STORAGE_BUCKET) throw new Error('Private evidence storage configuration does not match this file.');
    await supabaseStorageRequest('DELETE', file.storage_path);
    return;
  }
  await fs.promises.unlink(path.join(PRIVATE_EVIDENCE_DIR, path.basename(file.storage_name))).catch(error => { if (error.code !== 'ENOENT') throw error; });
}
const ALLOWED_EVIDENCE_TYPES = new Map([
  ['application/pdf', '.pdf'], ['image/png', '.png'], ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'], ['text/plain', '.txt'], ['text/csv', '.csv']
]);
function safeEvidenceName(value) {
  return path.basename(String(value || 'evidence').replace(/[\\/\\0]/g, '_')).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'evidence';
}
function evidenceSignatureMatches(type, buffer) {
  if (type === 'application/pdf') return buffer.subarray(0, 5).toString() === '%PDF-';
  if (type === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (type === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (type === 'image/webp') return buffer.subarray(0,4).toString() === 'RIFF' && buffer.subarray(8,12).toString() === 'WEBP';
  if (type === 'text/plain' || type === 'text/csv') return !buffer.includes(0);
  return false;
}
app.get('/api/cases/:caseId/files', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const c = await authorizeUnlockedCase(req,res,req.params.caseId); if (!c) return;
    const result = await workspacePool.query(
      `SELECT id, original_name, content_type, byte_size, sha256, created_at, created_by
       FROM avenor_case_files WHERE case_id=$1 ORDER BY created_at DESC`, [c.id]
    );
    res.json({ files: result.rows });
  } catch (error) { console.error('Case file list failed:', error.message); res.status(503).json({error:'Could not load case files.'}); }
});
app.post('/api/cases/:caseId/files', requireVerifiedSupabaseAccount, rateLimit({windowMs:60*60*1000,limit:30,standardHeaders:'draft-7',legacyHeaders:false}), async (req,res) => {
  try {
    const c = await authorizeUnlockedCase(req,res,req.params.caseId); if (!c) return;
    if (!canWriteInvestigations(c.role) && c.owner_user_id !== req.session.userId) return res.status(403).json({error:'Your role cannot upload case evidence.'});
    const type = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const extension = ALLOWED_EVIDENCE_TYPES.get(type);
    if (!extension) return res.status(415).json({error:'Allowed file types: PDF, PNG, JPEG, WebP, TXT and CSV.'});
    const declaredSize = Number(req.get('content-length') || 0);
    if (declaredSize > MAX_EVIDENCE_FILE_BYTES) return res.status(413).json({error:'Evidence files must be 10 MB or smaller.'});
    const chunks=[]; let size=0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_EVIDENCE_FILE_BYTES) return res.status(413).json({error:'Evidence files must be 10 MB or smaller.'});
      chunks.push(chunk);
    }
    const buffer=Buffer.concat(chunks);
    if (!buffer.length || !evidenceSignatureMatches(type,buffer)) return res.status(415).json({error:'The file content does not match an allowed file type.'});
    let requestedName=req.get('x-file-name') || `evidence${extension}`;
    try { requestedName=decodeURIComponent(requestedName); } catch { return res.status(400).json({error:'Invalid file name.'}); }
    const originalName=safeEvidenceName(requestedName);
    const id=crypto.randomUUID();
    const storageName=`${id}${extension}`;
    const digest=crypto.createHash('sha256').update(buffer).digest('hex');
    const stored = await savePrivateEvidence(c.id, storageName, buffer, type);
    try {
      const saved=await workspacePool.query(
        `INSERT INTO avenor_case_files(id,case_id,storage_name,original_name,content_type,byte_size,sha256,created_by,storage_backend,storage_bucket,storage_path)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING id,original_name,content_type,byte_size,sha256,created_at,created_by`,
        [id,c.id,storageName,originalName,type,size,digest,req.session.userId,stored.backend,stored.bucket,stored.objectPath]
      );
      await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'evidence.file_uploaded',$2,$3)`,[c.id,`Evidence file uploaded: ${originalName}`,req.session.userId]);
      await workspacePool.query(`INSERT INTO avenor_audit_logs(actor_user_id,organization_id,event_type,target_type,target_id,details) VALUES($1,$2,'case.file_uploaded','case_file',$3,jsonb_build_object('name',$4::text,'size',$5::int))`,[req.session.userId,c.organization_id,id,originalName,size]);
      res.status(201).json({file:saved.rows[0]});
    } catch (dbError) {
      await removePrivateEvidence({ storage_backend: stored.backend, storage_bucket: stored.bucket, storage_path: stored.objectPath, storage_name: storageName }, c.id).catch(storageError => console.error('Evidence rollback cleanup failed:', storageError.message));
      throw dbError;
    }
  } catch (error) { console.error('Case file upload failed:',error.message); if (!res.headersSent) res.status(503).json({error:'Could not save evidence file.'}); }
});
app.get('/api/cases/:caseId/files/:fileId/download', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    const result=await workspacePool.query('SELECT storage_name,storage_backend,storage_bucket,storage_path,original_name,content_type,byte_size,sha256 FROM avenor_case_files WHERE id=$1 AND case_id=$2',[req.params.fileId,c.id]);
    if(!result.rowCount)return res.status(404).json({error:'Evidence file not found.'});
    const file=result.rows[0];
    if (!/^[0-9a-f-]{36}\.(pdf|png|jpg|webp|txt|csv)$/i.test(file.storage_name)) return res.status(500).json({error:'Evidence storage reference is invalid.'});
    const contents = await readPrivateEvidence(file);
    if (contents.length !== Number(file.byte_size) || crypto.createHash('sha256').update(contents).digest('hex') !== String(file.sha256).trim()) return res.status(500).json({error:'Evidence file integrity check failed.'});
    res.setHeader('Content-Type',file.content_type);
    res.setHeader('Content-Length',String(file.byte_size));
    res.setHeader('Content-Disposition',`attachment; filename="${safeEvidenceName(file.original_name)}"`);
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    await workspacePool.query(`INSERT INTO avenor_audit_logs(actor_user_id,organization_id,event_type,target_type,target_id) VALUES($1,$2,'case.file_downloaded','case_file',$3)`,[req.session.userId,c.organization_id,req.params.fileId]);
    res.end(contents);
  } catch(error) { console.error('Case file download failed:',error.message); if(!res.headersSent)res.status(503).json({error:'Could not download evidence file.'}); }
});
app.delete('/api/cases/:caseId/files/:fileId', requireVerifiedSupabaseAccount, async (req,res) => {
  try {
    const c=await authorizeUnlockedCase(req,res,req.params.caseId); if(!c)return;
    if(!canManageOrganization(c.role) && c.owner_user_id!==req.session.userId)return res.status(403).json({error:'Only case managers can remove evidence files.'});
    const lookup=await workspacePool.query('SELECT storage_name,storage_backend,storage_bucket,storage_path,original_name FROM avenor_case_files WHERE id=$1 AND case_id=$2',[req.params.fileId,c.id]);
    if(!lookup.rowCount)return res.status(404).json({error:'Evidence file not found.'});
    const file=lookup.rows[0];
    await removePrivateEvidence(file,c.id);
    await workspacePool.query('DELETE FROM avenor_case_files WHERE id=$1 AND case_id=$2',[req.params.fileId,c.id]);
    await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'evidence.file_deleted',$2,$3)`,[c.id,`Evidence file removed: ${file.original_name}`,req.session.userId]);
    await workspacePool.query(`INSERT INTO avenor_audit_logs(actor_user_id,organization_id,event_type,target_type,target_id) VALUES($1,$2,'case.file_deleted','case_file',$3)`,[req.session.userId,c.organization_id,req.params.fileId]);
    res.json({ok:true});
  } catch(error) { console.error('Case file delete failed:',error.message); res.status(503).json({error:'Could not remove evidence file.'}); }
});

app.post('/api/cases/:caseId/timeline', requireVerifiedSupabaseAccount, async (req,res) => {
  const message=String(req.body?.message||'').trim();if(!message||message.length>2000)return res.status(400).json({error:'Timeline update must be 1–2000 characters.'});
  try{const c=await authorizeUnlockedCase(req,res,req.params.caseId);if(!c)return;if(!canWriteInvestigations(c.role)&&c.owner_user_id!==req.session.userId)return res.status(403).json({error:'Your role cannot update this case.'});
    const r=await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'note',$2,$3) RETURNING id,event_type,message,created_at,actor_user_id`,[c.id,message,req.session.userId]);
    await workspacePool.query('UPDATE avenor_cases SET updated_at=NOW() WHERE id=$1',[c.id]);res.status(201).json({event:r.rows[0]});
  }catch(e){console.error('Timeline update failed:',e.message);res.status(503).json({error:'Could not save timeline update.'});}
});
app.patch('/api/cases/:caseId/details', requireVerifiedSupabaseAccount, async (req,res) => {
  const status=String(req.body?.status||'');const severity=String(req.body?.severity||'');const assignedTo=req.body?.assignedTo||null;
  if(!['Open','Under Investigation','Resolved'].includes(status)||!['Low','Medium','High','Critical'].includes(severity))return res.status(400).json({error:'Choose a valid status and severity.'});
  try{const c=await authorizeUnlockedCase(req,res,req.params.caseId);if(!c)return;if(!canManageOrganization(c.role)&&c.owner_user_id!==req.session.userId)return res.status(403).json({error:'Only case managers can change case details.'});
    if(assignedTo && c.organization_id){const m=await workspacePool.query(`SELECT 1 FROM avenor_memberships WHERE organization_id=$1 AND user_id=$2 AND status='active'`,[c.organization_id,assignedTo]);if(!m.rowCount)return res.status(400).json({error:'Assignee must be an active organization member.'});}
    await workspacePool.query('UPDATE avenor_cases SET status=$1,severity=$2,assigned_to=$3,updated_at=NOW() WHERE id=$4',[status,severity,assignedTo,c.id]);
    await workspacePool.query(`INSERT INTO avenor_case_timeline(case_id,event_type,message,actor_user_id) VALUES($1,'case.updated',$2,$3)`,[c.id,`Case updated: ${status}, ${severity}`,req.session.userId]);res.json({ok:true});
  }catch(e){console.error('Case details update failed:',e.message);res.status(503).json({error:'Could not update case details.'});}
});
app.get('/api/cases/:caseId/report', requireVerifiedSupabaseAccount, async (req,res) => {
  try{const c=await authorizeUnlockedCase(req,res,req.params.caseId);if(!c)return;
    const [ev,tl]=await Promise.all([workspacePool.query('SELECT kind,title,value,notes,created_at FROM avenor_case_evidence WHERE case_id=$1 ORDER BY created_at',[c.id]),workspacePool.query('SELECT event_type,message,created_at FROM avenor_case_timeline WHERE case_id=$1 ORDER BY created_at',[c.id])]);
    const escHtml=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const rows=ev.rows.map(x=>`<tr><td>${escHtml(x.kind)}</td><td>${escHtml(x.title)}</td><td>${escHtml(x.value)}</td><td>${escHtml(x.notes)}</td><td>${new Date(x.created_at).toLocaleString()}</td></tr>`).join('');
    const events=tl.rows.map(x=>`<li><strong>${escHtml(x.event_type)}</strong> — ${escHtml(x.message)} <small>${new Date(x.created_at).toLocaleString()}</small></li>`).join('');
    res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>AVENOR Case Report — ${escHtml(c.name)}</title><style>body{font:14px Arial,sans-serif;color:#172033;max-width:1100px;margin:40px auto;padding:0 24px}h1,h2{color:#12345a}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ccd5e0;padding:8px;text-align:left;overflow-wrap:anywhere}small{color:#667085}.print{float:right}@media print{.print{display:none}}</style></head><body><button class="print" onclick="window.print()">Print / Save as PDF</button><h1>AVENOR Investigation Report</h1><h2>${escHtml(c.name)}</h2><p>Status: ${escHtml(c.status||'Open')} · Severity: ${escHtml(c.severity||'Medium')}</p><h2>Evidence</h2><table><thead><tr><th>Type</th><th>Title</th><th>Value</th><th>Notes</th><th>Added</th></tr></thead><tbody>${rows||'<tr><td colspan="5">No evidence recorded.</td></tr>'}</tbody></table><h2>Investigation timeline</h2><ul>${events||'<li>No timeline entries.</li>'}</ul><p><small>Generated by AVENOR. Findings reflect information entered by authorized investigators; this report does not independently verify indicators.</small></p></body></html>`);
  }catch(e){console.error('Report export failed:',e.message);res.status(503).json({error:'Could not generate report.'});}
});

app.patch('/api/cases/:caseId/password', requireVerifiedSupabaseAccount, async (req,res) => {
  const password=String(req.body?.password||'');
  if(password.length<12||password.length>128)return res.status(400).json({error:'Case password must be 12–128 characters.'});
  try {
    const context=await getCaseContext(workspacePool,req.params.caseId,req.session.userId);
    if(!context || (context.organization_id && !canManageOrganization(context.role)) || (!context.organization_id && context.owner_user_id!==req.session.userId))return res.status(403).json({error:'Only the case owner or organization owner/admin can change this password.'});
    await workspacePool.query(`INSERT INTO avenor_case_passwords (case_id,password_hash,changed_by) VALUES ($1,$2,$3) ON CONFLICT (case_id) DO UPDATE SET password_hash=EXCLUDED.password_hash,changed_by=EXCLUDED.changed_by,changed_at=NOW()`,[req.params.caseId,hashCasePassword(password),req.session.userId]);
    if(req.session.unlockedCases) delete req.session.unlockedCases[req.params.caseId];
    await workspacePool.query(`INSERT INTO avenor_audit_logs (actor_user_id,organization_id,event_type,target_type,target_id) VALUES ($1,$2,'case.password_changed','case',$3)`,[req.session.userId,context.organization_id,req.params.caseId]);
    res.json({ok:true});
  } catch(error) { console.error('Case password update failed:',error.message); res.status(503).json({error:'Could not update case password.'}); }
});


const PROVIDERS = {
  ollama: {
    label: 'Ollama (Local)',
    configured: () => true,
    model: () => process.env.OLLAMA_MODEL || 'llama3.2:3b'
  },
  lmstudio: {
    label: 'LM Studio (Local)',
    configured: () => true,
    model: () => process.env.LMSTUDIO_MODEL || 'local-model'
  },
  llamacpp: {
    label: 'llama.cpp (Local)',
    configured: () => true,
    model: () => process.env.LLAMACPP_MODEL || 'local-model'
  }
};

function getProviderStatus() {
  return Object.entries(PROVIDERS).map(([id, p]) => ({ id, name: p.label, configured: p.configured(), model: p.model() }));
}

function validateIndicator(type, value) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Enter a valid indicator.');
  const input = value.trim();
  if (!input) throw new Error('Enter an indicator to investigate.');
  if (type === 'ip') {
    if (!net.isIP(input)) throw new Error('Enter a valid IPv4 or IPv6 address.');
    return input;
  }
  if (type === 'hash') {
    if (!/^(?:[a-fA-F0-9]{32}|[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/.test(input)) throw new Error('Enter a valid MD5, SHA-1 or SHA-256 hash.');
    return input.toLowerCase();
  }
  if (type === 'domain') {
    const domain = input.toLowerCase().replace(/\.$/, '');
    if (domain.length > 253 || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) throw new Error('Enter a valid domain name, such as example.com.');
    return domain;
  }
  if (type === 'url') {
    let parsed;
    try { parsed = new URL(input); } catch { throw new Error('Enter a valid full URL, including https://.'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) throw new Error('Only HTTP and HTTPS URLs without embedded credentials are supported.');
    return parsed.toString();
  }
  throw new Error('Choose IP address, domain, URL or file hash.');
}

function safeErrorMessage(error) {
  return error && error.message ? String(error.message).slice(0, 240) : 'The provider request failed.';
}

async function fetchJson(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { redirect: 'error', ...options, signal: controller.signal });
    const declaredLength = Number(response.headers.get('content-length') || 0);
    const maxBytes = 2 * 1024 * 1024;
    if (declaredLength > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new Error('Provider response exceeded the 2 MB limit.');
    }
    const reader = response.body?.getReader();
    const chunks = [];
    let size = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('Provider response exceeded the 2 MB limit.');
        }
        chunks.push(Buffer.from(value));
      }
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = {};
    if (raw) {
      try { body = JSON.parse(raw); }
      catch { throw new Error('Provider returned invalid JSON.'); }
    }
    if (!response.ok) {
      const providerMessage = body.error?.message || body.message || body.errors?.[0]?.message;
      throw new Error(providerMessage || `Provider returned HTTP ${response.status}.`);
    }
    return body;
  } finally { clearTimeout(timer); }
}

async function queryVirusTotal(type, indicator) {
  const key = process.env.VIRUSTOTAL_API_KEY;
  if (!key) throw new Error('VirusTotal is not configured on this AVENOR server.');
  let endpoint;
  if (type === 'ip') endpoint = `ip_addresses/${encodeURIComponent(indicator)}`;
  else if (type === 'domain') endpoint = `domains/${encodeURIComponent(indicator)}`;
  else if (type === 'hash') endpoint = `files/${encodeURIComponent(indicator)}`;
  else if (type === 'url') {
    const id = Buffer.from(indicator).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    endpoint = `urls/${id}`;
  } else throw new Error('VirusTotal does not support this indicator type.');
  const json = await fetchJson(`https://www.virustotal.com/api/v3/${endpoint}`, { headers: { 'x-apikey': key, accept: 'application/json' } });
  const attrs = json.data?.attributes || {};
  const stats = attrs.last_analysis_stats || {};
  return { source: 'VirusTotal', status: 'success', summary: 'VirusTotal returned an analysis record.', data: { reputation: attrs.reputation ?? null, lastAnalysisStats: stats, lastAnalysisDate: attrs.last_analysis_date ?? null, type: json.data?.type ?? null, meaningfulName: attrs.meaningful_name ?? null } };
}

async function queryAbuseIPDB(type, indicator) {
  const key = process.env.ABUSEIPDB_API_KEY;
  if (!key) throw new Error('AbuseIPDB is not configured on this AVENOR server.');
  if (type !== 'ip') throw new Error('AbuseIPDB integration currently supports IP addresses only.');
  const url = new URL('https://api.abuseipdb.com/api/v2/check');
  url.searchParams.set('ipAddress', indicator);
  url.searchParams.set('maxAgeInDays', '90');
  url.searchParams.set('verbose', 'true');
  const json = await fetchJson(url, { headers: { Key: key, Accept: 'application/json' } });
  const d = json.data || {};
  return { source: 'AbuseIPDB', status: 'success', summary: 'AbuseIPDB returned an IP reputation record.', data: { ipAddress: d.ipAddress, isPublic: d.isPublic, abuseConfidenceScore: d.abuseConfidenceScore, countryCode: d.countryCode, usageType: d.usageType, totalReports: d.totalReports, lastReportedAt: d.lastReportedAt } };
}

async function queryUrlhaus(type, indicator) {
  const key = process.env.URLHAUS_AUTH_KEY || process.env.ABUSE_CH_AUTH_KEY;
  if (!key) throw new Error('URLhaus is not configured on this AVENOR server.');
  if (type !== 'url') throw new Error('URLhaus integration currently supports full URLs only.');
  const form = new URLSearchParams({ url: indicator });
  const json = await fetchJson('https://urlhaus-api.abuse.ch/v1/url/', { method: 'POST', headers: { 'Auth-Key': key, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
  return { source: 'URLhaus', status: 'success', summary: 'URLhaus returned a URL intelligence record.', data: { queryStatus: json.query_status, url: json.url, urlStatus: json.url_status, threat: json.threat, tags: json.tags, dateAdded: json.date_added, reporter: json.reporter } };
}

async function queryOtx(type, indicator) {
  const key = process.env.OTX_API_KEY;
  if (!key) throw new Error('AlienVault OTX is not configured on this AVENOR server.');
  const otxType = ({ ip: 'IPv4', domain: 'domain', url: 'url', hash: 'file' })[type];
  if (!otxType) throw new Error('AlienVault OTX does not support this indicator type.');
  const url = `https://otx.alienvault.com/api/v1/indicators/${otxType}/${encodeURIComponent(indicator)}/general`;
  const json = await fetchJson(url, { headers: { 'X-OTX-API-KEY': key, Accept: 'application/json' } });
  return { source: 'AlienVault OTX', status: 'success', summary: 'OTX returned community threat-intelligence context.', data: { indicator: json.indicator || indicator, type: json.type || otxType, pulseCount: json.pulse_info?.count ?? 0, pulses: (json.pulse_info?.pulses || []).slice(0, 10).map(x => ({ name: x.name, created: x.created, tags: x.tags })), validation: json.validation || [] } };
}

async function queryShodan(type, indicator) {
  const key = process.env.SHODAN_API_KEY;
  if (!key) throw new Error('Shodan is not configured on this AVENOR server.');
  if (type !== 'ip') throw new Error('Shodan host lookup currently supports IP addresses only.');
  const url = new URL(`https://api.shodan.io/shodan/host/${encodeURIComponent(indicator)}`);
  url.searchParams.set('key', key);
  const json = await fetchJson(url, { headers: { Accept: 'application/json' } });
  return { source: 'Shodan', status: 'success', summary: 'Shodan returned internet-facing host and service information.', data: { ip: json.ip_str, organization: json.org, isp: json.isp, country: json.country_name, city: json.city, asn: json.asn, ports: json.ports || [], hostnames: json.hostnames || [], tags: json.tags || [], lastUpdate: json.last_update, vulns: json.vulns ? Object.keys(json.vulns) : [] } };
}

async function abuseChPost(endpoint, payload, label) {
  const key = process.env.ABUSE_CH_AUTH_KEY || process.env.URLHAUS_AUTH_KEY;
  if (!key) throw new Error(`${label} requires ABUSE_CH_AUTH_KEY (or the existing URLHAUS_AUTH_KEY).`);
  return fetchJson(endpoint, { method: 'POST', headers: { 'Auth-Key': key, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) });
}

async function queryThreatFox(type, indicator) {
  const json = await abuseChPost('https://threatfox-api.abuse.ch/api/v1/', { query: 'search_ioc', search_term: indicator }, 'ThreatFox');
  const rows = Array.isArray(json.data) ? json.data : (json.data ? [json.data] : []);
  return { source: 'ThreatFox', status: 'success', summary: rows.length ? 'ThreatFox returned matching malware indicators.' : `ThreatFox query completed: ${json.query_status || 'no match returned'}.`, data: { queryStatus: json.query_status, matches: rows.slice(0, 10).map(x => ({ ioc: x.ioc, iocType: x.ioc_type, threatType: x.threat_type, malware: x.malware, confidenceLevel: x.confidence_level, firstSeen: x.first_seen, lastSeen: x.last_seen, reference: x.reference })) } };
}

async function queryMalwareBazaar(type, indicator) {
  if (type !== 'hash') throw new Error('MalwareBazaar lookup currently supports MD5, SHA-1 and SHA-256 hashes only.');
  const key = process.env.ABUSE_CH_AUTH_KEY || process.env.URLHAUS_AUTH_KEY;
  if (!key) throw new Error('MalwareBazaar requires ABUSE_CH_AUTH_KEY (or the existing URLHAUS_AUTH_KEY).');
  const form = new URLSearchParams({ query: 'get_info', hash: indicator });
  const json = await fetchJson('https://mb-api.abuse.ch/api/v1/', { method: 'POST', headers: { 'Auth-Key': key, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form.toString() });
  const rows = Array.isArray(json.data) ? json.data : [];
  return { source: 'MalwareBazaar', status: 'success', summary: rows.length ? 'MalwareBazaar returned malware sample intelligence.' : `MalwareBazaar query completed: ${json.query_status || 'no match returned'}.`, data: { queryStatus: json.query_status, samples: rows.slice(0, 5).map(x => ({ sha256: x.sha256_hash, md5: x.md5_hash, sha1: x.sha1_hash, fileName: x.file_name, fileType: x.file_type, signature: x.signature, firstSeen: x.first_seen, deliveryMethod: x.delivery_method, tags: x.tags })) } };
}

async function queryRipeStat(type, indicator) {
  let resource = indicator;
  if (type === 'domain') {
    const records = await dns.lookup(indicator, { all: true });
    if (!records.length) throw new Error('RIPEstat could not resolve this domain to an IP address.');
    resource = records[0].address;
  } else if (type !== 'ip') throw new Error('RIPEstat network context currently supports IP addresses and domains.');
  const url = new URL('https://stat.ripe.net/data/network-info/data.json');
  url.searchParams.set('resource', resource);
  const json = await fetchJson(url, { headers: { Accept: 'application/json' } });
  const d = json.data || {};
  return { source: 'RIPEstat', status: 'success', summary: 'RIPEstat returned network registration and routing context.', data: { queriedResource: resource, prefix: d.prefix, asns: d.asns || [], holder: d.holder, relatedPrefixes: d.related_prefixes || [] } };
}

const SOURCE_FUNCTIONS = { virustotal: queryVirusTotal, abuseipdb: queryAbuseIPDB, urlhaus: queryUrlhaus, otx: queryOtx, shodan: queryShodan, threatfox: queryThreatFox, malwarebazaar: queryMalwareBazaar, ripestat: queryRipeStat };
const SOURCE_NAMES = { virustotal: 'VirusTotal', abuseipdb: 'AbuseIPDB', urlhaus: 'URLhaus', otx: 'AlienVault OTX', shodan: 'Shodan', threatfox: 'ThreatFox', malwarebazaar: 'MalwareBazaar', ripestat: 'RIPEstat' };

async function runSources(type, indicator, requested, userId) {
  const requestedIds = [...new Set(Array.isArray(requested) ? requested : [])];
  const data = await getIntegrationsForUser(userId);
  const nativeIds = requestedIds.filter(id => Object.hasOwn(SOURCE_FUNCTIONS, id));
  const customIds = requestedIds.filter(id => id.startsWith('custom:')).map(id => id.slice(7));
  if (!nativeIds.length && !customIds.length) throw new Error('Select at least one external API source.');
  const tasks = nativeIds.map(async id => {
    try { return await SOURCE_FUNCTIONS[id](type, indicator); }
    catch (error) { return { source: SOURCE_NAMES[id], status: 'unavailable', summary: safeErrorMessage(error), data: null }; }
  });
  for (const id of customIds) tasks.push((async () => {
    const item = data.apis.find(x => x.id === id);
    if (!item) return { source: 'Custom API', status: 'unavailable', summary: 'Saved custom API configuration was not found.', data: null };
    try {
      await safeCustomEndpoint(item.endpoint);
      const url = item.endpoint.replace('{indicator}', encodeURIComponent(indicator));
      const headers = { Accept: 'application/json' };
      if (item.authType === 'bearer') headers.Authorization = `Bearer ${item.secret}`;
      if (item.authType === 'header') headers[item.authHeader] = item.secret;
      const result = await fetchCustomJson(url, { method: item.method, headers }, 15000);
      return { source: item.name, status: 'success', summary: 'Custom API returned a response. Review the raw response and provider documentation.', data: result };
    } catch (error) { return { source: item.name, status: 'unavailable', summary: safeErrorMessage(error), data: null }; }
  })());
  const results = await Promise.all(tasks);
  const checkedAt = new Date().toISOString();
  return results.map((result, index) => ({ ...result, providerId: [...nativeIds, ...customIds.map(id => `custom:${id}`)][index] || null, checkedAt }));
}

const SYSTEM_INSTRUCTIONS = `You are AVENOR Intelligence, an assistant for defensive cybersecurity investigation and education. Analyse only the evidence supplied. Distinguish provider-reported facts from your own interpretation. Do not claim that an indicator is safe merely because no record was found. Explain uncertainty, missing sources, data freshness and limitations. Do not provide instructions for unauthorised access, exploitation, evasion, malware deployment or credential theft. Give defensive, lawful next steps. Use clear headings: Executive summary, Evidence, Assessment, Confidence and limitations, Recommended next steps. Never invent scan results or external lookups.`;

async function askOllama(prompt) {
  const baseUrl = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const model = PROVIDERS.ollama.model();
  const json = await fetchJson(`${baseUrl}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, stream: false, messages: [{ role: 'system', content: SYSTEM_INSTRUCTIONS }, { role: 'user', content: prompt }], options: { temperature: 0.2 } }) }, 120000);
  return { provider: 'Ollama (Local)', model, text: json.message?.content || 'The local model returned an empty response.' };
}

// LM Studio and llama.cpp expose OpenAI-compatible local chat-completions endpoints.
// Requests are sent only to the configured local base URLs, never to arbitrary user URLs.
async function askOpenAICompatibleLocal({ label, baseUrl, model }, prompt) {
  const root = baseUrl.replace(/\/$/, '');
  const json = await fetchJson(`${root}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'system', content: SYSTEM_INSTRUCTIONS }, { role: 'user', content: prompt }], temperature: 0.2, stream: false })
  }, 120000);
  return { provider: label, model, text: json.choices?.[0]?.message?.content || 'The local model returned an empty response.' };
}
async function askLMStudio(prompt) {
  return askOpenAICompatibleLocal({ label: 'LM Studio (Local)', baseUrl: process.env.LMSTUDIO_BASE_URL || 'http://127.0.0.1:1234', model: PROVIDERS.lmstudio.model() }, prompt);
}
async function askLlamaCpp(prompt) {
  return askOpenAICompatibleLocal({ label: 'llama.cpp (Local)', baseUrl: process.env.LLAMACPP_BASE_URL || 'http://127.0.0.1:8080', model: PROVIDERS.llamacpp.model() }, prompt);
}
const AI_FUNCTIONS = { ollama: askOllama, lmstudio: askLMStudio, llamacpp: askLlamaCpp };

const DNS_RECORD_TYPES = new Set(['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME', 'CAA']);
function validatePublicDomain(value) {
  if (typeof value !== 'string') throw new Error('Enter a valid public domain name.');
  const domain = value.trim().toLowerCase().replace(/\.$/, '');
  if (domain.length > 253 || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
    throw new Error('Enter a valid public domain name, such as example.com.');
  }
  return domain;
}

app.get('/api/dns', async (req, res) => {
  try {
    const rawDomain = String(req.query.domain || '').trim().toLowerCase();
    const domain = rawDomain.startsWith('_dmarc.') ? `_dmarc.${validatePublicDomain(rawDomain.slice(7))}` : validatePublicDomain(rawDomain);
    const type = String(req.query.type || 'A').toUpperCase();
    if (!DNS_RECORD_TYPES.has(type)) return res.status(400).json({ error: 'Choose a supported DNS record type.' });

    const resolverUrl = new URL('https://cloudflare-dns.com/dns-query');
    resolverUrl.searchParams.set('name', domain);
    resolverUrl.searchParams.set('type', type);
    const data = await fetchJson(resolverUrl, { headers: { accept: 'application/dns-json' } }, 10000);
    const statusNames = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' };
    const expectedType = { A: 1, NS: 2, CNAME: 5, MX: 15, TXT: 16, AAAA: 28, CAA: 257 }[type];
    const answers = (Array.isArray(data.Answer) ? data.Answer : [])
      .filter(record => record.type === expectedType)
      .map(record => ({ name: String(record.name || ''), type, ttl: Number(record.TTL) || 0, value: String(record.data || '') }));

    res.json({
      ok: true,
      domain,
      type,
      status: Number.isInteger(data.Status) ? data.Status : null,
      statusText: statusNames[data.Status] || `DNS status ${data.Status}`,
      answers,
      resolver: 'Cloudflare DNS-over-HTTPS',
      checkedAt: new Date().toISOString(),
      message: data.Comment || null
    });
  } catch (error) {
    const isInputError = /valid public domain/i.test(error.message);
    res.status(isInputError ? 400 : 502).json({ error: safeErrorMessage(error) });
  }
});

function isPublicAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b, c] = address.split('.').map(Number);
    // Conservative deny-list for private, loopback, link-local, shared, documentation,
    // benchmarking, multicast and other non-routable/reserved IPv4 ranges.
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 0 || b === 168)) return false;
    if (a === 192 && b === 0 && c === 2) return false;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  if (net.isIPv6(address)) {
    const value = address.toLowerCase();
    // Only accept global-unicast 2000::/3. This also excludes loopback, link-local,
    // unique-local, unspecified, multicast and IPv4-mapped IPv6 addresses.
    return value.startsWith('2') || value.startsWith('3');
  }
  return false;
}

app.post('/api/network/diagnostics', async (req, res) => {
  try {
    const domain = validatePublicDomain(req.body?.host);
    const port = Number(req.body?.port || 443);
    const allowedPorts = new Set([22, 53, 80, 443, 3389, 8080, 8443]);
    if (!allowedPorts.has(port)) return res.status(400).json({ error: 'Choose one of the supported diagnostic ports.' });
    const started = Date.now();
    const records = await dns.lookup(domain, { all: true, verbatim: true });
    const dnsMs = Date.now() - started;
    if (!records.length) throw new Error('The hostname did not resolve to an IP address.');
    if (records.some(record => !isPublicAddress(record.address))) return res.status(400).json({ error: 'Diagnostics are limited to public hosts. Private, local and reserved IP ranges are blocked.' });
    const target = records[0];
    const tcpStarted = Date.now();
    const tcp = await new Promise(resolve => {
      const socket = net.createConnection({ host: target.address, port, timeout: 4000 });
      let finished = false;
      const done = result => { if (finished) return; finished = true; socket.destroy(); resolve(result); };
      socket.once('connect', () => done({ reachable: true, durationMs: Date.now() - tcpStarted }));
      socket.once('timeout', () => done({ reachable: false, durationMs: Date.now() - tcpStarted, reason: 'Connection timed out after 4 seconds.' }));
      socket.once('error', error => done({ reachable: false, durationMs: Date.now() - tcpStarted, reason: error.code || 'Connection failed.' }));
    });
    res.json({ ok: true, host: domain, addresses: records.map(record => ({ address: record.address, family: record.family })), dnsMs, port, tcp, checkedAt: new Date().toISOString(), note: 'A failed TCP connection can mean the service is closed or filtered; it does not by itself indicate a security issue.' });
  } catch (error) {
    const inputError = /valid public domain/i.test(error.message);
    res.status(inputError ? 400 : 502).json({ error: safeErrorMessage(error) });
  }
});


// Custom integration credentials are encrypted per row and scoped to the signed-in account.
// Organization-wide sharing is deliberately not enabled until its admin UX and policy are complete.
function encryptionKey() {
  const secret = process.env.AVENOR_ENCRYPTION_KEY;
  if (!secret || secret.length < 32) throw new Error('Set AVENOR_ENCRYPTION_KEY (at least 32 characters) in .env before saving custom credentials.');
  return crypto.createHash('sha256').update(secret).digest();
}
function encryptIntegration(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
}
function decryptIntegration(raw) {
  const [ivHex, tagHex, dataHex] = String(raw || '').split(':');
  if (!ivHex || !tagHex || !dataHex) throw new Error('Stored integration credential is invalid.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8'));
}
async function getIntegrationsForUser(userId) {
  if (!workspacePool || !userId) throw new Error('Sign in with a verified AVENOR account to access custom integrations.');
  const result = await workspacePool.query(
    `SELECT id,kind,config_ciphertext,created_at FROM avenor_custom_integrations WHERE owner_user_id=$1 ORDER BY created_at DESC`, [userId]
  );
  const data = { ai: [], apis: [] };
  for (const row of result.rows) {
    const config = decryptIntegration(row.config_ciphertext);
    const item = { id: row.id, ...config, createdAt: row.created_at };
    data[row.kind === 'ai' ? 'ai' : 'apis'].push(item);
  }
  return data;
}
async function saveIntegration(userId, kind, item) {
  if (!userId) throw new Error('Sign in with an AVENOR account before saving integrations.');
  await workspacePool.query(
    `INSERT INTO avenor_custom_integrations(id,owner_user_id,kind,config_ciphertext)
     VALUES($1,$2,$3,$4)`, [item.id, userId, kind, encryptIntegration(item)]
  );
}
async function findIntegration(userId, kind, id) {
  if (!userId) return null;
  const result = await workspacePool.query(
    `SELECT id,kind,config_ciphertext,created_at FROM avenor_custom_integrations WHERE id=$1 AND owner_user_id=$2 AND kind=$3`, [id,userId,kind]
  );
  const row = result.rows[0];
  return row ? { id: row.id, ...decryptIntegration(row.config_ciphertext), createdAt: row.created_at } : null;
}
function publicIntegration(item) {
  const { secret, ...safe } = item;
  return { ...safe, hasSecret: Boolean(secret) };
}
async function safeCustomEndpoint(value) {
  let u;
  try { u = new URL(value); } catch { throw new Error('Enter a valid HTTPS endpoint URL.'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port && !['443','8443'].includes(u.port)) throw new Error('Custom cloud endpoints must use HTTPS on port 443 or 8443. Local/private endpoints should use a native local runtime.');
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || net.isIP(host) || host === 'metadata.google.internal') throw new Error('Use a public HTTPS hostname. Private and local addresses are blocked for custom cloud integrations.');
  const resolved = await dns.lookup(host, { all: true });
  if (!resolved.length || resolved.some(record => !isPublicAddress(record.address))) throw new Error('This hostname resolves to a private, local or reserved address and cannot be used.');
  return u.toString();
}

// Resolve once, reject mixed public/private answers, then pin the TLS connection to
// one of those validated addresses. This closes the validate-then-fetch DNS rebinding gap.
async function fetchCustomJson(rawUrl, options = {}, timeoutMs = 15000) {
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && !['443', '8443'].includes(url.port))) {
    throw new Error('Custom cloud endpoints must use public HTTPS on port 443 or 8443.');
  }
  const host = url.hostname.toLowerCase();
  if (net.isIP(host) || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new Error('Private and local destinations are blocked for custom cloud integrations.');
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length || records.some(r => !isPublicAddress(r.address))) {
    throw new Error('This hostname resolves to a private, local or reserved address and cannot be used.');
  }
  const pinned = records[0];
  const method = String(options.method || 'GET').toUpperCase();
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  const body = options.body;
  return new Promise((resolve, reject) => {
    const req = https.request({
      protocol: 'https:', hostname: host, port: url.port || 443,
      path: `${url.pathname}${url.search}`, method, headers,
      servername: host, rejectUnauthorized: true,
      lookup: (_hostname, _opts, callback) => callback(null, pinned.address, pinned.family),
      timeout: timeoutMs
    }, response => {
      if (response.statusCode >= 300 && response.statusCode < 400) {
        response.resume(); return reject(new Error('Redirects are not permitted for custom integrations.'));
      }
      const chunks = []; let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 1024 * 1024) { req.destroy(new Error('Custom API response exceeded the 1 MB limit.')); }
        else chunks.push(chunk);
      });
      response.on('end', () => {
        if (size > 1024 * 1024) return;
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = text ? JSON.parse(text) : {}; } catch { return reject(new Error('Custom API returned invalid JSON.')); }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          const message = json?.error?.message || json?.message || `Custom API returned HTTP ${response.statusCode}.`;
          return reject(new Error(String(message).slice(0, 200)));
        }
        resolve(json);
      });
    });
    req.on('timeout', () => req.destroy(new Error('Custom API request timed out.')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}
function cleanName(value) {
  const name = String(value || '').trim();
  if (!name || name.length > 60) throw new Error('Give this integration a name (up to 60 characters).');
  return name;
}
app.get('/api/integrations', async (req, res) => {
  try {
    const data = await getIntegrationsForUser(req.session.userId);
    res.json({ ok: true, ai: data.ai.map(publicIntegration), apis: data.apis.map(publicIntegration), encryptionReady: Boolean(process.env.AVENOR_ENCRYPTION_KEY && process.env.AVENOR_ENCRYPTION_KEY.length >= 32), scope: 'personal' });
  } catch (e) { res.status(503).json({ error: safeErrorMessage(e) }); }
});
app.post('/api/integrations/ai', async (req, res) => {
  try {
    const item = { id: crypto.randomUUID(), name: cleanName(req.body?.name), endpoint: await safeCustomEndpoint(req.body?.endpoint), model: cleanName(req.body?.model), secret: String(req.body?.secret || '').trim(), format: 'openai-compatible', createdAt: new Date().toISOString() };
    if (!item.secret || item.secret.length > 500) throw new Error('Enter a valid API key.');
    await saveIntegration(req.session.userId, 'ai', item);
    res.json({ ok: true, integration: publicIntegration(item) });
  } catch (e) { res.status(400).json({ error: safeErrorMessage(e) }); }
});
app.post('/api/integrations/api', async (req, res) => {
  try {
    const method = String(req.body?.method || 'GET').toUpperCase();
    if (!['GET','POST'].includes(method)) throw new Error('Only GET and POST custom API requests are supported.');
    const endpoint = await safeCustomEndpoint(req.body?.endpoint);
    if (!endpoint.includes('{indicator}')) throw new Error('Include {indicator} in the endpoint URL so AVENOR knows where to insert the investigated value.');
    const authType = String(req.body?.authType || 'bearer');
    if (!['bearer','header','none'].includes(authType)) throw new Error('Choose a supported authentication method.');
    const authHeader = String(req.body?.authHeader || 'X-API-Key').trim();
    if (authType === 'header' && !/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,80}$/.test(authHeader)) throw new Error('Enter a valid custom HTTP header name.');
    const item = { id: crypto.randomUUID(), name: cleanName(req.body?.name), endpoint, method, authType, authHeader, secret: String(req.body?.secret || '').trim(), createdAt: new Date().toISOString() };
    if (authType !== 'none' && (!item.secret || item.secret.length > 500)) throw new Error('Enter the API credential.');
    await saveIntegration(req.session.userId, 'api', item);
    res.json({ ok: true, integration: publicIntegration(item) });
  } catch (e) { res.status(400).json({ error: safeErrorMessage(e) }); }
});
app.delete('/api/integrations/:kind/:id', async (req, res) => {
  try {
    const kind = req.params.kind === 'ai' ? 'ai' : req.params.kind === 'api' ? 'api' : null;
    if (!kind) return res.status(400).json({ error: 'Unknown integration type.' });
    const result = await workspacePool.query('DELETE FROM avenor_custom_integrations WHERE id=$1 AND owner_user_id=$2 AND kind=$3', [req.params.id,req.session.userId,kind]);
    if (!result.rowCount) return res.status(404).json({ error: 'Integration not found in your personal workspace.' });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: safeErrorMessage(e) }); }
});
app.post('/api/integrations/:kind/:id/test', async (req, res) => {
  try {
    if (req.params.kind === 'ai') {
      const item = await findIntegration(req.session.userId, 'ai', req.params.id); if (!item) return res.status(404).json({ error: 'AI integration not found in your personal workspace.' });
      await safeCustomEndpoint(item.endpoint);
      const result = await fetchCustomJson(`${item.endpoint.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${item.secret}` }, body: JSON.stringify({ model: item.model, messages: [{ role: 'user', content: 'Reply with the single word AVENOR.' }], max_tokens: 10, stream: false }) }, 20000);
      return res.json({ ok: true, message: 'AI connection successful.', model: result.model || item.model });
    }
    if (req.params.kind === 'api') {
      const item = await findIntegration(req.session.userId, 'api', req.params.id); if (!item) return res.status(404).json({ error: 'API integration not found in your personal workspace.' });
      await safeCustomEndpoint(item.endpoint);
      const url = item.endpoint.replace('{indicator}', encodeURIComponent('8.8.8.8'));
      const headers = { Accept: 'application/json' };
      if (item.authType === 'bearer') headers.Authorization = `Bearer ${item.secret}`;
      if (item.authType === 'header') headers[item.authHeader] = item.secret;
      const result = await fetchCustomJson(url, { method: item.method, headers }, 12000);
      return res.json({ ok: true, message: 'API connection successful.', sample: result });
    }
    res.status(400).json({ error: 'Unknown integration type.' });
  } catch (e) { res.status(502).json({ error: safeErrorMessage(e) }); }
});

async function checkLocalAIProvider(id) {
  const base = ({
    ollama: (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, ''),
    lmstudio: (process.env.LMSTUDIO_BASE_URL || 'http://127.0.0.1:1234').replace(/\/$/, ''),
    llamacpp: (process.env.LLAMACPP_BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '')
  })[id];
  const endpoint = id === 'ollama' ? `${base}/api/tags` : `${base}/v1/models`;
  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(1800) });
    return response.ok;
  } catch { return false; }
}

app.get('/api/workspace', async (req, res) => {
  if (!workspacePool) return res.status(503).json({ error: 'Private account workspaces require PostgreSQL. Configure DATABASE_URL; browser-local storage is not enabled for multi-user accounts.' });
  if (!req.session.userId) return res.status(403).json({ error: 'Your account identity is not initialized. Sign out and sign in again.' });
  try {
    await ensureWorkspaceSchema();
    const result = await workspacePool.query(
      `SELECT history, cases, updated_at FROM avenor_workspaces
       WHERE owner_user_id = $1 AND organization_id IS NULL`, [req.session.userId]
    );
    const row = result.rows[0];
    res.json({ enabled: true, storage: 'postgresql', userKey: req.session.userId, history: row?.history || [], cases: row?.cases || [], updatedAt: row?.updated_at || null });
  } catch (error) {
    console.error('Workspace database read failed:', error.message);
    res.status(503).json({ error: 'Private workspace storage is unavailable. Check the database migration and connectivity.' });
  }
});

app.put('/api/workspace', async (req, res) => {
  if (!workspacePool) return res.status(503).json({ error: 'Private account workspaces require PostgreSQL.' });
  if (!req.session.userId) return res.status(403).json({ error: 'Your account identity is not initialized. Sign out and sign in again.' });
  const history = req.body?.history;
  const cases = req.body?.cases;
  if (!Array.isArray(history) || !Array.isArray(cases) || history.length > 200 || cases.length > 200) {
    return res.status(400).json({ error: 'Workspace data must contain arrays with no more than 200 investigations and 200 cases.' });
  }
  const bytes = Buffer.byteLength(JSON.stringify({ history, cases }), 'utf8');
  if (bytes > 1800 * 1024) return res.status(413).json({ error: 'Workspace is too large to save. Export older investigation details and reduce stored data.' });
  try {
    await ensureWorkspaceSchema();
    const result = await workspacePool.query(
      `INSERT INTO avenor_workspaces (user_email, owner_user_id, organization_id, history, cases, updated_at)
       VALUES ($1, $2, NULL, $3::jsonb, $4::jsonb, NOW())
       ON CONFLICT (user_email) DO UPDATE
       SET owner_user_id = EXCLUDED.owner_user_id, organization_id = NULL,
           history = EXCLUDED.history, cases = EXCLUDED.cases, updated_at = NOW()
       WHERE avenor_workspaces.owner_user_id IS NULL OR avenor_workspaces.owner_user_id = EXCLUDED.owner_user_id
       RETURNING updated_at`,
      [String(req.session.user || '').toLowerCase(), req.session.userId, JSON.stringify(history), JSON.stringify(cases)]
    );
    if (!result.rowCount) return res.status(409).json({ error: 'This workspace is already assigned to a different account. No data was changed.' });
    res.json({ ok: true, storage: 'postgresql', updatedAt: result.rows[0].updated_at });
  } catch (error) {
    console.error('Workspace database write failed:', error.message);
    res.status(503).json({ error: 'Could not save the private workspace. Your current browser copy remains available.' });
  }
});

app.get('/api/health', async (req, res) => {
  const aiProviders = await Promise.all(getProviderStatus().map(async provider => ({
    ...provider,
    supported: true,
    configured: await checkLocalAIProvider(provider.id)
  })));
  const custom = await getIntegrationsForUser(req.session.userId);
  res.json({ ok: true, service: 'AVENOR Intelligence API', workspaceStorage: workspacePool ? 'postgresql' : 'browser-local', aiProviders, customAI: custom.ai.map(publicIntegration), customAPIs: custom.apis.map(publicIntegration), encryptionReady: Boolean(process.env.AVENOR_ENCRYPTION_KEY && process.env.AVENOR_ENCRYPTION_KEY.length >= 32), threatSources: [
    { id: 'virustotal', name: 'VirusTotal', configured: Boolean(process.env.VIRUSTOTAL_API_KEY) },
    { id: 'abuseipdb', name: 'AbuseIPDB', configured: Boolean(process.env.ABUSEIPDB_API_KEY) },
    { id: 'urlhaus', name: 'URLhaus', configured: Boolean(process.env.URLHAUS_AUTH_KEY || process.env.ABUSE_CH_AUTH_KEY) },
    { id: 'otx', name: 'AlienVault OTX', configured: Boolean(process.env.OTX_API_KEY) },
    { id: 'shodan', name: 'Shodan', configured: Boolean(process.env.SHODAN_API_KEY) },
    { id: 'threatfox', name: 'ThreatFox', configured: Boolean(process.env.ABUSE_CH_AUTH_KEY || process.env.URLHAUS_AUTH_KEY) },
    { id: 'malwarebazaar', name: 'MalwareBazaar', configured: Boolean(process.env.ABUSE_CH_AUTH_KEY || process.env.URLHAUS_AUTH_KEY) },
    { id: 'ripestat', name: 'RIPEstat', configured: true }
  ] });
});

app.post('/api/investigate', async (req, res) => {
  try {
    const type = String(req.body?.type || '');
    const indicator = validateIndicator(type, req.body?.indicator);
    const mode = String(req.body?.mode || 'combined');
    const provider = String(req.body?.provider || 'ollama');
    if (!['ai', 'apis', 'combined'].includes(mode)) return res.status(400).json({ error: 'Choose a valid investigation mode.' });
    let sources = [];
    let ai = null;
    if (mode === 'apis' || mode === 'combined') sources = await runSources(type, indicator, req.body?.sources, req.session.userId);
    if (mode === 'ai' || mode === 'combined') {
      const userQuestion = typeof req.body?.question === 'string' ? req.body.question.slice(0, 1200) : '';
      const prompt = `Indicator type: ${type}\nIndicator: ${indicator}\nInvestigation mode: ${mode}\n\nExternal provider results (may contain missing or unavailable sources):\n${JSON.stringify(sources, null, 2)}\n\nUser's question: ${userQuestion || 'Assess the supplied information and suggest defensive next steps.'}\n\nAnalyse only this information. State clearly when there is insufficient evidence. Do not invent provider findings, relationships, dates or external lookups.`;
      if (provider.startsWith('custom:')) {
        const custom = (await getIntegrationsForUser(req.session.userId)).ai.find(x => x.id === provider.slice(7));
        if (!custom) return res.status(400).json({ error: 'Custom AI provider was not found.' });
        await safeCustomEndpoint(custom.endpoint);
        const result = await fetchCustomJson(`${custom.endpoint.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${custom.secret}` }, body: JSON.stringify({ model: custom.model, messages: [{ role: 'system', content: SYSTEM_INSTRUCTIONS }, { role: 'user', content: prompt }], temperature: 0.2, stream: false }) }, 120000);
        ai = { provider: custom.name, model: custom.model, text: result.choices?.[0]?.message?.content || 'The custom AI returned an empty response.' };
      } else {
      if (!Object.hasOwn(AI_FUNCTIONS, provider)) return res.status(400).json({ error: 'Choose a supported AI provider.' });
      if (!PROVIDERS[provider].configured()) return res.status(503).json({ error: `${PROVIDERS[provider].label} is not configured. Start its local model server and check its AVENOR connection settings.` });
      ai = await AI_FUNCTIONS[provider](prompt);
      }
    }
    res.json({ ok: true, createdAt: new Date().toISOString(), indicator: { type, value: indicator }, mode, sources, ai, notice: 'Results reflect only the sources successfully queried. No result is not proof that an indicator is safe.' });
  } catch (error) {
    const status = /valid|select at least|choose/i.test(error.message) ? 400 : 502;
    res.status(status).json({ error: safeErrorMessage(error) });
  }
});

app.get('/login.html', (req, res) => {
  if (req.session?.authenticated) return res.redirect('/index.html');
  res.sendFile(path.join(ROOT, 'login.html'));
});
app.use((req, res, next) => {
  const protectedPages = ['/', '/index.html', '/shop.html', '/intelligence.html', '/network-lab.html', '/integrations.html'];
  if (protectedPages.includes(req.path)) return requireAuth(req, res, next);
  next();
});
// Serve only browser-facing asset directories. Do not expose server.js, .env.example,
// setup scripts, package metadata, audit notes, or encrypted integration storage via static hosting.
for (const assetDir of ['css', 'js', 'images', 'data']) {
  app.use(`/${assetDir}`, express.static(path.join(ROOT, assetDir), {
    dotfiles: 'deny',
    index: false,
    fallthrough: false,
    maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0
  }));
}

// Serve each actual application page explicitly. Without these routes, the
// catch-all below returned index.html for every .html URL, making navigation
// appear to work while always showing the homepage.
const PAGE_ROUTES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/shop.html': 'shop.html',
  '/intelligence.html': 'intelligence.html',
  '/network-lab.html': 'network-lab.html',
  '/integrations.html': 'integrations.html',
  '/organization.html': 'organization.html'
};
for (const [route, filename] of Object.entries(PAGE_ROUTES)) {
  app.get(route, requireAuth, (_req, res) => res.sendFile(path.join(ROOT, filename)));
}
app.get('*', requireAuth, (_req, res) => res.status(404).send('Page not found'));
(async () => {
  await ensureWorkspaceSchema();
  await workspacePool.query(`CREATE TABLE IF NOT EXISTS avenor_http_sessions (sid TEXT PRIMARY KEY, sess JSONB NOT NULL, expire TIMESTAMPTZ NOT NULL); CREATE INDEX IF NOT EXISTS avenor_http_sessions_expire_idx ON avenor_http_sessions(expire);`);
  await workspacePool.query(`CREATE TABLE IF NOT EXISTS avenor_custom_integrations (id UUID PRIMARY KEY, owner_user_id UUID NOT NULL REFERENCES avenor_users(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('ai','api')), config_ciphertext TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE INDEX IF NOT EXISTS avenor_custom_integrations_owner_idx ON avenor_custom_integrations(owner_user_id,kind,created_at DESC); ALTER TABLE avenor_custom_integrations ENABLE ROW LEVEL SECURITY; ALTER TABLE avenor_http_sessions ENABLE ROW LEVEL SECURITY;`);
  app.listen(PORT, HOST, () => console.log(`AVENOR is running at http://${HOST}:${PORT}`));
})().catch(error => { console.error('AVENOR startup failed:', error.message); process.exit(1); });
