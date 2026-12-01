/* AVENOR front-end interactions. API descriptions and links come from the local dataset. */
(function () {
  const STORAGE = { theme: 'avenor-theme', favorites: 'avenor-favorites', recent: 'avenor-recent' };
  const readStore = (key, fallback) => {
    try { const value = JSON.parse(localStorage.getItem(key)); return value ?? fallback; }
    catch { return fallback; }
  };
  const writeStore = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const categoryName = (category) => ({ cybersecurity: 'Cybersecurity', networking: 'Networking', 'cloud-security': 'Cloud security' }[category] || category);

  function setupTheme() {
    const root = document.documentElement;
    const saved = localStorage.getItem(STORAGE.theme) || 'dark';
    root.dataset.theme = saved;
    document.querySelectorAll('.theme-toggle').forEach(button => {
      const label = button.querySelector('.theme-label');
      if (label) label.textContent = root.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode';
      button.addEventListener('click', () => {
        root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
        localStorage.setItem(STORAGE.theme, root.dataset.theme);
        document.querySelectorAll('.theme-label').forEach(node => node.textContent = root.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode');
      });
    });
  }

  function setupNavigation() {
    const toggle = document.querySelector('.menu-toggle');
    const nav = document.querySelector('.main-nav');
    if (!toggle || !nav) return;
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      nav.classList.toggle('nav-open', open);
    });
  }

  function renderFeatured() {
    const target = document.getElementById('featured-apis');
    if (!target || typeof items === 'undefined' || !Array.isArray(items)) return;
    const featured = ['a01', 'a04', 'a07'].map(id => items.find(item => item.id === id)).filter(Boolean);
    target.innerHTML = featured.map(item => `
      <article class="api-card featured-api-card">
        <div class="api-card-top"><span class="category-tag">${escapeHTML(categoryName(item.category))}</span><span class="featured-star">✦ FEATURED</span></div>
        <div class="api-logo"><img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.alt)}" loading="lazy"></div>
        <h3>${escapeHTML(item.name)}</h3><p>${escapeHTML(shortDescription(item.description))}</p>
        <a class="card-link" href="shop.html">Explore in library <span>↗</span></a>
      </article>`).join('');
    const metric = document.getElementById('metric-total');
    if (metric) metric.textContent = String(items.length).padStart(2, '0');
  }

  function shortDescription(description) {
    const text = String(description || 'Explore this API and its documentation.');
    const first = text.split(/(?<=[.!?])\s/)[0];
    return first.length > 135 ? first.slice(0, 132).trim() + '…' : first;
  }

  function setupLibrary() {
    const container = document.getElementById('api-container');
    if (!container || typeof items === 'undefined' || !Array.isArray(items)) return;
    const search = document.getElementById('api-search');
    const sort = document.getElementById('api-sort');
    const filters = [...document.querySelectorAll('.filter-btn')];
    const loadMore = document.getElementById('load-more');
    const empty = document.getElementById('empty-state');
    const detailDialog = document.getElementById('api-dialog');
    const dialogContent = document.getElementById('dialog-content');
    let category = new URLSearchParams(location.search).get('category') || 'all';
    let visibleCount = 6;
    let favorites = readStore(STORAGE.favorites, []);
    let recentlyViewed = readStore(STORAGE.recent, []);
    let compareIds = [];

    const updateFilterButtons = () => filters.forEach(button => {
      const active = button.dataset.category === category;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    const getFiltered = () => {
      const query = (search?.value || '').trim().toLowerCase();
      let result = items.filter(item => (category === 'all' || item.category === category) &&
        `${item.name} ${item.description} ${item.category}`.toLowerCase().includes(query));
      if (sort?.value === 'az') result.sort((a, b) => a.name.localeCompare(b.name));
      if (sort?.value === 'za') result.sort((a, b) => b.name.localeCompare(a.name));
      return result;
    };
    const favoriteButton = (item) => `<button class="icon-action favorite-action ${favorites.includes(item.id) ? 'is-saved' : ''}" type="button" data-action="favorite" data-id="${escapeHTML(item.id)}" aria-label="${favorites.includes(item.id) ? 'Remove from' : 'Add to'} favourites" aria-pressed="${favorites.includes(item.id)}">${favorites.includes(item.id) ? '★' : '☆'}</button>`;

    function cardMarkup(item) {
      return `<article class="api-card" data-api-id="${escapeHTML(item.id)}">
        <div class="api-card-top"><span class="category-tag">${escapeHTML(categoryName(item.category))}</span>${favoriteButton(item)}</div>
        <div class="api-logo"><img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.alt)}" loading="lazy"></div>
        <h3>${escapeHTML(item.name)}</h3><p class="api-description">${escapeHTML(shortDescription(item.description))}</p>
        <div class="card-meta"><span><i class="meta-dot"></i> Access varies</span><span>API</span></div>
        <div class="card-actions"><button class="button button-small button-primary" type="button" data-action="details" data-id="${escapeHTML(item.id)}">View details</button><button class="button button-small button-secondary" type="button" data-action="shortlist" data-id="${escapeHTML(item.id)}">＋ Shortlist</button></div>
        <label class="compare-check"><input type="checkbox" data-action="compare" data-id="${escapeHTML(item.id)}" ${compareIds.includes(item.id) ? 'checked' : ''}> Compare</label>
      </article>`;
    }

    function renderFavorites() {
      const list = document.getElementById('favorites-list');
      if (!list) return;
      const saved = favorites.map(id => items.find(item => item.id === id)).filter(Boolean);
      list.innerHTML = saved.length ? saved.map(item => `<div class="mini-list-item"><img src="${escapeHTML(item.image)}" alt=""><span>${escapeHTML(item.name)}</span><button type="button" data-action="details" data-id="${escapeHTML(item.id)}" aria-label="View ${escapeHTML(item.name)}">↗</button></div>`).join('') : '<p class="muted-note">Your saved APIs will appear here.</p>';
      const recentList = document.getElementById('recent-list');
      if (recentList) {
        const recent = recentlyViewed.map(id => items.find(item => item.id === id)).filter(Boolean);
        recentList.innerHTML = recent.length ? recent.map(item => `<div class="mini-list-item"><img src="${escapeHTML(item.image)}" alt=""><span>${escapeHTML(item.name)}</span><button type="button" data-action="details" data-id="${escapeHTML(item.id)}" aria-label="View ${escapeHTML(item.name)}">↗</button></div>`).join('') : '<p class="muted-note">APIs you view will appear here.</p>';
      }
    }

    function renderCompareBar() {
      let bar = document.getElementById('compare-bar');
      if (!bar) {
        bar = document.createElement('div'); bar.id = 'compare-bar'; bar.className = 'compare-bar'; document.body.appendChild(bar);
      }
      if (!compareIds.length) { bar.classList.remove('visible'); bar.innerHTML = ''; return; }
      bar.classList.add('visible');
      bar.innerHTML = `<span><strong>${compareIds.length}</strong> APIs selected for comparison</span><button type="button" class="button button-small button-primary" data-action="compare-open" ${compareIds.length < 2 ? 'disabled' : ''}>Compare selected</button><button type="button" class="compare-clear" data-action="compare-clear">Clear</button>`;
    }

    function render() {
      const filtered = getFiltered();
      const shown = filtered.slice(0, visibleCount);
      container.innerHTML = shown.map(cardMarkup).join('');
      empty.hidden = filtered.length !== 0;
      loadMore.hidden = filtered.length <= visibleCount;
      document.getElementById('library-count').textContent = String(items.length);
      document.getElementById('all-count').textContent = String(items.length).padStart(2, '0');
      document.getElementById('results-label').textContent = `Showing ${shown.length} of ${filtered.length} ${filtered.length === 1 ? 'API' : 'APIs'}`;
      renderFavorites(); renderCompareBar();
    }

    function openDetails(id) {
      const item = items.find(entry => entry.id === id);
      if (!item) return;
      recentlyViewed = [id, ...recentlyViewed.filter(value => value !== id)].slice(0, 5);
      writeStore(STORAGE.recent, recentlyViewed);
      renderFavorites();
      dialogContent.innerHTML = `<div class="detail-topline"><span class="category-tag">${escapeHTML(categoryName(item.category))}</span><span class="detail-label">API PROFILE</span></div>
        <div class="detail-logo"><img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.alt)}"></div>
        <h2 id="dialog-title">${escapeHTML(item.name)}</h2><p class="detail-description">${escapeHTML(item.description)}</p>
        <div class="detail-facts"><div><span>Access</span><strong>Access varies</strong></div><div><span>Category</span><strong>${escapeHTML(categoryName(item.category))}</strong></div><div><span>Authentication</span><strong>${authenticationNote(item)}</strong></div></div>
        <div class="detail-notice"><strong>Before you integrate</strong><p>Check the provider's current documentation for account requirements, API keys, rate limits, pricing and permitted use. These can change over time.</p></div>
        <div class="detail-actions"><a class="button button-primary" href="${escapeHTML(item.link)}" target="_blank" rel="noopener noreferrer">Official API documentation ↗</a><button class="button button-secondary" type="button" data-action="shortlist" data-id="${escapeHTML(item.id)}">＋ Add to shortlist</button></div>`;
      if (typeof detailDialog.showModal === 'function') detailDialog.showModal(); else detailDialog.setAttribute('open', '');
    }

    function authenticationNote(item) {
      const text = item.description.toLowerCase();
      if (text.includes('api key') || text.includes('auth-key') || text.includes('api token')) return 'Account / key may be required';
      if (text.includes('public data api')) return 'Public endpoint; check terms';
      return 'See provider documentation';
    }

    function openComparison() {
      const selected = compareIds.map(id => items.find(item => item.id === id)).filter(Boolean);
      if (selected.length < 2) return;
      let dialog = document.getElementById('compare-dialog');
      if (!dialog) {
        dialog = document.createElement('dialog'); dialog.id = 'compare-dialog'; dialog.className = 'detail-dialog compare-dialog';
        dialog.innerHTML = '<button class="dialog-close" type="button" aria-label="Close comparison">×</button><div id="compare-content"></div>';
        document.body.appendChild(dialog);
        dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
      }
      const headers = selected.map(item => `<th><img src="${escapeHTML(item.image)}" alt=""><span>${escapeHTML(item.name)}</span></th>`).join('');
      const row = (label, getter) => `<tr><th>${label}</th>${selected.map(item => `<td>${escapeHTML(getter(item))}</td>`).join('')}</tr>`;
      dialog.querySelector('#compare-content').innerHTML = `<p class="eyebrow">SIDE-BY-SIDE REVIEW</p><h2>Compare APIs</h2><div class="comparison-scroll"><table class="comparison-table"><thead><tr><th>Criteria</th>${headers}</tr></thead><tbody>${row('Category', item => categoryName(item.category))}${row('Purpose', item => shortDescription(item.description))}${row('Access', () => 'Access varies')}${row('Authentication', authenticationNote)}${row('Documentation', () => 'Open official docs below')}</tbody></table></div><div class="comparison-links">${selected.map(item => `<a href="${escapeHTML(item.link)}" target="_blank" rel="noopener noreferrer">${escapeHTML(item.name)} documentation ↗</a>`).join('')}</div>`;
      dialog.showModal();
    }

    container.addEventListener('click', event => {
      const button = event.target.closest('[data-action]'); if (!button) return;
      const id = button.dataset.id;
      if (button.dataset.action === 'favorite') {
        favorites = favorites.includes(id) ? favorites.filter(value => value !== id) : [...favorites, id];
        writeStore(STORAGE.favorites, favorites); render();
      }
      if (button.dataset.action === 'details') openDetails(id);
    });
    document.getElementById('favorites-list')?.addEventListener('click', event => {
      const button = event.target.closest('[data-action="details"]'); if (button) openDetails(button.dataset.id);
    });
    document.getElementById('recent-list')?.addEventListener('click', event => {
      const button = event.target.closest('[data-action="details"]'); if (button) openDetails(button.dataset.id);
    });
    document.getElementById('bag-contents')?.addEventListener('click', event => {
      const button = event.target.closest('.bag-remove'); if (button) return;
    });
    container.addEventListener('change', event => {
      const checkbox = event.target.closest('[data-action="compare"]'); if (!checkbox) return;
      if (checkbox.checked) {
        if (compareIds.length >= 3) { checkbox.checked = false; alert('You can compare up to three APIs at a time.'); return; }
        compareIds.push(checkbox.dataset.id);
      } else compareIds = compareIds.filter(id => id !== checkbox.dataset.id);
      renderCompareBar();
    });
    document.body.addEventListener('click', event => {
      const action = event.target.closest('[data-action]')?.dataset.action;
      if (action === 'compare-open') openComparison();
      if (action === 'compare-clear') { compareIds = []; render(); }
      if (action === 'shortlist') {
        const id = event.target.closest('[data-action="shortlist"]').dataset.id;
        const item = items.find(entry => entry.id === id);
        if (item && typeof addToBag === 'function') addToBag(item, 1);
        event.target.closest('[data-action="shortlist"]').textContent = '✓ Added';
      }
    });
    detailDialog?.querySelector('.dialog-close')?.addEventListener('click', () => detailDialog.close());
    detailDialog?.addEventListener('click', event => { if (event.target === detailDialog) detailDialog.close(); });
    filters.forEach(button => button.addEventListener('click', () => { category = button.dataset.category; visibleCount = 6; updateFilterButtons(); render(); }));
    search?.addEventListener('input', () => { visibleCount = 6; render(); });
    sort?.addEventListener('change', render);
    loadMore?.addEventListener('click', () => { visibleCount += 6; render(); });
    updateFilterButtons(); render();
  }

  document.addEventListener('DOMContentLoaded', () => { setupTheme(); setupNavigation(); renderFeatured(); setupLibrary(); });
})();
