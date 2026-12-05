'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isPublicAddress,
  safeEvidenceName,
  encryptSessionToken,
  decryptSessionToken
} = require('../lib/security');

const sessionSecret = 'test-only-session-secret-with-more-than-32-characters';

test('evidence filename sanitization preserves zero digits and strips path separators and NUL', () => {
  assert.equal(safeEvidenceName('report_2024-10-05.pdf'), 'report_2024-10-05.pdf');
  assert.equal(safeEvidenceName('../private/report_2024.pdf'), 'report_2024.pdf');
  assert.equal(safeEvidenceName('report\0zero.txt'), 'report_zero.txt');
});

test('IPv4 public-address validation rejects private, shared, loopback and special-use ranges', () => {
  for (const address of [
    '0.1.2.3', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.1.1',
    '172.16.0.1', '192.0.0.8', '192.0.2.1', '192.88.99.1', '192.168.1.1',
    '198.18.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '240.0.0.1'
  ]) assert.equal(isPublicAddress(address), false, `${address} must not be public`);
  assert.equal(isPublicAddress('1.1.1.1'), true);
  assert.equal(isPublicAddress('8.8.8.8'), true);
});

test('IPv6 public-address validation rejects non-global and special-purpose ranges', () => {
  for (const address of [
    '::', '::1', 'fc00::1', 'fe80::1', 'ff02::1', '2001:db8::1',
    '2001:0:1::1', '2002::1', '3fff::1', '::ffff:8.8.8.8'
  ]) assert.equal(isPublicAddress(address), false, `${address} must not be public`);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
  assert.equal(isPublicAddress('2001:4860:4860::8888'), true);
});

test('Supabase logout token is encrypted at rest and authenticated on decryption', () => {
  const token = 'test-access-token-do-not-use-in-production';
  const ciphertext = encryptSessionToken(token, sessionSecret);
  assert.notEqual(ciphertext, token);
  assert.equal(ciphertext.includes(token), false);
  assert.equal(decryptSessionToken(ciphertext, sessionSecret), token);
  assert.throws(() => decryptSessionToken(ciphertext, `${sessionSecret}-wrong`));
  const [iv, tag, data] = ciphertext.split('.');
  const altered = `${iv}.${tag}.${data.slice(0, -2)}AA`;
  assert.throws(() => decryptSessionToken(altered, sessionSecret));
});
