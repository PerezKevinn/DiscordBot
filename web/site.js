// Interacciones de la web (diferido). Sin dependencias y compatible con la CSP (sin estilos en línea en el HTML).
// - Cierra los menús <details> de la cabecera al hacer clic fuera o con Escape.
// - Visitas con origen (massup.shop/tiktok → /?o=tiktok): los botones de añadir el bot pasan por el
//   panel, que suma un clic a ese origen. No guarda nada en el navegador: el origen va en los enlaces.
(function () {
  var origin = (/[?&]o=([a-z0-9-]{2,24})(?:&|$)/.exec(location.search) || [])[1];
  if (origin) {
    document.querySelectorAll('a[href]').forEach(function (a) {
      if (a.href.indexOf('https://discord.com/oauth2/authorize') === 0) {
        a.href = 'https://panel.massup.shop/invitar/' + origin;
      } else if (a.origin === location.origin && !a.search && !(a.pathname === location.pathname && a.hash)) {
        a.search = '?o=' + origin;
      }
    });
  }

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
