'use strict';
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');

function ipv4ToBigInt(address) {
  if (!net.isIPv4(address)) return null;
  return address.split('.').reduce((value, part) => (value << 8n) | BigInt(Number(part)), 0n);
}
function inIpv4Cidr(address, network, prefix) {
  const value = ipv4ToBigInt(address);
  const base = ipv4ToBigInt(network);
  if (value === null || base === null) return false;
  const shift = 32n - BigInt(prefix);
  return (value >> shift) === (base >> shift);
}
function ipv6ToBigInt(address) {
  if (!net.isIPv6(address)) return null;
  let input = address.toLowerCase();
  if (input.includes('.')) {
    const lastColon = input.lastIndexOf(':');
    const v4 = ipv4ToBigInt(input.slice(lastColon + 1));
    if (v4 === null) return null;
    input = `${input.slice(0, lastColon)}:${((v4 >> 16n) & 0xffffn).toString(16)}:${(v4 & 0xffffn).toString(16)}`;
  }
  const halves = input.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8 || groups.some(group => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.reduce((value, group) => (value << 16n) | BigInt(parseInt(group, 16)), 0n);
}
function inIpv6Cidr(address, network, prefix) {
  const value = ipv6ToBigInt(address);
  const base = ipv6ToBigInt(network);
  if (value === null || base === null) return false;
  const shift = 128n - BigInt(prefix);
  return (value >> shift) === (base >> shift);
}
function isPublicAddress(address) {
  if (net.isIPv4(address)) {
    const denied = [
      ['0.0.0.0',8], ['10.0.0.0',8], ['100.64.0.0',10], ['127.0.0.0',8],
      ['169.254.0.0',16], ['172.16.0.0',12], ['192.0.0.0',24],
      ['192.0.2.0',24], ['192.88.99.0',24], ['192.168.0.0',16],
      ['198.18.0.0',15], ['198.51.100.0',24], ['203.0.113.0',24],
      ['224.0.0.0',4], ['240.0.0.0',4]
    ];
    return !denied.some(([network, prefix]) => inIpv4Cidr(address, network, prefix));
  }
  if (!net.isIPv6(address)) return false;
  // Only global-unicast space is considered, then exclude special-purpose blocks.
  if (!inIpv6Cidr(address, '2000::', 3)) return false;
  const denied = [
    ['2001::',23],       // IETF protocol assignments / special-purpose space
    ['2001:db8::',32],   // documentation
    ['2002::',16],       // 6to4 transition
    ['3fff::',20]        // documentation
  ];
  return !denied.some(([network, prefix]) => inIpv6Cidr(address, network, prefix));
}
function safeEvidenceName(value) {
  return path.posix.basename(String(value || 'evidence').replace(/\\/g, '/')).replace(/\0/g, '_')
    .replace(/[^a-zA-Z0-9._ -]/g, '_').replace(/^\.+/, '') .slice(0, 120) || 'evidence';
}
function sessionTokenKey(sessionSecret) {
  if (typeof sessionSecret !== 'string' || sessionSecret.length < 32) throw new Error('A strong session secret is required.');
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(sessionSecret), Buffer.from('avenor-session-token-v1'), Buffer.from('supabase-logout-token'), 32));
}
function encryptSessionToken(token, sessionSecret) {
  if (typeof token !== 'string' || !token) throw new Error('A Supabase access token is required.');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', sessionTokenKey(sessionSecret), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}
function decryptSessionToken(value, sessionSecret) {
  const parts = String(value || '').split('.');
  if (parts.length !== 3) throw new Error('Stored Supabase logout token is invalid.');
  const [iv, tag, encrypted] = parts.map(part => Buffer.from(part, 'base64url'));
  if (iv.length !== 12 || tag.length !== 16 || !encrypted.length) throw new Error('Stored Supabase logout token is invalid.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', sessionTokenKey(sessionSecret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
module.exports = { isPublicAddress, safeEvidenceName, encryptSessionToken, decryptSessionToken };
