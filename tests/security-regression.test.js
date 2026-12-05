'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const migration001 = fs.readFileSync(path.join(root, 'database/migrations/001-multitenant-foundation.sql'), 'utf8');
const migration006 = fs.readFileSync(path.join(root, 'database/migrations/006-postgres-sessions-and-private-integrations.sql'), 'utf8');

test('Supabase session stores encrypted logout access token only; no refresh token is persisted', () => {
  assert.match(server, /supabaseLogoutToken\s*=\s*encryptSessionToken\(tokens\.access_token, SESSION_SECRET\)/);
  assert.doesNotMatch(server, /supabaseRefreshToken/);
  assert.doesNotMatch(server, /req\.session\.supabaseAccessToken\s*=/);
  assert.match(server, /decryptSessionToken\(req\.session\.supabaseLogoutToken, SESSION_SECRET\)/);
});

test('expired PostgreSQL session rows are pruned at startup and periodically', () => {
  assert.match(server, /DELETE FROM avenor_http_sessions WHERE expire <= NOW\(\)/);
  assert.match(server, /DELETE FROM avenor_sessions WHERE expires_at <= NOW\(\)/);
  assert.match(server, /setInterval\(\(\) =>/);
});

test('network diagnostics are opt-in, verified-account-only, rate-limited and restricted to web ports', () => {
  assert.match(server, /app\.post\('\/api\/network\/diagnostics', requireVerifiedSupabaseAccount, rateLimit/);
  assert.match(server, /NETWORK_DIAGNOSTICS_ENABLED !== 'true'/);
  assert.match(server, /new Set\(\[80, 443\]\)/);
});

test('runtime no longer creates schema; migrations define the required tables', () => {
  assert.match(server, /to_regclass\('public\.' \|\| name\)/);
  assert.doesNotMatch(server, /CREATE TABLE IF NOT EXISTS avenor_http_sessions/);
  assert.doesNotMatch(server, /CREATE TABLE IF NOT EXISTS avenor_users/);
  assert.equal((server.match(/async function ensureWorkspaceSchema\(/g) || []).length, 1);
  assert.match(migration001, /CREATE TABLE IF NOT EXISTS avenor_workspaces/);
  assert.match(migration006, /CREATE TABLE IF NOT EXISTS avenor_http_sessions/);
  assert.match(migration006, /CREATE TABLE IF NOT EXISTS avenor_custom_integrations/);
  assert.match(server, /'avenor_case_investigations'/);
});

test('case report print action does not use an inline event handler', () => {
  assert.match(server, /id="print-report" type="button"/);
  assert.match(server, /src="\/js\/report-print\.js" defer/);
  assert.doesNotMatch(server, /onclick="window\.print\(\)"/);
  const intelligence = fs.readFileSync(path.join(root, 'js/intelligence.js'), 'utf8');
  assert.doesNotMatch(intelligence, /onclick=\\\"window\.print\(\)\\\"/);
  assert.match(intelligence, /getElementById\('print-report'\).*window\.print/);
});

test('registration failures do not return raw Supabase error messages', () => {
  const route = server.slice(server.indexOf("app.post('/api/auth/register'"), server.indexOf("app.get('/auth/confirm'"));
  assert.match(route, /We could not process the registration request right now/);
  assert.doesNotMatch(route, /res\.status\(400\)\.json\(\{ error: error\.message \}\)/);
});

test('case authorization checks membership and explicit case grants before unlock', () => {
  assert.match(server, /async function getCaseContext[\s\S]*?m\.organization_id=c\.organization_id AND m\.user_id=\$2 AND m\.status='active'/);
  assert.match(server, /async function authorizeUnlockedCase[\s\S]*?SELECT 1 FROM avenor_case_access WHERE case_id=\$1 AND user_id=\$2/);
  assert.match(server, /unlockedCases\?\.\[caseId\] > Date\.now\(\)/);
});
