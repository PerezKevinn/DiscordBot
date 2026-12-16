// Interacciones de la web (diferido). Sin dependencias y compatible con la CSP (sin estilos en línea en el HTML).
// - Cierra los menús <details> de la cabecera al hacer clic fuera o con Escape.
// - En el inicio: luz dorada que sigue al cursor, inclinación 3D de la tarjeta del Caller,
//   cuenta atrás y fila de actividad que rota. Todo se omite con "reducir movimiento".
(function () {
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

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

  if (document.body.getAttribute('data-page') !== 'home') return;

  // Cuenta atrás de la salida: mm:ss desde data-clock segundos, y vuelve a empezar.
  var clock = document.querySelector('[data-clock]');
  if (clock) {
    var total = Number(clock.getAttribute('data-clock')) || 900;
    var left = total - 8;
    var mm = clock.querySelector('.mm');
    var ss = clock.querySelector('.ss');
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var tick = function () {
      mm.textContent = pad(Math.floor(left / 60));
      ss.textContent = pad(left % 60);
      left = left > 0 ? left - 1 : total;
    };
    tick();
    if (!reduce) setInterval(tick, 1000);
  }

  // Actividad: un mensaje cada 2,8 s con entrada deslizante.
  var feed = document.querySelector('.cc-feed');
  if (feed) {
    var items = feed.children;
    var i = 0;
    feed.classList.add('js');
    items[0].classList.add('on');
    if (!reduce && items.length > 1) {
      setInterval(function () {
        if (document.hidden) return;
        items[i].classList.remove('on');
        i = (i + 1) % items.length;
        items[i].classList.add('on');
      }, 2800);
    }
  }

  if (reduce || !finePointer) return;

  // Luz dorada que sigue al cursor: un solo elemento movido con transform en requestAnimationFrame.
  var light = document.createElement('div');
  light.className = 'f-cursor';
  light.setAttribute('aria-hidden', 'true');
  document.body.appendChild(light);
  var x = 0, y = 0, queued = false;
  var paint = function () {
    queued = false;
    light.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
  };
  window.addEventListener('pointermove', function (e) {
    x = e.clientX; y = e.clientY;
    if (!light.classList.contains('on')) light.classList.add('on');
    if (!queued) { queued = true; requestAnimationFrame(paint); }
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', function () { light.classList.remove('on'); });

  // Inclinación 3D suave (máx. 9°) de la tarjeta del Caller.
  var card = document.querySelector('[data-tilt]');
  if (card) {
    var MAX = 9, rx = 0, ry = 0, pending = false;
    var apply = function () {
      pending = false;
      card.style.transform = 'rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg)';
    };
    card.addEventListener('pointermove', function (e) {
      var r = card.getBoundingClientRect();
      var px = (e.clientX - r.left) / r.width - 0.5;
      var py = (e.clientY - r.top) / r.height - 0.5;
      ry = px * 2 * MAX;
      rx = -py * 2 * MAX;
      if (!pending) { pending = true; requestAnimationFrame(apply); }
    });
    card.addEventListener('pointerleave', function () { rx = 0; ry = 0; requestAnimationFrame(apply); });
  }
})();
