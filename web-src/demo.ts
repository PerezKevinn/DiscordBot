/**
 * La demostración de la portada: un servidor de Discord de mentira donde cada canal enseña una función.
 * El primero, «try», acepta comandos y contesta el bot de verdad (web/commands.js); el resto son ejemplos
 * (web/demo.js). Aquí va el armazón. Sin JavaScript solo se ven las explicaciones de cada canal.
 */
import { cloneDefaultContentTypes } from '../src/data/defaultTemplates';
import { esc, Texts } from './layout';

const HASH = '<span class="hash" aria-hidden="true">#</span>';
const LOCK = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z"/></svg>';
const VOICE = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></svg>';
const THREAD = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4v7a4 4 0 0 0 4 4h10M15 11l4 4-4 4"/></svg>';

const CHANNELS = ['try', 'pings', 'killboard', 'regear', 'loot', 'tickets', 'routes'] as const;
type Channel = (typeof CHANNELS)[number];

/** Mensaje del bot; `only` es el aviso de los mensajes privados de Discord. */
const message = (body: string, attrs = '', only = '') => `<div class="dm"${attrs}>
              <img class="msg-avatar" src="/img/avatar-96.webp" alt="" width="40" height="40" loading="lazy" />
              <div class="dm-main"><div class="msg-by"><b>MassUp</b>${only ? `<span>${only}</span>` : ''}</div>${body}</div>
            </div>`;
const radios = (name: string, legend: string, options: string[], checked: number, cls = 'seg') =>
  `<fieldset class="${cls}"><legend>${legend}</legend><div>${options.map((o, i) => `<label><input type="radio" name="${name}" value="${i}"${i === checked ? ' checked' : ''} /><span>${o}</span></label>`).join('')}</div></fieldset>`;
const range = (name: string, label: string, min: number, max: number, step: number, value: number) =>
  `<label class="range"><span>${label}<output data-out="${name}"></output></span><input type="range" name="${name}" min="${min}" max="${max}" step="${step}" value="${value}" /></label>`;

/** Opción de un comando de la prueba. `key` es como la pide /api/demo y `name` como se llama en Discord. */
interface Field {
  key: string;
  name: string;
  /** Texto libre, zona con autocompletado (`any` = también destinos especiales) o lista. */
  kind: 'text' | 'zone' | 'any' | 'select';
  value?: string;
  eg?: string;
  max?: number;
  options?: string[][];
}
/** Comandos que se pueden probar, con los nombres y las opciones que tienen en Discord. */
function commands({ demo: { try: d } }: Texts) {
  const types = cloneDefaultContentTypes();
  if (types.length !== d.types.length) throw new Error('demo.try.types: tiene que haber un nombre por plantilla del bot');
  const list: Array<{ id: keyof typeof d.desc; name: string; fields: Field[] }> = [
    { id: 'stats', name: '/stats', fields: [
      { key: 'name', name: 'personaje', kind: 'text', eg: d.eg.name, max: 16 },
      { key: 'server', name: 'servidor', kind: 'select', options: ['americas', 'europe', 'asia'].map((v, i) => [v, d.servers[i]]) },
    ] },
    { id: 'route', name: '/ruta buscar', fields: [
      { key: 'from', name: 'desde', kind: 'zone', value: 'Thetford', eg: d.eg.zone, max: 40 },
      { key: 'to', name: 'hasta', kind: 'any', value: 'Lymhurst', eg: d.eg.zone, max: 60 },
      { key: 'avoid', name: 'evitar_peligro', kind: 'select', options: [['', d.no], ['1', d.yes]] },
    ] },
    { id: 'ping', name: '/ping', fields: [
      { key: 'type', name: 'contenido', kind: 'select', value: 'gank_ava', options: types.map((c, i) => [c.id, `${c.emoji} ${d.types[i]}`]) },
    ] },
    { id: 'loot', name: '/loot repartir', fields: [
      { key: 'total', name: 'total', kind: 'text', value: '28m', max: 14 },
      { key: 'tax', name: 'recargo %', kind: 'text', value: '10', max: 5 },
      { key: 'seller', name: 'vendedor %', kind: 'text', value: '2', max: 5 },
      { key: 'players', name: 'jugadores', kind: 'text', value: '7', max: 2 },
    ] },
  ];
  return list.map((c) => ({ ...c, desc: d.desc[c.id] }));
}

