/* AVENOR authenticated navigation and explicit sign-out control. */
(async () => {
  const nav = document.querySelector('.main-nav');
  if (!nav) return;

  const showSignOut = () => {
    let button = nav.querySelector('.logout-button');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'logout-button';
      button.textContent = 'Sign out';
      button.setAttribute('aria-label', 'Sign out of AVENOR');
      nav.append(button);
    }
    button.hidden = false;
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = 'Signing out…';
      try {
        const response = await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Accept': 'application/json' }
        });
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.error || 'AVENOR could not sign you out. Please try again.');
        }
        window.location.replace('/login.html');
      } catch (error) {
        button.disabled = false;
        button.textContent = 'Sign out';
        window.alert(error.message || 'AVENOR could not sign you out. Please try again.');
      }
    }, { once: true });
  };

  try {
    const response = await fetch('/api/auth/status', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Accept': 'application/json' }
    });
    if (!response.ok) throw new Error('Authentication status unavailable');
    const status = await response.json();
    if (!status.authenticated) {
      window.location.replace('/login.html');
      return;
    }
    showSignOut();
  } catch {
    // Keep the page's server-side authentication redirect authoritative.
    // A temporary status-fetch failure must not silently remove navigation controls.
    showSignOut();
  }
})();
