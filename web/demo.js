// Demostración de la portada (diferido, sin dependencias y compatible con la CSP): un Discord de
// ejemplo donde cada canal enseña una función. El de los comandos va aparte, en /commands.js. Copia las reglas del bot de verdad: el reparto de
// loot de src/utils/loot.ts, los estados del regear de src/handlers/regearHandler.ts y rutas reales
// sacadas de src/utils/routes.ts. Todo ocurre en la página: no se envía ni se guarda nada.
(function () {
  const root = document.querySelector('[data-demo]');
  if (!root) return;
  const T = JSON.parse(root.querySelector('[data-demo-text]').textContent);
  const $ = (s, el) => (el || root).querySelector(s);
  const $$ = (s, el) => [...(el || root).querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
  const num = (n, digits) => n.toLocaleString(T.number, digits == null ? {} : { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const show = (e, on) => { e.hidden = !on; };

  // ---------- Canales, avisos y tareas ----------

  const buttons = $$('.srv-ch [data-go]');
  const panels = $$('.ch');
  const panel = (id) => panels.find((p) => p.dataset.ch === id);
  const badge = (id, on) => show($('.badge', buttons.find((b) => b.dataset.go === id)), on);

  function open(id, focus) {
    panels.forEach((p) => p.classList.toggle('is-on', p.dataset.ch === id));
    buttons.forEach((b) => (b.dataset.go === id ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
    badge(id, false);
    const current = buttons.find((b) => b.dataset.go === id);
    // En el móvil los canales van en una fila: se trae a la vista el elegido, sin mover la página.
    const nav = current.parentNode;
    if (nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: current.offsetLeft - 16, behavior: calm.matches ? 'auto' : 'smooth' });
    if (focus) {
      current.focus({ preventScroll: true });
      const top = root.getBoundingClientRect().top;
      if (top < 0) window.scrollBy({ top: top - 80, behavior: calm.matches ? 'auto' : 'smooth' });
    }
  }
  $$('[data-go]').forEach((b) => b.addEventListener('click', () => open(b.dataset.go, b.classList.contains('next'))));

  function say(id, text) {
    const p = $('[data-say]', panel(id));
    p.textContent = text;
    p.classList.remove('flash');
    void p.offsetWidth;
    p.classList.add('flash');
  }
  function done(id, i) {
    const items = $$('.todo-list li', panel(id));
    items[i].classList.add('ok');
    show($('.sr-only', items[i]), true);
    if (items.every((l) => l.classList.contains('ok'))) $('.next', panel(id)).classList.add('ready');
  }

  // /commands.js avisa por aquí de lo que se hace en su canal.
  root.addEventListener('demo:say', (e) => say('try', e.detail));
  root.addEventListener('demo:done', (e) => done('try', e.detail));

  // ---------- Jugadores ----------

  const CREW = ['Nyx', 'Tormund', 'Aurelia', 'Draven', 'Kaelis', 'Brann', 'Sorin', 'Ysolde', 'Garrik', 'Mirela', 'Oswin', 'Thalia', 'Rurik', 'Eira', 'Cedric', 'Lunara', 'Bjorn', 'Isolde', 'Varek', 'Selene'];
  const avatar = (i) => {
    const a = el('span', 'av av-' + (i % 7), CREW[i][0]);
    a.title = CREW[i];
    return a;
  };

  // ---------- #pings ----------

  (function pings() {
    const P = T.pings;
    const form = $('[data-wizard-form]');
    const wizard = $('[data-wizard]');
    const live = $('[data-live]');
    const mando = $('[data-mando]');
    const after = $('[data-after]');
    const thread = $('[data-thread]');
    const voice = $('[data-voice]');
    const TIMES = ['20:00', '21:00', '22:00'];
    let timers = [];
    const later = (ms, fn) => timers.push(setTimeout(fn, calm.matches ? 0 : ms));
    const pick = (name) => Number(new FormData(form).get(name));
    const content = () => P.contents[pick('content')];
    const size = (c) => c.roles.reduce((n, r) => n + r[1], 0);

    // Compo: una fila por rol con un hueco por plaza. Los jugadores se reparten rol a rol.
    function roster(box, c) {
      box.replaceChildren(...c.roles.map(([name, max]) => {
        const row = el('div', 'role');
        row.append(el('b', '', name), el('span', 'slots'));
        for (let i = 0; i < max; i++) row.lastChild.append(el('i', 'slot'));
        return row;
      }));
    }
    function preview() {
      const c = content();
      roster($('[data-compo]'), c);
      $('[data-party]').textContent = fill(P.party, { n: size(c) });
    }

    function publish(e) {
      e.preventDefault();
      const c = content();
      timers.forEach(clearTimeout);
      timers = [];
      [thread, voice].forEach((x) => x.classList.remove('gone'));
      const notify = pick('notify');
      const who = [c.role, '@here', ''][notify];
      show(wizard, false);
      $('[data-who]').textContent = who;
      show($('[data-who]'), !!who);
      $('[data-title]').textContent = c.name;
      state('open');
      $('[data-time]').textContent = TIMES[pick('time')];
      $('[data-meet]').textContent = c.meet;
      $('[data-gear]').textContent = c.gear;
      roster($('[data-roster]'), c);
      show(live, true);
      show(mando, true);
      $$('[data-do]', mando).forEach((b) => { b.disabled = false; });
      show(thread, true);
      $('[data-voice-name]').textContent = c.voice + ' (Nyx)';
      $('[data-voice-list]').replaceChildren();
      show(voice, true);
      show($('[data-voice-none]'), false);
      say('pings', who ? fill(P.say.published, { who }) : P.say.publishedNone);
      done('pings', 0);
      $('[data-do="voice"]').focus({ preventScroll: true });
      // La gente se va anotando.
      const slots = $$('.slot', $('[data-roster]'));
      const order = slots.map((_, i) => i).sort((a, b) => ((a * 7) % slots.length) - ((b * 7) % slots.length));
      order.forEach((s, i) => later(500 + i * (slots.length > 10 ? 130 : 320), () => {
        slots[s].replaceWith(avatar(i));
        if (i === slots.length - 1) say('pings', P.say.full);
      }));
    }

    function state(s) {
      const p = $('[data-state]');
      p.textContent = P[s];
      p.dataset.state = s;
    }

    const actions = {
      voice(b) {
        b.disabled = true;
        const list = $('[data-voice-list]');
        const n = size(content());
        const seats = Math.min(n, 7);
        for (let i = 0; i < seats; i++) later(i * 160, () => {
          const who = el('span', 'in-voice');
          who.append(avatar(i), document.createTextNode(CREW[i]));
          list.append(who);
          if (i === seats - 1 && n > seats) list.append(el('span', 'more', '+' + (n - seats)));
        });
        say('pings', P.say.voice);
        done('pings', 1);
      },
      go(b) {
        b.disabled = true;
        state('onway');
        badge('killboard', true);
        badge('regear', true);
        say('pings', P.say.go);
        done('pings', 2);
      },
      gg() {
        timers.forEach(clearTimeout);
        state('closed');
        [thread, voice].forEach((x) => x.classList.add('gone'));
        later(450, () => {
          [thread, voice].forEach((x) => { x.classList.remove('gone'); show(x, false); });
          show($('[data-voice-none]'), true);
        });
        show(mando, false);
        show(after, true);
        badge('loot', true);
        say('pings', P.say.gg);
        done('pings', 3);
        $('[data-do="split"]').focus({ preventScroll: true });
      },
      split() { open('loot', true); },
      again() {
        show(live, false);
        show(after, false);
        show(wizard, true);
        say('pings', P.say.start);
        $('button[type=submit]', form).focus({ preventScroll: true });
      },
    };
    $$('[data-do]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.do](b)));
    form.addEventListener('submit', publish);
    form.addEventListener('change', preview);
    preview();
    say('pings', P.say.start);
  })();

  // ---------- #killboard ----------

  (function killboard() {
    const K = T.killboard;
    // Zona de la tarjeta que ilumina cada botón, en % de la imagen: izquierda, arriba, ancho y alto.
    const SPOTS = [[2.2, 28, 95.4, 31], [39.5, 3.4, 21.4, 7.6], [2.2, 60, 95.4, 14.8], [2.2, 76.6, 35.6, 15.4]];
    const kill = $('[data-kill]');
    const spot = $('.spot');
    const zoom = $('.kill-zoom');
    const buttons = $$('[data-spot]');
    buttons.forEach((b, i) => b.addEventListener('click', () => {
      const on = b.getAttribute('aria-pressed') !== 'true';
      buttons.forEach((o) => o.setAttribute('aria-pressed', String(o === b && on)));
      kill.classList.toggle('lit', on);
      const [x, y, w, h] = SPOTS[i];
      Object.assign(spot.style, { left: x + '%', top: y + '%', width: w + '%', height: h + '%' });
      zoom.style.setProperty('--x', (w > 60 ? 0 : x + w / 2) + '%');
      zoom.style.setProperty('--y', y + h / 2 + '%');
      $('[data-spot-text]').textContent = on ? K.spots[i][1] : '';
      done('killboard', 0);
    }));

    const KILLS = [0.18, 0.42, 4.64, 0.95, 2.1, 0.07, 1.4, 7.8];
    const MAX = 8;
    const bars = $('[data-bars]');
    const input = $('[name=min]');
    const cols = KILLS.map((v) => {
      const c = el('span');
      const bar = el('i');
      bar.style.height = Math.max(2, (v / MAX) * 100) + '%';
      c.append(el('b', '', num(v, v < 1 ? 2 : 1)), bar);
      return c;
    });
    const line = el('u');
    bars.append(...cols, line);
    function filter() {
      const min = Number(input.value);
      cols.forEach((c, i) => c.classList.toggle('off', KILLS[i] < min));
      line.style.bottom = (min / MAX) * 100 + '%';
      $('[data-out=min]').textContent = min ? num(min, min % 1 ? 1 : 0) + ' M' : K.all;
      $('[data-kills-result]').textContent = fill(K.result, { n: KILLS.filter((v) => v >= min).length, t: KILLS.length });
    }
    input.addEventListener('input', () => { filter(); done('killboard', 1); });
    filter();
  })();

  // ---------- #regear ----------

  (function regear() {
    const R = T.regear;
    // at: parte de la salida (21:00 a 22:10) en la que murió. lost: icono de lo que llevaba en cada hueco.
    const REQUESTS = [
      { who: R.who[0], time: '21:38', at: 54, lost: [0, 1, 2, 3, 4, 5], status: 'pending' },
      { who: R.who[1], time: '22:04', at: 91, lost: [0, 1, 6, 7, 4, 5], status: 'pending' },
    ];
    const seen = new Set([0]);
    let current = 0;

    function set(r, status, text) {
      r.status = status;
      say('regear', fill(text, { p: r.who }));
      if (status === 'approved' || status === 'rejected') done('regear', 1);
      if (status === 'delivered') done('regear', 2);
      render(true);
    }
    const button = (label, cls, fn) => {
      const b = el('button', 'd-btn' + cls, label);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    };
    function render(focus) {
      const r = REQUESTS[current];
      const wrong = r.lost.map((item, i) => item !== i);
      $('[data-rg-who]').textContent = r.who;
      const tag = $('[data-rg-status]');
      tag.textContent = R.status[r.status];
      tag.dataset.status = r.status;
      const step = { pending: 2, approved: 3, delivered: 4, rejected: 2 }[r.status];
      $$('[data-rg-flow] li').forEach((li, i) => {
        li.classList.toggle('ok', i < step);
        li.classList.toggle('bad', r.status === 'rejected' && i === 2);
        li.textContent = r.status === 'rejected' && i === 2 ? R.status.rejected : R.steps[i];
      });
      $('[data-rg-mark]').style.left = r.at + '%';
      $('[data-rg-died]').textContent = fill(R.died, { t: r.time });
      $$('[data-rg-lost]').forEach((cell, i) => {
        cell.className = 'item it-' + r.lost[i] + (wrong[i] ? ' wrong' : ' match');
        cell.replaceChildren(el('span', 'sr-only', wrong[i] ? R.diff : R.same));
      });
      const verdict = $('[data-rg-verdict]');
      const ok = !wrong.includes(true);
      verdict.textContent = ok ? R.okay : R.warn;
      verdict.classList.toggle('bad', !ok);
      const approve = (label, cls) => button(label, cls, () => set(r, 'approved', R.say.approved));
      const reject = (cls) => button(R.reject, cls, () => set(r, 'rejected', R.say.rejected));
      const list = {
        pending: () => [approve(R.approve, ' d-ok'), reject(' d-bad')],
        approved: () => [
          button(R.deliver, ' d-main', () => set(r, 'delivered', R.say.delivered)),
          button(R.silver, ' d-ok', () => set(r, 'delivered', R.say.silver)),
          reject(''),
        ],
        rejected: () => [approve(R.late, '')],
        delivered: () => [],
      }[r.status]();
      $('[data-rg-btns]').replaceChildren(...list);
      if (focus && list[0]) list[0].focus({ preventScroll: true });
    }
    $$('[name=request]').forEach((i) => i.addEventListener('change', () => {
      current = Number(i.value);
      seen.add(current);
      if (seen.size === REQUESTS.length) done('regear', 0);
      render();
    }));
    render();
    say('regear', R.say.start);
  })();

  // ---------- #loot ----------

  (function loot() {
    const L = T.loot;
    const N = 7;
    const inputs = ['total', 'tax', 'seller'].map((n) => $('[name=' + n + ']', panel('loot')));
    const crew = $('[data-crew]');
    const toggle = $('[data-loot-toggle]');
    const went = new Set([...Array(N).keys()]);
    const paid = new Set();
    let published = false;

    const chips = CREW.slice(0, N).map((name, i) => {
      const b = el('button', 'chip');
      b.type = 'button';
      b.append(avatar(i), el('span', '', name), el('small'));
      b.addEventListener('click', () => {
        const set = published ? paid : went;
        if (set.has(i)) set.delete(i); else set.add(i);
        if (published && paid.size === went.size) { say('loot', L.say.all); done('loot', 2); }
        if (!published) done('loot', 1);
        render();
      });
      return b;
    });
    crew.append(...chips);

    // El mismo cálculo que computeSplit(): se descuenta, se divide hacia abajo y el sobrante va al gremio.
    function compute() {
      const [total, tax, seller] = inputs.map((i) => Number(i.value));
      const silver = total * 1e6;
      const guild = Math.floor((silver * tax) / 100);
      const fee = Math.floor((silver * seller) / 100);
      const net = silver - guild - fee;
      const each = went.size ? Math.floor(net / went.size) : 0;
      return { total, tax, seller, silver, fee, each, guild: guild + (went.size ? net - each * went.size : 0) };
    }
    function render() {
      const r = compute();
      $('[data-out=total]').textContent = r.total + ' M';
      $('[data-out=tax]').textContent = r.tax + ' %';
      $('[data-out=seller]').textContent = r.seller + ' %';
      $('[data-each]').textContent = num(r.each);
      $('[data-guild]').textContent = num(r.guild);
      $('[data-seller]').textContent = num(r.fee);
      $('[data-party-sum]').textContent = num(r.each * went.size);
      const part = (cls, v, child) => {
        const s = el('span', cls);
        s.style.flexGrow = v;
        if (child) s.append(child);
        return s;
      };
      $('[data-split]').replaceChildren(
        ...(r.guild / r.silver > 0.002 ? [part('k-guild', r.guild)] : []),
        ...(r.fee ? [part('k-seller', r.fee)] : []),
        ...[...went].sort((a, b) => a - b).map((i) => part('k-party' + (paid.has(i) ? ' is-paid' : ''), r.each, avatar(i))),
      );
      chips.forEach((b, i) => {
        const on = published ? paid.has(i) : went.has(i);
        show(b, !published || went.has(i));
        b.setAttribute('aria-pressed', String(on));
        b.lastChild.textContent = published ? (on ? L.paid : L.pay) : '';
      });
      $('[data-loot-label]').textContent = published ? fill(L.count, { n: paid.size, t: went.size }) : L.players;
      toggle.textContent = published ? L.edit : L.publish;
      toggle.classList.toggle('d-main', !published);
      toggle.disabled = !went.size;
      $('[data-loot-form]').classList.toggle('locked', published);
      inputs.forEach((i) => { i.disabled = published; });
      if (!went.size) say('loot', L.say.none);
    }
    inputs.forEach((i) => i.addEventListener('input', () => { done('loot', 0); render(); }));
    toggle.addEventListener('click', () => {
      published = !published;
      paid.clear();
      say('loot', published ? L.say.published : L.say.start);
      render();
    });
    render();
    say('loot', L.say.start);
  })();

  // ---------- #reclutamiento ----------

  (function tickets() {
    const K = T.tickets;
    const card = $('[data-tk-card]');
    const member = $('[data-tk-member]');
    const title = $('[data-ch-name]', panel('tickets'));
    const ticket = $('[data-ticket]');
    $$('[data-num]', card).forEach((e) => { e.textContent = num(Number(e.dataset.num), 1) + ' M'; });
    $$('[data-ratio]', card).forEach((e) => { e.textContent = num(Number(e.dataset.ratio), 2); });
    $$('.stat', card).forEach((s) => {
      const rows = $$('[data-meter]', s);
      const max = Math.max(...rows.map((m) => Number(m.dataset.meter)));
      rows.forEach((m) => { m.style.setProperty('--v', Number(m.dataset.meter) / max); });
    });
    function person(joined) {
      const a = $('[data-tk-initial]');
      a.textContent = joined ? 'V' : 'L';
      $('[data-tk-name]').textContent = joined ? 'Veyrik' : 'lobo_77';
      $('[data-tk-role]').textContent = joined ? K.role : K.noRole;
      member.classList.toggle('joined', joined);
    }
    function decide(ok) {
      show($('[data-tk-btns]'), false);
      show($('[data-tk=again]'), true);
      person(ok);
      say('tickets', ok ? K.say.accepted : K.say.rejected);
      done('tickets', 1);
      $('[data-tk=again]').focus({ preventScroll: true });
    }
    const actions = {
      open() {
        show($('[data-tk-panel]'), false);
        show(card, true);
        show(member, true);
        show(ticket, true);
        title.textContent = 'veyrik-0042';
        say('tickets', K.say.opened);
        done('tickets', 0);
        $('[data-tk=accept]').focus({ preventScroll: true });
      },
      accept: () => decide(true),
      reject: () => decide(false),
      again() {
        [card, member, ticket, $('[data-tk=again]')].forEach((x) => show(x, false));
        show($('[data-tk-panel]'), true);
        show($('[data-tk-btns]'), true);
        title.textContent = K.ch;
        person(false);
        say('tickets', K.say.start);
        $('[data-tk=open]').focus({ preventScroll: true });
      },
    };
    $$('[data-tk]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.tk]()));
    say('tickets', K.say.start);
  })();

  // ---------- #rutas ----------

  (function routes() {
    const R = T.routes;
    const svg = $('[data-map]');
    const NS = 'http://www.w3.org/2000/svg';
    const s = (tag, attrs, text) => {
      const e = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k]));
      if (text) e.textContent = text;
      return e;
    };
    // Zonas y rutas reales de Thetford a Lymhurst: la corta, la que evita zonas rojas y la del portal.
    // [nombre, tipo, x, y, dónde va el texto (1 = debajo, -1 = encima, 2 y 3 = a la derecha, por debajo o por encima, 0 = sin texto)]
    const ZONES = {
      th: ['Thetford', 'city', 40, 165, 1], wm: ['Willowsigh Marsh', 'yellow', 116, 165, 2],
      sb: ['Sleetwater Basin', 'yellow', 128, 92, 0], cg: ['Cairn Glascore', 'yellow', 176, 48, 0], co: ['Cairn Gorm', 'yellow', 234, 28, -1],
      cf: ['Cairn Fidair', 'yellow', 296, 46, 0], cc: ['Cairn Camain', 'yellow', 352, 28, -1], tf: ['Tharcal Fissure', 'yellow', 410, 46, 0],
      cd: ['Cairn Darg', 'yellow', 468, 28, -1], im: ['Inis Mon', 'yellow', 526, 52, 0], as: ['Aspenwood', 'yellow', 572, 96, 0],
      ds: ['Darkground Swamp', 'red', 148, 238, 0], am: ['Anklesnag Mire', 'red', 212, 284, 1], cm: ['Creag Meagir', 'red', 286, 262, 0],
      dc: ['Domhain Chasm', 'red', 358, 284, 1], nf: ['Nightbloom Forest', 'red', 430, 262, 0], hg: ['Highbole Glen', 'red', 492, 232, 2],
      hw: ['Hornbeam Wood', 'yellow', 526, 184, 2], yw: ['Yew Wood', 'yellow', 592, 150, 3], ly: ['Lymhurst', 'city', 660, 165, 1],
      ca: ['Casitos-Alieam', 'avalon', 320, 165, 1],
    };
    const PATHS = {
      short: ['th', 'wm', 'ds', 'am', 'cm', 'dc', 'nf', 'hg', 'hw', 'yw', 'ly'],
      safe: ['th', 'wm', 'sb', 'cg', 'co', 'cf', 'cc', 'tf', 'cd', 'im', 'as', 'yw', 'ly'],
      portal: ['th', 'wm', 'ca', 'hw', 'yw', 'ly'],
    };
    const d = (ids) => 'M' + ids.map((id) => ZONES[id][2] + ' ' + ZONES[id][3]).join('L');
    const roads = s('g', { class: 'roads' });
    roads.append(s('path', { d: d(PATHS.short) }), s('path', { d: d(PATHS.safe) }));
    const gate = s('path', { class: 'gate', d: d(['wm', 'ca', 'hw']) });
    const way = s('path', { class: 'way', pathLength: 1 });
    const dots = {};
    const nodes = s('g', {});
    Object.keys(ZONES).forEach((id) => {
      const [name, kind, x, y, side] = ZONES[id];
      const g = s('g', { class: 'zn zn-' + id + ' z-' + kind });
      g.append(s('title', {}, name));
      g.append(kind === 'city' ? s('rect', { x: x - 9, y: y - 9, width: 18, height: 18, rx: 4 }) : s('circle', { cx: x, cy: y, r: 7 }));
      if (side > 1) g.append(s('text', { x: x + 12, y: y + (side === 2 ? 21 : -8) }, name));
      else if (side) g.append(s('text', { x, y: y + (side > 0 ? 26 : -14), 'text-anchor': 'middle' }, name));
      dots[id] = g;
      nodes.append(g);
    });
    svg.append(roads, gate, way, nodes);

    const avoid = $('[name=avoid]');
    const portal = $('[name=portal]');
    let shown = 10;
    let timer;
    function count(to) {
      clearInterval(timer);
      const out = $('[data-jumps]');
      const step = () => {
        shown += Math.sign(to - shown);
        out.textContent = shown;
        if (shown === to) clearInterval(timer);
      };
      if (calm.matches) shown = to - Math.sign(to - shown);
      if (shown !== to) timer = setInterval(step, 70);
    }
    function render() {
      const key = portal.checked ? 'portal' : avoid.checked ? 'safe' : 'short';
      const ids = PATHS[key];
      way.setAttribute('d', d(ids));
      way.classList.remove('draw');
      void way.getBoundingClientRect();
      way.classList.add('draw');
      gate.classList.toggle('on', portal.checked);
      dots.ca.classList.toggle('closed', !portal.checked);
      Object.keys(dots).forEach((id) => dots[id].classList.toggle('on', ids.includes(id)));
      count(ids.length - 1);
      say('routes', R.say[key]);
    }
    avoid.addEventListener('change', () => { done('routes', 0); render(); });
    portal.addEventListener('change', () => { done('routes', 1); render(); });
    render();
  })();

  root.classList.add('is-live');
  open('try');
})();