const CHATS: Record<Channel, (t: Texts) => string> = {
  try: (t) => {
    const d = t.demo.try;
    const list = commands(t);
    const special = ['royal', 'city', 'portal', 'outlands'].map((v, i) => [`special:${v}`, d.special[i]]);
    const data = JSON.stringify({ commands: list, special }).replace(/</g, '\\u003c');
    return `<div class="log" data-log tabindex="0" role="log" aria-label="${esc(d.title)}">
              ${message(`<p>${d.hello}</p><div class="d-btns">${list.map((c, i) => `<button class="d-btn" type="button" data-chip="${c.id}">${d.chips[i]}</button>`).join('')}</div>`)}
            </div>
            <form class="composer" data-composer autocomplete="off" novalidate>
              <div class="cmd-pop" id="cmd-pop" role="listbox" hidden></div>
              <div class="cmd-line">
                <input class="cmd-text" type="text" data-cmd-text maxlength="60" placeholder="${esc(d.placeholder)}" aria-label="${esc(d.placeholder)}" role="combobox" aria-expanded="false" aria-controls="cmd-pop" aria-autocomplete="list" autocapitalize="off" spellcheck="false" enterkeyhint="send" />
                <div class="cmd-fields" data-cmd-fields hidden></div>
                <button class="cmd-x" type="button" data-cmd-clear aria-label="${esc(d.clear)}" title="${esc(d.clear)}" hidden><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
                <button class="cmd-send" type="submit" aria-label="${esc(d.send)}" title="${esc(d.send)}"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg></button>
              </div>
              <p class="cmd-hint" data-cmd-hint role="alert"></p>
            </form>
            <script type="application/json" data-cmd-data>${data}</script>`;
  },

  pings: ({ demo }) => {
    const p = demo.pings;
    const tiles = p.contents
      .map((c, i) => `<label class="tile zone-${c.zone}"><input type="radio" name="content" value="${i}"${i === 2 ? ' checked' : ''} /><span><b>${c.name}</b><i>${c.zoneName}</i></span></label>`)
      .join('');
    return `${message(
      `<form class="card" data-wizard-form>
                <b class="card-title">${p.wizard}</b>
                <fieldset class="tiles"><legend>${p.content}</legend><div>${tiles}</div></fieldset>
                <div class="pair">${radios('time', p.time, ['20:00', '21:00', '22:00'], 1)}${radios('notify', p.notify, [p.notifyRole, '@here', p.notifyNone], 0)}</div>
                <div class="compo"><p>${p.comp} <span data-party></span></p><div class="roster" data-compo></div></div>
                <button class="d-btn d-main" type="submit">${p.publish}</button>
              </form>`,
      ' data-wizard',
      demo.onlyYou,
    )}
            ${message(
              `<span class="at" data-who></span>
              <div class="card">
                <b class="card-title" data-title></b>
                <p class="state" data-state></p>
                <dl class="facts"><div><dt>${p.time}</dt><dd data-time></dd></div><div><dt>${p.meet}</dt><dd data-meet></dd></div><div><dt>${p.gear}</dt><dd data-gear></dd></div></dl>
                <div class="roster" data-roster></div>
              </div>`,
              ' data-live hidden',
            )}
            ${message(
              `<div class="card card-slim"><b class="card-title">${p.mando}</b><div class="d-btns"><button class="d-btn" type="button" data-do="voice">${p.bVoice}</button><button class="d-btn d-main" type="button" data-do="go">${p.bGo}</button><button class="d-btn d-ok" type="button" data-do="gg">${p.bGG}</button></div></div>`,
              ' data-mando hidden',
              demo.onlyYou,
            )}
            <div class="d-btns after" data-after hidden><button class="d-btn d-main" type="button" data-do="split">${p.split}</button><button class="d-btn" type="button" data-do="again">${p.again}</button></div>`;
  },

  killboard: ({ demo, lang }) => {
    const k = demo.killboard;
    return `<figure class="kill" data-kill>
              <div class="kill-zoom"><img src="/img/${lang === 'pt' ? 'pt/' : ''}killcard.webp" alt="${esc(k.alt)}" width="914" height="530" loading="lazy" decoding="async" /><span class="spot" aria-hidden="true"></span></div>
              <figcaption>${k.caption}</figcaption>
            </figure>
            <div class="spots">${k.spots.map(([name], i) => `<button type="button" class="d-btn" data-spot="${i}" aria-pressed="false">${name}</button>`).join('')}</div>
            <p class="spot-text" data-spot-text role="status"></p>
            <div class="filter"><div>${range('min', k.filter, 0, 5, 0.5, 1)}<p data-kills-result role="status"></p></div><div class="bars" data-bars role="img" aria-label="${esc(k.chart)}"></div></div>`;
  },

  regear: ({ demo }) => {
    const r = demo.regear;
    const row = (label: string, attr: string) => `<tr><th scope="row">${label}</th>${r.slots.map((_, i) => `<td><span class="item it-${i}"${attr}="${i}"></span></td>`).join('')}</tr>`;
    return `${radios('request', r.pick, r.who, 0)}
            ${message(`<div class="card">
                <b class="card-title"><span data-rg-who></span> <span class="tag" data-rg-status></span></b>
                <ol class="flow" data-rg-flow>${r.steps.map((s) => `<li>${s}</li>`).join('')}</ol>
                <div class="when"><span>${r.begin} 21:00</span><div class="when-line"><i data-rg-mark></i></div><span>${r.end} 22:10</span></div>
                <p class="when-text" data-rg-died></p>
                <div class="gear-wrap"><table class="gear"><thead><tr><td></td>${r.slots.map((s) => `<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${row(r.build, ' data-rg-build')}${row(r.lost, ' data-rg-lost')}</tbody></table></div>
                <p class="verdict" data-rg-verdict></p>
                <div class="d-btns" data-rg-btns></div>
              </div>`)}`;
  },

  loot: ({ demo }) => {
    const l = demo.loot;
    return `${message(`<div class="card">
                <div class="loot-form" data-loot-form>
                  ${range('total', l.total, 2, 60, 1, 28)}
                  <div class="pair">${range('tax', l.tax, 0, 30, 1, 10)}${range('seller', l.seller, 0, 10, 1, 2)}</div>
                </div>
                <p class="each"><b data-each></b> ${l.each}</p>
                <div class="split" data-split aria-hidden="true"></div>
                <ul class="split-key"><li class="k-guild">${l.guild} <b data-guild></b></li><li class="k-seller">${l.vendor} <b data-seller></b></li><li class="k-party">${l.party} <b data-party-sum></b></li></ul>
                <p class="mini" data-loot-label>${l.players}</p>
                <div class="crew" data-crew></div>
                <div class="d-btns"><button class="d-btn d-main" type="button" data-loot-toggle>${l.publish}</button></div>
              </div>`)}`;
  },

  tickets: ({ demo }) => {
    const k = demo.tickets;
    const sum = (rows: Array<Array<string | number>>) => rows.reduce((n, r) => n + Number(r[1]), 0).toFixed(1);
    const bars = (name: string, rows: Array<Array<string | number>>) =>
      `<div class="stat"><b>${name} <span data-num="${sum(rows)}"></span></b>${rows.map(([n, v]) => `<div class="meter"><span>${n}</span><i data-meter="${v}"></i><b data-num="${v}"></b></div>`).join('')}</div>`;
    return `${message(
      `<div class="card card-slim"><b class="card-title">${k.panel}</b><p>${k.panelText}</p><div class="d-btns"><button class="d-btn d-main" type="button" data-tk="open">${k.open}</button></div></div>`,
      ' data-tk-panel',
    )}
            ${message(
              `<div class="card">
                <b class="card-title">Veyrik <span class="tag">${k.region}</span></b>
                <p class="state-plain">${k.noGuild}</p>
                <div class="pvp"><div><span>${k.kills}</span><b data-num="12.4"></b></div><div><span>${k.deaths}</span><b data-num="8.1"></b></div><div><span>${k.ratio}</span><b data-ratio="1.53"></b></div></div>
                <div class="stats">${bars(k.pve, k.pveRows)}${bars(k.gather, k.gatherRows)}</div>
                <div class="past"><b>${k.past}</b>${k.pastRows.map(([g, d]) => `<p>${g} <span>${d}</span></p>`).join('')}</div>
                <div class="d-btns" data-tk-btns><button class="d-btn d-ok" type="button" data-tk="accept">${k.accept}</button><button class="d-btn d-bad" type="button" data-tk="reject">${k.reject}</button></div>
              </div>`,
              ' data-tk-card hidden',
            )}
            <div class="member" data-tk-member hidden><p class="mini">${k.member}</p><div><span class="av av-5" data-tk-initial>L</span><span><b data-tk-name>lobo_77</b><i class="tag" data-tk-role>${k.noRole}</i></span></div><button class="d-btn" type="button" data-tk="again" hidden>${k.again}</button></div>`;
  },

  routes: ({ demo }) => {
    const r = demo.routes;
    return `<div class="route-top"><p class="route-name">${r.from.replace('{a}', 'Thetford').replace('{b}', 'Lymhurst')}</p><p class="route-count"><b data-jumps>10</b> <span data-jumps-word>${r.jumps}</span></p></div>
            <div class="map-wrap"><svg class="map" data-map viewBox="0 0 700 330" role="img" aria-label="${esc(r.map)}"></svg></div>
            <ul class="map-key"><li class="z-city">${r.legend.city}</li><li class="z-yellow">${r.legend.yellow}</li><li class="z-red">${r.legend.red}</li><li class="z-avalon">${r.legend.avalon}</li></ul>
            <div class="route-ctl"><label class="switch"><input type="checkbox" name="avoid" /><span>${r.avoid}</span></label><label class="switch"><input type="checkbox" name="portal" /><span>${r.portal}</span></label></div>`;
  },
};

export function demo(t: Texts): string {
  const d = t.demo;
  const nav = CHANNELS.map((id, i) => {
    const extra =
      id === 'pings'
        ? `<div class="sub" data-thread hidden>${THREAD}<span>${d.pings.thread}</span></div>`
        : id === 'tickets'
          ? `<div class="sub" data-ticket hidden>${LOCK}<span>veyrik-0042</span></div>`
          : '';
    return `<button type="button" data-go="${id}" aria-controls="ch-${id}"${i === 0 ? ' aria-current="true"' : ''}>${HASH}<span>${d[id].ch}</span><i class="badge" hidden><span class="sr-only">${d.news}</span></i></button>${extra}`;
  }).join('\n          ');
  const panels = CHANNELS.map((id, i) => {
    const c = d[id];
    const note = 'note' in c ? `<p class="side-note">${c.note}</p>` : '';
    const next = CHANNELS[(i + 1) % CHANNELS.length];
    return `<article class="ch" id="ch-${id}" data-ch="${id}" aria-labelledby="ch-${id}-t">
          <div class="chat">
            <div class="chat-top">${HASH}<span data-ch-name>${c.ch}</span>${c.cmd ? `<code>${c.cmd}</code>` : ''}</div>
            <div class="chat-body">
            ${CHATS[id](t)}
            </div>
          </div>
          <div class="side">
            <h3 id="ch-${id}-t">${c.title}</h3>
            <p>${c.text}</p>
            <div class="todo-list"><p>${d.tryIt}</p><ol>${c.tasks.map((k) => `<li>${k}<span class="sr-only" hidden> (${d.done})</span></li>`).join('')}</ol></div>
            <p class="say" data-say role="status"></p>
            ${note}
            <button class="next" type="button" data-go="${next}">${d.next} <b>#${d[next].ch}</b></button>
          </div>
        </article>`;
  }).join('\n        ');
  const strings = JSON.stringify({ number: t.number, ...d }).replace(/</g, '\\u003c');
  return `<div class="srv" data-demo>
        <nav class="srv-ch" aria-label="${esc(d.channels)}">
          <p class="srv-name"><img src="/img/avatar-96.webp" alt="" width="28" height="28" loading="lazy" />${d.server}</p>
          <p class="srv-cat">${d.text}</p>
          ${nav}
          <p class="srv-cat">${d.voice}</p>
          <div class="voice" data-voice hidden><p>${VOICE}<span data-voice-name></span></p><div data-voice-list></div></div>
          <p class="voice-none" data-voice-none>${d.noVoice}</p>
        </nav>
        ${panels}
        <script type="application/json" data-demo-text>${strings}</script>
      </div>`;
}
