(function () {
  function syncActiveNav() {
    const path = window.location.pathname === '/' ? '/overview' : window.location.pathname;
    document.querySelectorAll('.exec-nav-link').forEach((el) => {
      const route = el.getAttribute('data-route');
      const active = path === route || (route !== '/overview' && path.startsWith(route + '/'));
      el.classList.toggle('active', active);
    });
  }

  // Keep Req 5 Min/Max rank inputs synchronized when clicking Quick Preset buttons
  document.addEventListener('click', (event) => {
    const presetBtn = event.target.closest('[data-preset-min][data-preset-max]');
    if (!presetBtn) return;
    const minInput = document.getElementById('ranks-min');
    const maxInput = document.getElementById('ranks-max');
    if (minInput) minInput.value = presetBtn.getAttribute('data-preset-min');
    if (maxInput) maxInput.value = presetBtn.getAttribute('data-preset-max');
  });

  document.addEventListener('DOMContentLoaded', syncActiveNav);
  document.addEventListener('htmx:after:process', syncActiveNav);
  document.addEventListener('htmx:afterSettle', syncActiveNav);
  window.addEventListener('popstate', syncActiveNav);
})();
