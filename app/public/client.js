(function () {
  function syncActiveNav() {
    const path = window.location.pathname === '/' ? '/overview' : window.location.pathname;
    document.querySelectorAll('.exec-nav-link').forEach((el) => {
      const route = el.getAttribute('data-route');
      const active = path === route || (route !== '/overview' && path.startsWith(route + '/'));
      el.classList.toggle('active', active);
    });
    const navSearch = document.querySelector('.exec-search input[name="q"]');
    if (navSearch) {
      navSearch.value = path === '/systems'
        ? (new URLSearchParams(window.location.search).get('q') || '')
        : '';
    }
  }

  // Keep Req 5 Min/Max rank inputs synchronized when clicking Quick Preset buttons
  document.addEventListener('click', (event) => {
    const presetBtn = event.target.closest('[data-preset-min][data-preset-max]');
    if (presetBtn) {
      const minInput = document.getElementById('ranks-min');
      const maxInput = document.getElementById('ranks-max');
      if (minInput) minInput.value = presetBtn.getAttribute('data-preset-min');
      if (maxInput) maxInput.value = presetBtn.getAttribute('data-preset-max');
      return;
    }

    // One-click +A / +B comparison picker on System Explorer rows (covers all 1,516 systems)
    const pickBtn = event.target.closest('[data-pick-slot][data-pick-id]');
    if (pickBtn) {
      const slot = pickBtn.getAttribute('data-pick-slot');
      const sysId = pickBtn.getAttribute('data-pick-id');
      const targetInput = document.getElementById(slot === 'b' ? 'compare-sys-b' : 'compare-sys-a');
      if (targetInput) {
        targetInput.value = sysId;
        targetInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const card = document.getElementById('compare-card');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  document.addEventListener('DOMContentLoaded', syncActiveNav);
  document.addEventListener('htmx:after:process', syncActiveNav);
  document.addEventListener('htmx:afterSettle', syncActiveNav);
  window.addEventListener('popstate', syncActiveNav);
})();
