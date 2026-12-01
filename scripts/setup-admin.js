require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
function ask(q) { return new Promise(resolve => rl.question(q, resolve)); }
(async () => {
  const email = (await ask('Admin email: ')).trim().toLowerCase();
  const password = await ask('Create a strong password (input visible): ');
  rl.close();
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 12) {
    console.error('Use a valid email and a password with at least 12 characters.'); process.exit(1);
  }
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  const encoded = `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
  const envPath = path.join(__dirname, '..', '.env');
  let env = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const set = (key, value) => {
    const line = `${key}=${value}`;
    const re = new RegExp(`^${key}=.*$`, 'm');
    env = re.test(env) ? env.replace(re, line) : `${env.replace(/\s*$/, '')}\n${line}\n`;
  };
  set('AVENOR_ADMIN_EMAIL', email);
  set('AVENOR_ADMIN_PASSWORD_HASH', encoded);
  set('AVENOR_SESSION_SECRET', crypto.randomBytes(48).toString('hex'));
  fs.writeFileSync(envPath, env, { mode: 0o600 });
  console.log('Admin account configured in .env. Keep this file private and never commit it.');
})();
