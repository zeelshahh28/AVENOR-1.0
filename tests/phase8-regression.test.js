'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const server = read('server.js');
const organization = read('js/organization.js');

test('case report CRUD routes are present and gated by the case unlock helper', () => {
  for (const route of [
    "app.get('/api/cases/:caseId/reports'",
    "app.post('/api/cases/:caseId/reports'",
    "app.patch('/api/cases/:caseId/reports/:reportId'",
    "app.delete('/api/cases/:caseId/reports/:reportId'"
  ]) assert.ok(server.includes(route), `Missing route ${route}`);
  assert.ok(server.includes('authorizeUnlockedCase(req,res,req.params.caseId)'));
});

test('saved investigations can only be linked from the signed-in user workspace', () => {
  assert.ok(server.includes("app.post('/api/cases/:caseId/investigations'"));
  assert.ok(server.includes('WHERE owner_user_id=$1 AND organization_id IS NULL'));
  assert.ok(server.includes('investigation is not in your personal saved history'));
  assert.ok(server.includes('UNIQUE(case_id,investigation_id)') || read('database/migrations/010-case-investigation-links.sql').includes('UNIQUE(case_id,investigation_id)'));
});

test('evidence deletion and file management have server routes and UI controls', () => {
  assert.ok(server.includes("app.delete('/api/cases/:caseId/evidence/:evidenceId'"));
  assert.ok(server.includes("app.delete('/api/cases/:caseId/files/:fileId'"));
  assert.ok(organization.includes('data-delete-evidence'));
  assert.ok(organization.includes('data-delete-file'));
});

test('private evidence storage keeps the service-role key server-side and verifies file hashes', () => {
  assert.ok(server.includes('SUPABASE_SERVICE_ROLE_KEY'));
  assert.ok(server.includes('Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`'));
  assert.ok(server.includes("crypto.createHash('sha256').update(contents).digest('hex')"));
  assert.ok(!read('js/organization.js').includes('SUPABASE_SERVICE_ROLE_KEY'));
});

test('all additive Phase 8 migrations are present', () => {
  for (const migration of [
    '008-private-supabase-storage.sql',
    '009-case-reports.sql',
    '010-case-investigation-links.sql'
  ]) assert.ok(fs.existsSync(path.join(root, 'database', 'migrations', migration)), `Missing ${migration}`);
});


test('native provider JSON responses are streamed with a hard size cap', () => {
  assert.ok(server.includes("const maxBytes = 2 * 1024 * 1024"));
  assert.ok(server.includes("Provider response exceeded the 2 MB limit."));
  assert.ok(server.includes("await reader.cancel()"));
  assert.ok(server.includes("Provider returned invalid JSON."));
});

test('private runtime files and dependencies are excluded from source control', () => {
  const ignore = read('.gitignore');
  for (const entry of ['node_modules/', '.env', 'private-evidence/', '.avenor-sessions.json']) {
    assert.ok(ignore.includes(entry), `Missing ${entry} in .gitignore`);
  }
});

test('static hosting is restricted to browser asset directories', () => {
  assert.ok(server.includes("for (const assetDir of ['css', 'js', 'images', 'data'])"));
  assert.ok(server.includes("app.get('*', requireAuth"));
  assert.ok(!server.includes("app.use(express.static(ROOT))"));
});


test('authenticated navigation exposes a working sign-out control', () => {
  const authUi = read('js/auth-ui.js');
  const styles = read('css/styles.css');
  assert.ok(authUi.includes("button.className = 'logout-button'"));
  assert.ok(authUi.includes("fetch('/api/auth/logout'"));
  assert.ok(authUi.includes("window.location.replace('/login.html')"));
  assert.ok(styles.includes('.main-nav .logout-button'));
  assert.ok(server.includes("app.post('/api/auth/logout'"));
});
