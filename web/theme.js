// Tema claro/oscuro: sigue al sistema hasta que el visitante elige con el botón del menú.
// También el selector de idioma de la cabecera: lleva a la misma página en el idioma elegido.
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
    var select = document.querySelector('.lang-select');
    if (select) {
      select.addEventListener('change', function () {
        // Cada página enlaza sus traducciones con <link rel="alternate" hreflang="...">.
        var link = document.querySelector('link[rel="alternate"][hreflang="' + select.value + '"]');
        // Solo la ruta, para que funcione también en vistas previas y en local.
        if (link) window.location.href = new URL(link.getAttribute('href')).pathname;
      });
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
