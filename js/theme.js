(() => {
  const root = document.documentElement;
  const buttons = document.querySelectorAll('.theme-toggle');
  const saved = localStorage.getItem('avenor-theme');
  root.dataset.theme = saved === 'light' ? 'light' : 'dark';
  const updateLabels = () => buttons.forEach((button) => {
    const label = button.querySelector('.theme-label');
    if (label) label.textContent = root.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode';
    button.setAttribute('aria-label', root.dataset.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  });
  buttons.forEach((button) => button.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('avenor-theme', root.dataset.theme);
    updateLabels();
  }));
  updateLabels();
})();
