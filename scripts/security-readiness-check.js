#!/usr/bin/env node
'use strict';

require('dotenv').config();
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const requiredTables = [
  'avenor_users', 'avenor_workspaces', 'avenor_organizations',
  'avenor_memberships', 'avenor_invitations', 'avenor_cases',
  'avenor_case_passwords', 'avenor_case_access', 'avenor_case_evidence',
  'avenor_case_timeline', 'avenor_case_files', 'avenor_case_reports', 'avenor_case_investigations', 'avenor_http_sessions', 'avenor_custom_integrations'
];
const sensitiveTables = [
  'avenor_workspaces', 'avenor_organizations', 'avenor_memberships',
  'avenor_invitations', 'avenor_cases', 'avenor_case_passwords',
  'avenor_case_access', 'avenor_case_evidence', 'avenor_case_timeline', 'avenor_case_files', 'avenor_case_reports', 'avenor_case_investigations',
  'avenor_custom_integrations', 'avenor_http_sessions'
];
const results = [];
function record(name, ok, detail) {
  results.push({ check: name, status: ok ? 'PASS' : 'FAIL', detail });
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}\n`);
}

async function main() {
  record('Node.js runtime', Number(process.versions.node.split('.')[0]) >= 20, `v${process.versions.node}; requires >=20`);
  record('Local-only bind configuration', ['127.0.0.1', '::1', 'localhost'].includes(process.env.HOST || '127.0.0.1'), `HOST=${process.env.HOST || '127.0.0.1'}`);
  record('Session secret configured', Boolean(process.env.AVENOR_SESSION_SECRET && process.env.AVENOR_SESSION_SECRET.length >= 32 && !process.env.AVENOR_SESSION_SECRET.includes('replace-with-')), 'value is not displayed');
  record('Integration encryption key configured', Boolean(process.env.AVENOR_ENCRYPTION_KEY && /^[a-f0-9]{64}$/i.test(process.env.AVENOR_ENCRYPTION_KEY)), 'expects 32 random bytes encoded as 64 hex characters; value is not displayed');
  record('PostgreSQL URL configured', Boolean(process.env.DATABASE_URL), 'value is not displayed');
  const privateEvidencePath = path.resolve(root, process.env.AVENOR_PRIVATE_EVIDENCE_DIR || 'private-evidence');
  const publicDirs = ['css','js','images','data'].map(name => path.resolve(root,name));
  record('Evidence storage outside static asset directories', !publicDirs.some(dir => privateEvidencePath === dir || privateEvidencePath.startsWith(dir + path.sep)), 'private evidence path is not inside a served asset directory');
  record('Supabase TLS verification enabled', process.env.PGSSL === 'true' && Boolean(process.env.SUPABASE_CA_CERT_PATH || fs.existsSync(path.join(root, 'database', 'prod-ca-2021.crt'))), 'PGSSL=true and project CA certificate required for Supabase');
  const cloudEvidenceConfigured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.SUPABASE_PRIVATE_EVIDENCE_BUCKET);
  record('Private cloud evidence storage configuration', cloudEvidenceConfigured, cloudEvidenceConfigured ? 'Supabase Storage credentials and bucket are configured' : 'not configured; local private disk is for local testing only');
  const serverSource = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const organizationSource = fs.readFileSync(path.join(root, 'js', 'organization.js'), 'utf8');
  const migrationSource = fs.readFileSync(path.join(root, 'database', 'migrations', '009-case-reports.sql'), 'utf8');
  const linkMigrationSource = fs.readFileSync(path.join(root, 'database', 'migrations', '010-case-investigation-links.sql'), 'utf8');
  record('Case report CRUD routes present', ['/api/cases/:caseId/reports', '/api/cases/:caseId/reports/:reportId'].every(route => serverSource.includes(route)), 'list/create/update/delete route definitions checked statically');
  record('Case evidence deletion route present', serverSource.includes("app.delete('/api/cases/:caseId/evidence/:evidenceId'"), 'route definition checked statically');
  record('Saved investigation linking routes present', serverSource.includes("app.post('/api/cases/:caseId/investigations'") && serverSource.includes("app.delete('/api/cases/:caseId/investigations/:investigationId'"), 'routes checked statically');
  record('Evidence management controls present', organizationSource.includes('data-delete-file') && organizationSource.includes('data-delete-evidence') && organizationSource.includes('data-delete-report'), 'file, evidence and report controls checked statically');
  record('Case reports table migration present', migrationSource.includes('CREATE TABLE IF NOT EXISTS avenor_case_reports'), 'migration 009 checked statically');
  record('Case investigation links migration present', linkMigrationSource.includes('CREATE TABLE IF NOT EXISTS avenor_case_investigations'), 'migration 010 checked statically');

  const migrationDir = path.join(root, 'database', 'migrations');
  for (let n = 1; n <= 10; n++) {
    const prefix = String(n).padStart(3, '0');
    const found = fs.readdirSync(migrationDir).some(name => name.startsWith(`${prefix}-`) && name.endsWith('.sql'));
    record(`Migration ${prefix} file present`, found, found ? 'file found' : 'missing migration file');
  }

  if (!process.env.DATABASE_URL) {
    record('Database schema inspection', false, 'DATABASE_URL is not configured; live database checks were skipped');
    process.exitCode = 1;
    return;
  }

  const caPath = process.env.SUPABASE_CA_CERT_PATH
    ? path.resolve(root, process.env.SUPABASE_CA_CERT_PATH)
    : path.join(root, 'database', 'prod-ca-2021.crt');
  const ssl = process.env.PGSSL === 'true'
    ? { ca: fs.readFileSync(caPath, 'utf8'), rejectUnauthorized: true }
    : undefined;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 1, connectionTimeoutMillis: 7000 });
  try {
    await pool.query('SELECT 1');
    record('PostgreSQL connection', true, 'read-only connectivity check succeeded');
    const tableRows = await pool.query(`SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='public'`);
    const tables = new Map(tableRows.rows.map(row => [row.tablename, row]));
    for (const name of requiredTables) record(`Table ${name}`, tables.has(name), tables.has(name) ? 'present' : 'missing; run the applicable migration');
    for (const name of sensitiveTables) {
      const row = tables.get(name);
      record(`RLS enabled: ${name}`, Boolean(row?.rowsecurity), row ? `rowsecurity=${row.rowsecurity}` : 'table missing');
    }
    const sessionIndex = await pool.query(`SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='avenor_http_sessions' AND indexdef ILIKE '%expire%'`);
    record('Session expiry index', sessionIndex.rowCount > 0, sessionIndex.rowCount ? 'expiry index found' : 'missing expiry index');
    const ownerIndex = await pool.query(`SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='avenor_custom_integrations' AND indexdef ILIKE '%owner_user_id%'`);
    record('Integration owner index', ownerIndex.rowCount > 0, ownerIndex.rowCount ? 'owner index found' : 'missing owner index');
    const orphan = await pool.query(`SELECT COUNT(*)::int AS count FROM avenor_custom_integrations i LEFT JOIN avenor_users u ON u.id=i.owner_user_id WHERE u.id IS NULL`).catch(() => ({ rows: [{ count: -1 }] }));
    record('No orphaned custom integrations', orphan.rows[0].count === 0, orphan.rows[0].count === -1 ? 'query unavailable' : `${orphan.rows[0].count} orphaned rows`);
  } catch (error) {
    record('PostgreSQL schema inspection', false, `${error.code || 'DB_ERROR'}: ${String(error.message).slice(0, 180)}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }

  const failures = results.filter(item => item.status === 'FAIL');
  const reportPath = path.join(root, 'SECURITY-READINESS-RESULTS.json');
  fs.writeFileSync(reportPath, JSON.stringify({ generatedAt: new Date().toISOString(), summary: { passed: results.length - failures.length, failed: failures.length }, results }, null, 2), { mode: 0o600 });
  process.stdout.write(`\n${results.length - failures.length} passed, ${failures.length} failed. Report: SECURITY-READINESS-RESULTS.json\n`);
  if (failures.length) process.exitCode = 1;
}

main().catch(error => { console.error(`Readiness check failed: ${error.message}`); process.exitCode = 1; });
