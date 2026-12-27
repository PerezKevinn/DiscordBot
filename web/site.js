// Interacciones de la web (diferido). Sin dependencias y compatible con la CSP (sin estilos en línea en el HTML).
// - Cierra los menús <details> de la cabecera al hacer clic fuera o con Escape.
(function () {
  // Menús de idioma y de secciones
  var menus = document.querySelectorAll('.lang-menu, .nav-menu');
  if (menus.length) {
    document.addEventListener('click', function (e) {
      menus.forEach(function (m) { if (!m.contains(e.target)) m.removeAttribute('open'); });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') menus.forEach(function (m) { m.removeAttribute('open'); });
    });
    menus.forEach(function (m) {
      m.addEventListener('toggle', function () {
        if (m.open) menus.forEach(function (o) { if (o !== m) o.removeAttribute('open'); });
      });
    });
    // Al elegir una sección del menú móvil, se cierra.
    document.querySelectorAll('.nav-menu-list a').forEach(function (a) {
      a.addEventListener('click', function () { a.closest('details').removeAttribute('open'); });
    });
  }
})();
