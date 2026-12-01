const form = document.getElementById('login-form');
const errorBox = document.getElementById('login-error');
const passwordInput = document.getElementById('password');
const toggle = document.getElementById('toggle-password');
const registerForm = document.getElementById('register-form');
const registerMessage = document.getElementById('register-message');
const registerToggle = document.getElementById('show-register');
const loginToggle = document.getElementById('show-login');

const registerPassword = document.getElementById('register-password');
const passwordRules = {
  length: value => value.length >= 12 && value.length <= 128,
  upper: value => /[A-Z]/.test(value),
  lower: value => /[a-z]/.test(value),
  number: value => /[0-9]/.test(value),
  special: value => /[^A-Za-z0-9]/.test(value)
};
function updatePasswordRequirements() {
  const value = registerPassword.value;
  let valid = true;
  Object.entries(passwordRules).forEach(([name, test]) => {
    const item = document.querySelector(`[data-rule="${name}"]`);
    const passed = test(value);
    item.classList.toggle('is-valid', passed);
    item.setAttribute('aria-label', `${name}: ${passed ? 'met' : 'not met'}`);
    valid = valid && passed;
  });
  registerPassword.setCustomValidity(value && !valid
    ? 'Meet all password requirements listed below.'
    : '');
  return valid;
}
registerPassword.addEventListener('input', updatePasswordRequirements);

const registerToggleWrap = document.querySelector('.login-register-toggle');
let registrationEnabled = false;

fetch('/api/auth/status', { credentials: 'same-origin' }).then(r => {
  if (!r.ok) throw new Error('Unable to read authentication mode.');
  return r.json();
}).then(status => {
  registrationEnabled = status.mode === 'supabase';
  registerToggleWrap.hidden = !registrationEnabled;
  document.querySelector('.login-security').innerHTML = registrationEnabled
    ? '<span class="security-dot"></span><span>Email-verified account access</span><span class="security-separator">·</span><span>Private workspace</span>'
    : '<span class="security-dot"></span><span>Private single-user access</span><span class="security-separator">·</span><span>Session protected</span>';
}).catch(() => {
  registrationEnabled = false;
  registerToggleWrap.hidden = true;
});

toggle.addEventListener('click', () => {
  const reveal = passwordInput.type === 'password';
  passwordInput.type = reveal ? 'text' : 'password';
  toggle.textContent = reveal ? 'Hide' : 'Show';
  toggle.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
});

registerToggle.addEventListener('click', () => {
  if (!registrationEnabled) return;
  form.hidden = true;
  registerToggleWrap.hidden = true;
  registerForm.hidden = false;
  registerMessage.hidden = true;
});
loginToggle.addEventListener('click', () => {
  registerForm.hidden = true;
  form.hidden = false;
  registerToggleWrap.hidden = !registrationEnabled;
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  errorBox.hidden = true;
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  submit.querySelector('span').textContent = 'Signing in…';
  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ email: form.email.value, password: form.password.value })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to sign in.');
    window.location.replace('/index.html');
  } catch (error) {
    errorBox.textContent = error.message || 'Unable to sign in. Check that the AVENOR server is running.';
    errorBox.hidden = false;
  } finally {
    submit.disabled = false;
    submit.querySelector('span').textContent = 'Sign in';
  }
});

registerForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!updatePasswordRequirements()) {
    registerPassword.reportValidity();
    return;
  }
  registerMessage.hidden = true;
  const submit = registerForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  submit.querySelector('span').textContent = 'Creating account…';
  try {
    const response = await fetch('/api/auth/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ email: registerForm.email.value, password: registerForm.password.value })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to create account.');
    registerMessage.textContent = result.message || 'Check your email to verify your account.';
    registerMessage.classList.remove('login-error');
    registerMessage.classList.add('login-success');
    registerForm.reset();
  } catch (error) {
    registerMessage.textContent = error.message || 'Unable to create account.';
    registerMessage.classList.remove('login-success');
    registerMessage.classList.add('login-error');
  } finally {
    registerMessage.hidden = false;
    submit.disabled = false;
    submit.querySelector('span').textContent = 'Create account';
  }
});
