#!/usr/bin/env node
'use strict';

require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');

const root = path.resolve(__dirname, '..');
const baseUrl = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '');
const bucket = String(process.env.SUPABASE_PRIVATE_EVIDENCE_BUCKET || 'avenor-private-evidence');
const evidenceDir = path.resolve(root, process.env.AVENOR_PRIVATE_EVIDENCE_DIR || 'private-evidence');
const apply = process.argv.includes('--apply');
const maxBytes = 10 * 1024 * 1024;
const allowedTypes = ['application/pdf','image/png','image/jpeg','image/webp','text/plain','text/csv'];

function objectUrl(objectPath) {
  return `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath.split('/').map(encodeURIComponent).join('/')}`;
}
async function storageRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      ...(options.headers || {})
    }
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Supabase Storage request failed (${response.status}): ${detail.slice(0, 200)}`);
  }
  return response;
}
async function ensurePrivateBucket() {
  const listResponse = await storageRequest(`${baseUrl}/storage/v1/bucket`);
  const buckets = await listResponse.json();
  const existing = buckets.find(item => item.name === bucket || item.id === bucket);
  if (existing) {
    if (existing.public !== false) throw new Error(`Bucket ${bucket} exists but its private status could not be confirmed. Verify that public access is disabled in Supabase Storage before continuing.`);
    return;
  }
  await storageRequest(`${baseUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: bucket, name: bucket, public: false, file_size_limit: maxBytes, allowed_mime_types: allowedTypes })
  });
  process.stdout.write(`Created private Supabase Storage bucket: ${bucket}\n`);
}
async function main() {
  if (!baseUrl || !serviceKey || !process.env.DATABASE_URL) {
    throw new Error('Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and DATABASE_URL in the server .env before running this script.');
  }
  if (!/^[a-z0-9][a-z0-9._-]{1,62}$/i.test(bucket)) throw new Error('Bucket name contains unsupported characters.');
  const caPath = process.env.SUPABASE_CA_CERT_PATH ? path.resolve(root, process.env.SUPABASE_CA_CERT_PATH) : path.join(root, 'database', 'prod-ca-2021.crt');
  const ssl = process.env.PGSSL === 'true' ? { ca: fs.readFileSync(caPath, 'utf8'), rejectUnauthorized: true } : undefined;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 2, connectionTimeoutMillis: 7000 });
  try {
    const rows = await pool.query(`SELECT id,case_id,storage_name,byte_size,sha256,content_type FROM avenor_case_files WHERE storage_backend='local' ORDER BY created_at`);
    process.stdout.write(`${apply ? 'APPLY' : 'DRY RUN'}: ${rows.rowCount} local evidence file(s) found.\n`);
    if (!apply) {
      for (const row of rows.rows) process.stdout.write(`Would migrate ${row.id} (${row.storage_name}, ${row.byte_size} bytes).\n`);
      process.stdout.write('No changes made. Re-run with --apply to migrate files.\n');
      return;
    }
    await ensurePrivateBucket();
    for (const row of rows.rows) {
      if (!allowedTypes.includes(row.content_type) || Number(row.byte_size) < 1 || Number(row.byte_size) > maxBytes) throw new Error(`File ${row.id} has unsupported metadata; stopping.`);
      if (!/^[0-9a-f-]{36}\.(pdf|png|jpg|webp|txt|csv)$/i.test(row.storage_name)) throw new Error(`File ${row.id} has an invalid storage name; stopping.`);
      const filePath = path.join(evidenceDir, row.storage_name);
      const bytes = await fs.promises.readFile(filePath);
      const digest = crypto.createHash('sha256').update(bytes).digest('hex');
      if (bytes.length !== Number(row.byte_size) || digest !== String(row.sha256).trim()) throw new Error(`File ${row.id} failed size/hash verification; stopping.`);
      const objectPath = `${row.case_id}/${row.storage_name}`;
      await storageRequest(objectUrl(objectPath), { method: 'POST', headers: { 'Content-Type': row.content_type, 'x-upsert': 'true' }, body: bytes });
      try {
        const updated = await pool.query(`UPDATE avenor_case_files SET storage_backend='supabase',storage_bucket=$1,storage_path=$2 WHERE id=$3 AND storage_backend='local'`, [bucket, objectPath, row.id]);
        if (updated.rowCount !== 1) throw new Error(`Evidence metadata for ${row.id} changed during migration; stopping.`);
      } catch (error) {
        await storageRequest(`${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [objectPath] }) }).catch(() => {});
        throw error;
      }
      process.stdout.write(`Migrated ${row.id} to private storage. Local copy retained.\n`);
    }
    process.stdout.write('Migration finished. Verify downloads in AVENOR before manually removing local backup files.\n');
  } finally {
    await pool.end();
  }
}
main().catch(error => { process.stderr.write(`Evidence migration stopped: ${error.message}\n`); process.exitCode = 1; });
