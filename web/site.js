// Interacciones de la web (diferido). Sin dependencias y compatible con la CSP (sin estilos en línea en el HTML).
// - Cierra los menús <details> de la cabecera al hacer clic fuera o con Escape.
// - Pone al día la nota de top.gg de la portada; si no llega, se queda la del HTML.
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

  // Nota de top.gg
  var topgg = document.querySelector('[data-topgg]');
  if (topgg && window.fetch) {
    fetch('/api/topgg').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !(d.count > 0) || !(d.score >= 0 && d.score <= 5)) return;
      var lang = document.documentElement.lang;
      var score = d.score.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      var stars = topgg.querySelector('.stars');
      topgg.querySelector('[data-topgg-score]').textContent = score;
      topgg.querySelector('[data-topgg-count]').textContent = d.count.toLocaleString(lang) + ' ' + (d.count === 1 ? topgg.dataset.one : topgg.dataset.many);
      stars.setAttribute('aria-label', stars.getAttribute('aria-label').replace(/[\d.,]+/, score));
      stars.querySelectorAll('.star').forEach(function (s, i) { s.classList.toggle('off', i >= Math.round(d.score)); });
    }).catch(function () {});
  }

  // Fotos de las reseñas: si el bot no la da, se quita y queda la inicial del autor.
  document.querySelectorAll('[data-photo]').forEach(function (img) {
    function drop() { img.remove(); }
    if (img.complete && !img.naturalWidth) drop();
    else img.addEventListener('error', drop);
  });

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
