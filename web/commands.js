// Canal de comandos de la demostración (diferido, sin dependencias y compatible con la CSP). Se
// escribe un comando como en Discord y /api/demo lo contesta con el código del bot de verdad
// (src/panel/demoReplies.ts); aquí se pinta el mensaje. Si el bot no responde, se enseña un ejemplo
// marcado como tal (web/demo/examples.json). No se guarda nada.
(function () {
  const root = document.querySelector('[data-demo]');
  const panel = root && root.querySelector('[data-ch="try"]');
  if (!panel) return;
  const T = JSON.parse(root.querySelector('[data-demo-text]').textContent).try;
  const { commands, special } = JSON.parse(panel.querySelector('[data-cmd-data]').textContent);
  const $ = (s) => panel.querySelector(s);
  const lang = document.documentElement.lang;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const el = (tag, cls, ...kids) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.append(...kids.filter((k) => k != null));
    return e;
  };
  const tell = (name, detail) => root.dispatchEvent(new CustomEvent('demo:' + name, { detail }));
  const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // ---------- Mensajes de Discord ----------

  const DATE = { t: { timeStyle: 'short' }, T: { timeStyle: 'medium' }, d: { dateStyle: 'short' }, D: { dateStyle: 'long' }, f: { dateStyle: 'long', timeStyle: 'short' }, F: { dateStyle: 'full', timeStyle: 'short' } };
  function when(unix, style) {
    if (style !== 'R') return new Date(unix * 1000).toLocaleString(lang, DATE[style] || DATE.f);
    const min = Math.round((unix * 1000 - Date.now()) / 60000);
    const by = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
    return Math.abs(min) < 60 ? by.format(min, 'minute') : Math.abs(min) < 1440 ? by.format(Math.round(min / 60), 'hour') : by.format(Math.round(min / 1440), 'day');
  }

  // Formato de Discord dentro de una línea. Todo entra como texto: nada de lo que llega se lee como HTML.
  const MARK = /\\([\\`*_~|>#[\]()-])|`([^`]+)`|\*\*(.+?)\*\*|\*(.+?)\*|(?<!\w)_(.+?)_(?!\w)|~~(.+?)~~|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)|<@&?(\d+)>|<t:(\d+)(?::([tTdDfFR]))?>|<a?:\w+:\d+>/g;
  function inline(text, users) {
    const out = [];
    let at = 0;
    for (const m of text.matchAll(MARK)) {
      out.push(text.slice(at, m.index));
      at = m.index + m[0].length;
      const nest = (tag, s) => el(tag, '', ...inline(s, users));
      if (m[1]) out.push(m[1]);
      else if (m[2]) out.push(el('code', '', m[2]));
      else if (m[3]) out.push(nest('strong', m[3]));
      else if (m[4] || m[5]) out.push(nest('em', m[4] || m[5]));
      else if (m[6]) out.push(nest('s', m[6]));
      else if (m[7]) {
        const a = nest('a', m[7]);
        a.href = m[8];
        a.target = '_blank';
        a.rel = 'noopener nofollow';
        out.push(a);
      } else if (m[9]) out.push(el('span', 'at' + (m[9] === '0' ? ' me' : ''), '@' + ((users && users[m[9]]) || '…')));
      else if (m[10]) out.push(el('span', 'ts', when(Number(m[10]), m[11] || 'f')));
    }
    out.push(text.slice(at));
    return out.filter((x) => x !== '');
  }
  const lines = (text, users) =>
    text.split('\n').map((l) => {
      const m = /^(-# |> |#{1,3} )?(.*)$/.exec(l);
      const cls = !m[1] ? (m[2] ? '' : 'gap') : m[1] === '-# ' ? 'sub-text' : m[1] === '> ' ? 'quote' : 'head';
      return el('p', cls, ...inline(m[2], users));
    });

  function fields(list, users) {
    const grid = el('div', 'dc-fields');
    for (let i = 0; i < list.length; ) {
      // Los campos en línea van de tres en tres, como en Discord.
      let n = 0;
      while (n < 3 && list[i + n] && list[i + n].inline) n++;
      for (const f of list.slice(i, i + (n || 1))) {
        const name = f.name.replace(/\u200b/g, '').trim();
        grid.append(el('div', 'per-' + (n || 1), name ? el('b', '', ...inline(name, users)) : null, ...lines(f.value, users)));
      }
      i += n || 1;
    }
    return grid;
  }

  function embed(e, reply) {
    const box = el('div', 'dc-embed');
    if (e.color != null) box.style.borderLeftColor = '#' + e.color.toString(16).padStart(6, '0');
    if (e.author) box.append(el('p', 'dc-author', e.author.name));
    if (e.title) box.append(el('p', 'dc-title', ...inline(e.title, reply.users)));
    if (e.description) box.append(el('div', 'dc-desc', ...lines(e.description, reply.users)));
    if (e.fields && e.fields.length) box.append(fields(e.fields, reply.users));
    if (e.image && reply.image) {
      const img = el('img', 'dc-img');
      img.alt = '';
      img.src = reply.image;
      box.append(img);
    }
    if (e.footer || e.timestamp) {
      const date = e.timestamp && new Date(e.timestamp).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' });
      box.append(el('p', 'dc-foot', [e.footer && e.footer.text, date].filter(Boolean).join(' • ')));
    }
    return box;
  }

  function component(c, onUse) {
    const emoji = c.emoji && c.emoji.name && !c.emoji.id ? c.emoji.name + ' ' : '';
    if (c.type === 2) {
      const b = el('button', 'd-btn dc-' + c.style, emoji + (c.label || ''));
      b.type = 'button';
      b.disabled = !!c.disabled;
      b.addEventListener('click', () => onUse(c.custom_id || ''));
      return b;
    }
    if (c.type !== 3) return null;
    const s = el('select', 'dc-select');
    s.setAttribute('aria-label', c.placeholder || T.options);
    s.append(new Option(c.placeholder || '', '', true, true));
    s.options[0].disabled = true;
    for (const o of c.options) s.append(new Option((o.emoji && !o.emoji.id ? o.emoji.name + ' ' : '') + o.label + (o.description ? ' · ' + o.description : ''), o.value));
    s.addEventListener('change', () => onUse(c.custom_id || '', s.value));
    return s;
  }

  function body(reply, onUse) {
    const out = [];
    if (reply.content) out.push(el('div', 'dc-text', ...lines(reply.content, reply.users)));
    for (const e of reply.embeds || []) out.push(embed(e, reply));
    for (const row of reply.components || []) out.push(el('div', 'd-btns', ...row.components.map((c) => component(c, onUse))));
    return out;
  }

  // ---------- Preguntar al bot ----------

  let examples;
  async function example(id, values) {
    examples = examples || fetch('/demo/examples.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('sin ejemplos'))));
    const all = await examples;
    const byLang = all.ping[lang.slice(0, 2)] || all.ping.es;
    const reply = id === 'ping' ? byLang[values.role || ''] || byLang[''] : all[id];
    // El ejemplo se hizo con una hora fija: se lleva a dentro de un rato, en punto o a y cuarto.
    const start = Math.ceil(Date.now() / 900000 + 0.5) * 900;
    const utc = (unix) => new Date(unix * 1000).toISOString().slice(11, 16) + ' UTC';
    const text = JSON.stringify(reply).split(String(all.start)).join(String(start)).split(utc(all.start)).join(utc(start));
    const now = new Date().toISOString();
    return JSON.parse(text, (k, v) => (k === 'timestamp' ? now : v));
  }

  /** { reply, sample } o { error }. */
  async function ask(id, values) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 30000);
    try {
      const r = await fetch('/api/demo/' + id + '?' + new URLSearchParams({ ...values, lang: lang.slice(0, 2) }), { signal: stop.signal });
      if (r.status === 429) return { error: T.limit };
      if (!r.ok) throw new Error(String(r.status));
      return { reply: await r.json() };
    } catch (_) {
      return example(id, values).then((reply) => ({ reply, sample: true }), () => ({ error: T.down.split('.')[0] + '.' }));
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- Conversación ----------

  const log = $('[data-log]');
  const MAX_RUNS = 8;
  let busy = false;

  function message() {
    const box = el('div', 'dm-body');
    const img = el('img', 'msg-avatar');
    img.src = '/img/avatar-96.webp';
    img.alt = '';
    return { box, node: el('div', 'dm', img, el('div', 'dm-main', el('div', 'msg-by', el('b', '', 'MassUp'), el('span', '', T.now)), box)) };
  }
  const thinking = () => el('p', 'thinking', T.thinking, el('i'), el('i'), el('i'));

  /** Lo que se cuenta al lado después de cada respuesta. */
  function after(cmd, values, reply, sample) {
    if (!reply.embeds) return tell('say', reply.components ? T.say.pick : T.say.error);
    if (cmd.id === 'stats') tell('done', 0);
    if (cmd.id === 'route') tell('done', 1);
    if (cmd.id === 'ping' && values.role) tell('done', 2);
    if (sample && cmd.id !== 'ping') return tell('say', T.down);
    tell('say', T.say[cmd.id === 'ping' && values.role ? 'joined' : cmd.id]);
  }

  async function answer(cmd, values, box, keep) {
    busy = true;
    form.classList.add('busy');
    if (keep) box.classList.add('waiting');
    else box.replaceChildren(thinking());
    const { reply, sample, error } = await ask(cmd.id, values);
    box.classList.remove('waiting');
    busy = false;
    form.classList.remove('busy');
    if (error) {
      if (keep) return void tell('say', error);
      return void box.replaceChildren(el('p', '', error));
    }
    const use = (id, value) => {
      if (busy) return;
      if (id.startsWith('ping_role_select')) return void answer(cmd, { ...values, role: value }, box, true);
      if (id.startsWith('ping_btn_leave')) {
        if (values.role) answer(cmd, { ...values, role: '' }, box, true).then(() => tell('say', T.say.left));
        return;
      }
      if (cmd.id === 'stats' && value) return void run(cmd, { ...values, name: value });
      tell('say', id.startsWith('ping_btn_weapon') ? T.say.weapon : id.startsWith('loot_pay') ? T.say.pay : T.say.edit);
    };
    box.replaceChildren(...(sample ? [el('p', 'sample', el('b', 'tag', T.example), ' ' + T.down)] : []), ...body(reply, use));
    after(cmd, values, reply, sample);
  }

  function run(cmd, values) {
    const shown = cmd.fields
      .filter((f) => values[f.key])
      .map((f) => {
        const o = (f.options || []).concat(f.kind === 'any' ? special : []).find((x) => x[0] === values[f.key]);
        return el('span', 'opt-pill', f.name + ' ', el('b', '', o ? o[1] : values[f.key]));
      });
    const msg = message();
    const node = el('div', 'cmd-run', el('p', 'cmd-used', el('b', '', T.you), ` ${T.used} `, el('span', 'at', cmd.name), ...shown), msg.node);
    log.append(node);
    while (log.children.length > MAX_RUNS) log.children[1].remove();
    const show = () => log.scrollTo({ top: node.offsetTop - 12, behavior: calm.matches ? 'auto' : 'smooth' });
    show();
    return answer(cmd, values, msg.box).then(show);
  }

  // ---------- Caja de escribir ----------

  const form = $('[data-composer]');
  const text = $('[data-cmd-text]');
  const box = $('[data-cmd-fields]');
  const clear = $('[data-cmd-clear]');
  const hint = $('[data-cmd-hint]');
  const pop = $('.cmd-pop');
  const mouse = matchMedia('(pointer: fine)');
  let chosen = null;
  let zones;

  const pops = { input: null, items: [], at: 0 };
  function closePop() {
    pop.hidden = true;
    pop.replaceChildren();
    if (pops.input) {
      pops.input.setAttribute('aria-expanded', 'false');
      pops.input.removeAttribute('aria-activedescendant');
    }
    pops.items = [];
  }
  function mark(i) {
    pops.at = (i + pops.items.length) % pops.items.length;
    [...pop.querySelectorAll('[role=option]')].forEach((o, n) => {
      o.setAttribute('aria-selected', String(n === pops.at));
      if (n === pops.at) {
        pops.input.setAttribute('aria-activedescendant', o.id);
        o.scrollIntoView({ block: 'nearest' });
      }
    });
  }
  /** Lista de sugerencias encima de la caja. `items`: { label, sub?, pick }. */
  function openPop(input, title, items) {
    closePop();
    if (!items.length) return;
    pops.input = input;
    pops.items = items;
    pop.setAttribute('aria-label', title);
    pop.append(el('p', 'cmd-pop-t', title));
    items.forEach((it, i) => {
      const o = el('div', 'cmd-opt', el('b', '', it.label), it.sub ? el('span', '', it.sub) : null);
      o.id = 'cmd-opt-' + i;
      o.setAttribute('role', 'option');
      o.addEventListener('pointerdown', (e) => e.preventDefault()); // Que la caja no pierda el foco.
      o.addEventListener('click', () => it.pick());
      o.addEventListener('pointermove', () => { if (pops.at !== i) mark(i); });
      pop.append(o);
    });
    pop.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark(0);
  }
  /** Flechas, Intro, Tab y Escape mientras hay sugerencias. */
  function popKeys(e) {
    if (pop.hidden || pops.input !== e.target) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') mark(pops.at + (e.key === 'ArrowDown' ? 1 : -1));
    else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) pops.items[pops.at].pick();
    else if (e.key === 'Escape') closePop();
    else return false;
    e.preventDefault();
    return true;
  }

  const say = (s) => { hint.textContent = s; };
  function reset() {
    chosen = null;
    text.value = '';
    text.hidden = false;
    box.hidden = true;
    box.replaceChildren();
    clear.hidden = true;
    say('');
    closePop();
  }

  function suggestCommands() {
    const q = plain(text.value.trim());
    say('');
    if (!q.startsWith('/')) return closePop();
    // Con el comando entero y un espacio, se pasa ya a sus opciones: «/stats Nyx».
    const typed = commands.find((c) => plain(text.value).startsWith(c.name + ' '));
    if (typed) return choose(typed, text.value.slice(typed.name.length).trim());
    openPop(text, T.list, commands.filter((c) => c.name.startsWith(q)).map((c) => ({ label: c.name, sub: c.desc, pick: () => choose(c) })));
  }

  const loadZones = () => (zones = zones || fetch('/demo/zones.json').then((r) => r.json()).then((list) => list.flatMap(([icon, names]) => names.map((name) => ({ name, icon, key: plain(name) })))).catch(() => { zones = null; return []; }));
  async function suggestZones(input, f) {
    const all = await loadZones();
    if (document.activeElement !== input) return;
    const q = plain(input.value.trim());
    const pick = (label, value) => () => {
      input.value = label;
      input.dataset.value = value;
      closePop();
      const next = [...box.querySelectorAll('input, select')];
      (next[next.indexOf(input) + 1] || input).focus();
    };
    const extra = f.kind === 'any' ? special.filter((s) => !q || plain(s[1]).includes(q)).map(([value, label]) => ({ label, pick: pick(label, value) })) : [];
    const starts = all.filter((z) => (q ? z.key.startsWith(q) : z.icon === '🏰'));
    const has = q ? all.filter((z) => !z.key.startsWith(q) && z.key.includes(q)) : [];
    const found = [...starts, ...has].slice(0, 8 - Math.min(extra.length, 4)).map((z) => ({ label: `${z.icon} ${z.name}`, pick: pick(z.name, z.name) }));
    openPop(input, f.name, q ? [...found, ...extra] : [...extra, ...found]);
  }

  function field(f) {
    let input;
    if (f.kind === 'select') {
      input = el('select', '', ...f.options.map(([v, label]) => new Option(label, v, v === f.value, v === f.value)));
    } else {
      input = el('input');
      input.type = 'text';
      input.value = f.value || '';
      input.placeholder = f.eg || '';
      input.maxLength = f.max;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.setAttribute('autocapitalize', 'off');
      input.setAttribute('enterkeyhint', 'send');
      if (f.key === 'players') input.inputMode = 'numeric';
      const size = () => { input.size = Math.min(24, Math.max(input.value.length, input.placeholder.length, 3)); };
      size();
      input.addEventListener('input', () => { size(); say(''); });
      if (f.kind !== 'text') {
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-controls', 'cmd-pop');
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-autocomplete', 'list');
        input.addEventListener('input', () => { delete input.dataset.value; suggestZones(input, f); });
        input.addEventListener('focus', () => { input.select(); suggestZones(input, f); });
        input.addEventListener('blur', closePop);
      }
      input.addEventListener('keydown', popKeys);
    }
    input.dataset.key = f.key;
    return el('label', 'cmd-field', el('span', '', f.name), input);
  }

  /** Elige un comando: la caja pasa a tener sus opciones. `first` es lo ya escrito de la primera. */
  function choose(cmd, first) {
    closePop();
    say('');
    chosen = cmd;
    text.hidden = true;
    box.replaceChildren(el('b', 'cmd-name', cmd.name), ...cmd.fields.map(field));
    box.hidden = false;
    clear.hidden = false;
    const inputs = box.querySelectorAll('input, select');
    if (first) inputs[0].value = first;
    // Si ya está todo relleno, lo siguiente es enviarlo.
    ([...inputs].find((i) => !i.value && i.matches('input')) || (first ? inputs[0] : $('.cmd-send'))).focus({ preventScroll: true });
  }

  text.addEventListener('input', suggestCommands);
  text.addEventListener('focus', () => { if (text.value) suggestCommands(); });
  text.addEventListener('blur', closePop);
  text.addEventListener('keydown', popKeys);
  clear.addEventListener('click', () => { reset(); text.focus(); });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) { reset(); text.focus(); }
    // Como en Discord: borrar con la primera opción vacía quita el comando.
    if (e.key === 'Backspace' && e.target.matches('input') && !e.target.value && e.target === box.querySelector('input, select')) { e.preventDefault(); reset(); text.focus(); }
  });
  panel.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => choose(commands.find((c) => c.id === b.dataset.chip))));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    if (!chosen) {
      const q = plain(text.value.trim());
      if (!q) { text.value = '/'; text.focus(); return suggestCommands(); }
      return say(q.startsWith('/') ? T.unknown : T.noSlash);
    }
    const values = {};
    for (const i of box.querySelectorAll('input, select')) values[i.dataset.key] = (i.dataset.value || i.value).trim();
    const empty = chosen.fields.find((f) => f.kind !== 'select' && !values[f.key]);
    if (empty) {
      box.querySelector(`[data-key="${empty.key}"]`).focus();
      return say(T.missing.replace('{f}', empty.name));
    }
    const cmd = chosen;
    reset();
    if (mouse.matches) text.focus({ preventScroll: true });
    run(cmd, values);
  });
})();
