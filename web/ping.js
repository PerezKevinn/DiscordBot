// Ping interactivo de la portada (diferido, sin dependencias y compatible con la CSP).
// El HTML trae el ping dibujado con los botones desactivados; aquí se activan y se copia lo que hace el
// bot de verdad (src/handlers/ping/roster.ts): cupos por rol, banca si está lleno, Bajarme y Arma/IP.
// Todo ocurre en la página: no se envía ni se guarda nada.
(function () {
  var msg = document.querySelector('[data-ping]');
  if (!msg || typeof HTMLDialogElement === 'undefined') return;

  var TEXT = {
    es: {
      me: '@Tú', free: ['libre', 'libres'], full: 'lleno → Banca', partyFull: 'party llena → Banca',
      bench: 'Banca', absent: 'No van', queue: 'Cola',
      weapons: ['Maza', 'Sagrado', 'Buscador de grial', 'Patas de oso / Garras / Susu'],
      joined: 'Estás dentro. Tu gremio ve el cambio al momento.',
      benched: 'Ese rol está lleno: quedas en la banca, con el rol que querías anotado.',
      complete: 'Party completa. El que llegue ahora va directo a la banca.',
      left: 'Te bajaste. Tu puesto queda libre para otro.',
      notGoing: 'Apuntado en «No van». El Caller sabe que no cuenta contigo.',
      weapon: 'Tu arma/IP quedó registrada en el roster.',
      weaponBench: 'Te anoté en la banca con tu arma. Elige un rol si quieres un puesto fijo.'
    },
    en: {
      me: '@You', free: ['open', 'open'], full: 'full → Bench', partyFull: 'party full → Bench',
      bench: 'Bench', absent: 'Not going', queue: 'Queue',
      weapons: ['Mace', 'Holy Staff', 'Grailseeker', 'Bear Paws / Claws / Whispering Bow'],
      joined: 'You’re in. Your guild sees the change right away.',
      benched: 'That role is full: you’re on the bench, with the role you wanted noted.',
      complete: 'Party full. Anyone who joins now goes straight to the bench.',
      left: 'You dropped out. Your spot is open for someone else.',
      notGoing: 'Listed under “Not going”. The Caller knows not to count on you.',
      weapon: 'Your weapon/IP is now on the roster.',
      weaponBench: 'You’re on the bench with your weapon. Pick a role if you want a fixed spot.'
    },
    pt: {
      me: '@Você', free: ['vaga', 'vagas'], full: 'cheio → Reserva', partyFull: 'party cheia → Reserva',
      bench: 'Reserva', absent: 'Não vão', queue: 'Fila',
      weapons: null, // En portugués el bot tampoco traduce los nombres de las armas.
      joined: 'Você entrou. Sua guilda vê a mudança na hora.',
      benched: 'Essa função está cheia: você fica na reserva, com a função que queria anotada.',
      complete: 'Party completa. Quem chegar agora vai direto para a reserva.',
      left: 'Você saiu. Sua vaga fica livre para outra pessoa.',
      notGoing: 'Você está em “Não vão”. O Caller sabe que não conta com você.',
      weapon: 'Sua arma/IP ficou registrada no roster.',
      weaponBench: 'Coloquei você na reserva com sua arma. Escolha uma função se quiser uma vaga fixa.'
    }
  };
  var lang = document.documentElement.lang.slice(0, 2);
  var T = TEXT[lang] || TEXT.es;
  var $ = function (s) { return msg.parentNode.querySelector(s); };

  var select = $('[data-ping-select]');
  var list = $('[data-ping-list]');
  var side = $('[data-ping-side]');
  var note = $('[data-ping-note]');
  var reset = $('[data-ping-reset]');
  var banner = $('[data-ping-banner]');
  var count = $('[data-ping-count]');
  var bar = $('[data-ping-bar]');
  var weaponBox = $('[data-ping-weapon]');
  var buildsBox = $('[data-ping-builds]');
  var input = weaponBox.querySelector('input');
  var bannerBase = banner.getAttribute('src').replace('.webp', '');
  var mates = document.querySelector('[data-mates]');
  var hint = note.textContent;

  // Los roles y los anotados salen del HTML, que es también lo que se ve sin JavaScript.
  var roles = [].map.call(msg.querySelectorAll('.embed-roles > div'), function (box, i) {
    return {
      box: box,
      name: box.querySelector('b').firstChild.textContent.trim(),
      max: Number(box.querySelector('i').textContent.split('/')[1]),
      start: [].map.call(box.querySelectorAll('.at'), function (a) { return a.textContent; }),
      weapons: T.weapons && T.weapons[i]
    };
  });
  var MAX = roles.reduce(function (n, r) { return n + r.max; }, 0);
  var GUILDMATES = ['@Kaelis', '@Brann', '@Sorin'];

  var state, timer;

  function total() { return roles.reduce(function (n, r) { return n + r.list.length; }, 0); }
  function where() { return roles.filter(function (r) { return r.list.indexOf(T.me) >= 0; })[0]; }
  function removeMe() {
    roles.forEach(function (r) { r.list = r.list.filter(function (n) { return n !== T.me; }); });
    state.bench = state.absent = false;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function mention(name) {
    var a = el('span', name === T.me ? 'at me' : 'at', name);
    if (name === T.me && state.weapon) a.appendChild(el('span', 'at-note', ' · ' + state.weapon));
    return a;
  }

  function render(changed) {
    var n = total();
    roles.forEach(function (r) {
      var title = el('b', '', r.name + ' ');
      title.appendChild(el('i', '', r.list.length + '/' + r.max));
      r.box.replaceChildren(title);
      // Con arma, el jugador va al final y sin el texto de huecos: así la fila nunca pasa de dos renglones.
      var noted = state.weapon && r.list.indexOf(T.me) >= 0;
      var names = noted ? r.list.filter(function (n) { return n !== T.me; }).concat(T.me) : r.list;
      names.forEach(function (name) { r.box.append(mention(name), ' '); });
      var free = noted ? 0 : r.max - r.list.length;
      if (free) r.box.appendChild(el('em', '', (r.list.length ? '+' : '') + free + ' ' + T.free[free > 1 ? 1 : 0]));
      r.box.classList.remove('flash');
      if (r === changed) { void r.box.offsetWidth; r.box.classList.add('flash'); }
    });

    side.replaceChildren();
    if (state.bench || state.absent) {
      var label = el('b', '', (state.bench ? T.bench : T.absent) + ' ');
      label.appendChild(el('i', '', '1'));
      side.append(label, mention(T.me));
      if (state.bench && state.queue) side.appendChild(el('em', '', ' · ' + T.queue + ': ' + state.queue));
    }

    count.textContent = n + '/' + MAX;
    [].forEach.call(bar.children, function (s, i) { s.classList.toggle('on', i < n); });
    var src = bannerBase + (n > 4 ? '-' + n : '') + '.webp';
    if (banner.getAttribute('src') !== src) banner.src = src;
    var joined = where();
    select.firstChild.textContent = joined ? joined.name : state.placeholder;
    drawMates();
  }

  // La party junto al titular: un personaje por plaza, en sombra hasta que alguien la ocupa.
  function drawMates() {
    if (!mates) return;
    var before = mates.querySelectorAll('.on').length;
    roles.forEach(function (r, i) {
      [].forEach.call(mates.querySelectorAll('[data-role="' + i + '"]'), function (m, k) {
        var name = r.list[k];
        m.classList.toggle('on', !!name);
        m.classList.toggle('me', name === T.me);
        m.querySelector('span').textContent = name || r.name;
      });
    });
    if (mates.querySelectorAll('.on').length > before) {
      mates.classList.remove('call-out');
      void mates.offsetWidth;
      mates.classList.add('call-out');
    }
  }

  function say(text) { note.textContent = text; reset.hidden = false; }

  // Con el jugador ya anotado, el resto del gremio va llenando los huecos, una sola vez.
  function fill() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      var open = roles.filter(function (r) { return r.list.length < r.max; });
      if (!open.length || !state.mates.length || state.absent) return;
      var r = open[open.length - 1];
      r.list.push(state.mates.shift());
      render(r);
      if (total() === MAX) { say(T.complete); if (!list.hidden) openList(); } else fill();
    }, 1500);
  }

  function join(role) {
    removeMe();
    var benched = role.list.length >= role.max;
    if (benched) { state.bench = true; state.queue = role.name; } else role.list.push(T.me);
    render(benched ? null : role);
    say(benched ? T.benched : total() === MAX ? T.complete : T.joined);
    fill();
  }

  // Menú de roles: se abre hacia arriba, como en Discord, y se maneja también con el teclado.
  function openList() {
    var full = total() >= MAX;
    var focused = [].indexOf.call(list.children, document.activeElement);
    list.replaceChildren.apply(list, roles.map(function (r) {
      var o = el('button', 'opt');
      o.type = 'button';
      o.tabIndex = -1;
      o.setAttribute('role', 'menuitem');
      var busy = r.list.length >= r.max;
      o.appendChild(el('b', '', r.name + ' [' + r.list.length + '/' + r.max + ']' + (busy ? ' · ' + (full ? T.partyFull : T.full) : '')));
      if (r.weapons) o.appendChild(el('span', '', r.weapons));
      o.addEventListener('click', function () { closeList(true); join(r); });
      return o;
    }));
    list.hidden = false;
    select.setAttribute('aria-expanded', 'true');
    if (focused >= 0) list.children[focused].focus();
  }
  function closeList(focus) {
    if (list.hidden) return;
    list.hidden = true;
    select.setAttribute('aria-expanded', 'false');
    if (focus) select.focus({ preventScroll: true });
  }
  select.addEventListener('click', function (e) {
    if (!list.hidden) return closeList();
    openList();
    if (e.detail === 0) list.firstChild.focus(); // Abierto con el teclado.
  });
  select.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (list.hidden) openList();
    (e.key === 'ArrowDown' ? list.firstChild : list.lastChild).focus();
  });
  list.addEventListener('keydown', function (e) {
    var i = [].indexOf.call(list.children, document.activeElement);
    var n = list.children.length;
    var to = { ArrowDown: (i + 1) % n, ArrowUp: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); list.children[to].focus(); }
    if (e.key === 'Tab') closeList(true);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeList(true); });
  document.addEventListener('click', function (e) {
    if (!select.contains(e.target) && !list.contains(e.target)) closeList();
  });

  $('[data-ping-leave]').addEventListener('click', function () {
    clearTimeout(timer);
    var had = where();
    removeMe();
    state.absent = true;
    state.weapon = state.queue = '';
    render();
    say(had ? T.left : T.notGoing);
  });

  $('[data-ping-weapon-open]').addEventListener('click', function () {
    input.value = state.weapon;
    weaponBox.showModal();
  });
  weaponBox.querySelector('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var value = input.value.replace(/\s+/g, ' ').trim();
    if (!value) return;
    state.weapon = value;
    var role = where();
    var known = role || state.bench;
    if (!known) { state.absent = false; state.bench = true; state.queue = ''; }
    render(role);
    say(known ? T.weapon : T.weaponBench);
    weaponBox.close();
  });
  $('[data-ping-builds-open]').addEventListener('click', function () { buildsBox.showModal(); });
  [weaponBox, buildsBox].forEach(function (box) {
    // Un clic en el fondo cae sobre el propio <dialog>; dentro, sobre su contenido.
    box.addEventListener('mousedown', function (e) { if (e.target === box) box.close(); });
    box.querySelector('[data-close]').addEventListener('click', function () { box.close(); });
  });

  function start() {
    clearTimeout(timer);
    roles.forEach(function (r) { r.list = r.start.slice(); });
    state = { bench: false, absent: false, queue: '', weapon: '', mates: GUILDMATES.slice(), placeholder: state ? state.placeholder : select.firstChild.textContent };
    render();
    note.textContent = hint;
    reset.hidden = true;
  }
  reset.addEventListener('click', function () { start(); select.focus({ preventScroll: true }); });

  // Las otras cabeceras se piden solo cuando alguien se acerca al ping.
  function preload() {
    [5, 6, 7].forEach(function (n) { new Image().src = bannerBase + '-' + n + '.webp'; });
  }
  msg.addEventListener('pointerenter', preload, { once: true });
  msg.addEventListener('focusin', preload, { once: true });

  start();
  msg.setAttribute('role', 'group');
  msg.querySelectorAll('button[disabled]').forEach(function (b) { b.disabled = false; });
  note.parentNode.hidden = false;
})();
