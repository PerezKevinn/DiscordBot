// Tema claro/oscuro: sigue al sistema hasta que el visitante elige con el botón del menú.
// También cierra el menú de idioma de la cabecera al hacer clic fuera.
(function () {
  var root = document.documentElement;
  var LABELS = {
    es: { light: 'Cambiar a tema claro', dark: 'Cambiar a tema oscuro' },
    en: { light: 'Switch to light theme', dark: 'Switch to dark theme' },
    pt: { light: 'Mudar para tema claro', dark: 'Mudar para tema escuro' }
  };
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function stored() {
    try { return localStorage.getItem('massup-theme'); } catch (e) { return null; }
  }
  function save(theme) {
    try { localStorage.setItem('massup-theme', theme); } catch (e) { /* sin almacenamiento: solo dura esta visita */ }
  }
  function system() {
    return media && media.matches ? 'dark' : 'light';
  }
  function apply(theme) {
    root.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]:not([media])');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0e14' : '#f5f7fa');
    var btn = document.querySelector('.theme-toggle');
    if (btn) {
      var label = LABELS[(root.getAttribute('lang') || 'es').slice(0, 2)] || LABELS.es;
      var text = theme === 'dark' ? label.light : label.dark;
      btn.setAttribute('aria-label', text);
      btn.setAttribute('title', text);
    }
  }

  apply(stored() || system());

  if (media && media.addEventListener) {
    media.addEventListener('change', function () { if (!stored()) apply(system()); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    apply(root.getAttribute('data-theme'));
    // El menú de idioma (<details>) se cierra al hacer clic fuera o con Escape.
    var menu = document.querySelector('.lang-menu');
    if (menu) {
      document.addEventListener('click', function (e) { if (!menu.contains(e.target)) menu.removeAttribute('open'); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') menu.removeAttribute('open'); });
    }
    var btn = document.querySelector('.theme-toggle');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var theme = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      save(theme);
      apply(theme);
    });
  });
})();
