/** Portada de la web en un idioma: portada con el ping, opiniones, demostración, planes y preguntas. */
import { demo } from './demo';
import { icon, Painted, WEAPON_SYMBOLS } from './icons';
import { esc, fill, footer, header, INVITE, Lang, LANGS, panelUrl, SITE, STAR, SUPPORT, Texts, TEXTS } from './layout';
import reviews from '../src/data/reviews.json';
import { reviewSlug } from '../src/utils/reviewAvatars';

const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const HORN = '<svg class="horn" viewBox="0 0 1200 1200" aria-hidden="true"><circle cx="600" cy="600" r="150"/><circle cx="600" cy="600" r="270"/><circle cx="600" cy="600" r="410"/><circle cx="600" cy="600" r="570"/></svg>';
/** Plan, tier y el hacha que lo acompaña, que mejora con él. */
const TIERS: Array<[string, string, Painted]> = [['free', '3', 'axe'], ['adept', '4', 'axe2'], ['master', '6', 'upg_axe'], ['elder', '8', 'upg_axeDouble']];
/** Icono de cada función de «Y también se encarga de esto», en su orden. */
const EXTRA_ICONS: Painted[] = ['coin', 'upg_helmet', 'upg_sword', 'tome', 'envelope', 'map', 'scroll', 'upg_armor'];
/** Icono de cada contenido, por zona y en su orden. */
const ZONE_ICONS: Record<string, Painted[]> = {
  blue: ['helmet', 'gemBlue', 'tools'],
  yellow: ['coin', 'upg_bow'],
  red: ['upg_shield', 'gemRed'],
  black: ['dagger', 'upg_wand', 'upg_spear', 'upg_axeDouble'],
};
const url = (path: string) => SITE + path;

// ---------- La party: un personaje por puesto del ping de ejemplo ----------

/** Personaje de cada rol (web/img/party/), en el orden del ping: Stopper, Healer, Grial y DPS. */
const CAST = ['stopper', 'healer', 'grail', 'dps'];

/** Fila de personajes. `names` son los anotados de cada rol; el resto de puestos salen vacíos, en sombra. */
function mates(roles: Array<[string, number]>, names: string[][], lazy = ''): string {
  return roles
    .flatMap(([role, max], r) =>
      Array.from({ length: max }, (_, i) => {
        const name = names[r][i];
        return `<div class="mate${name === undefined ? '' : ' on'}" data-role="${r}"><img src="/img/party/${CAST[r]}.webp" alt="" width="320" height="340"${lazy} /><p><svg aria-hidden="true"><use href="#arm-${r}"/></svg><span>${name ?? role}</span></p></div>`;
      }),
    )
    .join('');
}

// ---------- Secciones ----------

function hero(t: Texts, lang: Lang): string {
  const p = t.ping;
  const img = lang === 'es' ? '/img' : `/img/${lang}`;
  const roles: Array<[string, number]> = [['Stopper', 2], ['Healer', 1], [p.grail, 1], ['DPS', 3]];
  const joined = [['@Tormund', '@Nyx'], ['@Aurelia'], [], ['@Draven']];
  const roster = roles
    .map(([name, max], i) => {
      const free = max - joined[i].length;
      const at = joined[i].map((n) => `<span class="at">${n}</span>`).join(' ');
      return `<div><b>${name} <i>${joined[i].length}/${max}</i></b>${at}${free ? `${at ? ' ' : ''}<em>${at ? '+' : ''}${free} ${free > 1 ? p.frees : p.free}</em>` : ''}</div>`;
    })
    .join('');
  return `<section class="hero">
      <div class="container hero-grid">
        <div class="hero-left">
          <div class="hero-copy">
            <h1 class="hero-title">${t.hero.lines.map((l) => `<span class="line">${l}</span>`).join(' ')}</h1>
            <p class="lead">${t.hero.lead}</p>
            <div class="actions">
              <a class="f-btn" href="${esc(INVITE)}">${t.nav.add}</a>
              <a class="f-ghost" href="${panelUrl(lang)}">${t.hero.panel}</a>
            </div>
            <p class="trust">${t.hero.trust}</p>
          </div>
          <div class="mates" data-mates role="img" aria-label="${esc(t.hero.party)}">${HORN}${mates(roles, joined)}</div>
        </div>

        <!-- Maqueta de un ping publicado en Discord. La cabecera la dibuja el generador real (npm run web:images). -->
        <div class="call">
          <div class="msg" data-ping role="img" aria-label="${esc(p.alt)}">
            <div class="msg-bar"><span class="hash">#</span>${p.channel}</div>
            <div class="msg-body">
              <img class="msg-avatar" src="/img/avatar-96.webp" alt="" width="40" height="40" />
              <div class="msg-main">
                <div class="msg-by"><b>MassUp</b><span>${p.when}</span></div>
                <span class="at">${p.role}</span>
                <div class="embed">
                  <div class="embed-author">${p.author}</div>
                  <div class="embed-title">${p.title}</div>
                  <div class="embed-state">${p.state}</div>
                  <div class="embed-data">${p.data.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}<div><span>Caller</span><b><span class="at">@Nyx</span></b></div></div>
                  <div class="embed-roles">${roster}</div>
                  <div class="embed-extra"><div><b>Party <i data-ping-count>4/7</i></b><span class="party-bar" data-ping-bar aria-hidden="true">${'<s class="on"></s>'.repeat(4)}${'<s></s>'.repeat(3)}</span></div><div data-ping-side></div></div>
                  <img data-ping-banner src="${img}/ping-header.webp" alt="" width="960" height="200" fetchpriority="high" />
                </div>
                <div class="msg-pick"><div class="msg-list" data-ping-list role="menu" aria-label="${p.pick}" hidden></div><button class="msg-select" type="button" data-ping-select aria-haspopup="menu" aria-expanded="false" disabled><span>${p.pick}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button></div>
                <div class="msg-btns"><button type="button" data-ping-weapon-open disabled>${p.weapon}</button><button type="button" data-ping-leave disabled>${p.leave}</button><button type="button" data-ping-builds-open disabled>Builds</button></div>
              </div>
            </div>
          </div>
          <div class="call-note" hidden><p data-ping-note role="status">${p.hint}</p><button type="button" data-ping-reset hidden>${p.reset}</button></div>
          <dialog class="ping-box" data-ping-weapon aria-labelledby="ping-weapon-title">
            <form class="ping-box-in">
              <h2 id="ping-weapon-title">${p.weaponTitle}</h2>
              <label>${p.weaponAsk}<input type="text" maxlength="45" required autocomplete="off" placeholder="${esc(p.weaponEg)}" /></label>
              <div class="ping-box-end"><button class="f-ghost f-btn-sm" type="button" data-close>${p.cancel}</button><button class="f-btn f-btn-sm" type="submit">${p.send}</button></div>
            </form>
          </dialog>
          <dialog class="ping-box ping-box-wide" data-ping-builds aria-label="${p.buildsLabel}">
            <figure class="ping-box-in"><div class="ping-box-scroll" tabindex="0"><img src="/img/builds.webp?v=2" alt="${esc(p.buildsAlt)}" width="906" height="464" loading="lazy" decoding="async" /></div><figcaption>${p.buildsNote}<button class="f-ghost f-btn-sm" type="button" data-close>${p.close}</button></figcaption></figure>
          </dialog>
        </div>
      </div>
    </section>`;
}

const stars = (n: number, label: string) => `<span class="stars" role="img" aria-label="${esc(fill(label, { n }))}">${[1, 2, 3, 4, 5].map((i) => (i <= Math.round(n) ? STAR : STAR.replace('class="star"', 'class="star off"'))).join('')}</span>`;

/**
 * Opiniones de top.gg (src/data/reviews.json). La API de top.gg da la nota y el número, que site.js
 * actualiza, pero no los textos: esos se añaden a mano. La foto la da el bot, que la pide a Discord; si
 * no llega, site.js la quita y queda la inicial. No van en los datos estructurados porque
 * Google no admite reseñas recogidas de otra web.
 */
function opinions(t: Texts): string {
  const r = t.reviews;
  const cards = reviews.items
    .map((v) => `<li class="review">${stars(v.stars, r.stars)}<blockquote lang="${v.lang}"><p>${esc(v.text)}</p></blockquote><p class="review-by"><span class="av av-${v.author.charCodeAt(0) % 7}" aria-hidden="true">${esc(v.author[0])}<img src="/api/avatar/${reviewSlug(v.author)}" alt="" width="40" height="40" loading="lazy" data-photo /></span><b>${esc(v.author)}</b><a href="${reviews.url}" target="_blank" rel="noopener">${r.read}</a></p></li>`)
    .join('\n          ');
  const score = reviews.score.toLocaleString(t.number, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `<section id="${t.anchors.reviews}" class="reviews">
      <div class="container reviews-grid">
        <div class="reviews-head">
          <h2>${r.title}</h2>
          <p class="score" data-topgg data-one="${r.one}" data-many="${r.many}"><b data-topgg-score>${score}</b>${stars(reviews.score, r.stars)}<span><span data-topgg-count>${reviews.count} ${reviews.count === 1 ? r.one : r.many}</span> ${r.on}</span></p>
          <a class="f-ghost f-btn-sm" href="${reviews.url}" target="_blank" rel="noopener">${r.rate}</a>
        </div>
        <ul class="review-list">
          ${cards}
        </ul>
      </div>
    </section>`;
}

function plans(t: Texts, lang: Lang): string {
  const p = t.plans;
  const cards = p.items
    .map((x, i) => {
      const [tier, n, axe] = TIERS[i];
      const terms = x.terms.length ? `<dl class="terms">${x.terms.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : '';
      return `<div class="plan tier-${tier}${tier === 'master' ? ' featured' : ''}">
            <div class="plan-top">${icon(axe)}<h3>${x.name}</h3><span class="tier" title="Tier ${n}">T${n}</span></div>
            <div class="price">${x.price}</div>
            ${'note' in x ? `<p class="price-note">${x.note}</p>` : terms}
            <ul class="limits">${x.limits.map((l) => `<li>${l}</li>`).join('')}</ul>
            ${'trial' in x ? `<p class="trial">${x.trial}</p>` : ''}
            <a class="plan-cta" href="${tier === 'free' ? esc(INVITE) : panelUrl(lang)}">${x.cta}</a>
          </div>`;
    })
    .join('\n          ');
  const cell = (v: string | boolean) =>
    `<td role="cell">${v === true ? `<span class="yes">${CHECK}<span class="sr-only">${p.yes}</span></span>` : v === false ? `<span class="no"><span aria-hidden="true">–</span><span class="sr-only">${p.no}</span></span>` : v}</td>`;
  const groups = p.table
    .map(
      (g) => `<tbody role="rowgroup">
              <tr class="cmp-group" role="row"><th role="rowheader" scope="rowgroup" colspan="5">${g.name}</th></tr>
              ${g.rows.map(([name, ...v]) => `<tr role="row"><th role="rowheader" scope="row">${name}</th>${v.map(cell).join('')}</tr>`).join('\n              ')}
            </tbody>`,
    )
    .join('\n            ');
  return `<section id="${t.anchors.plans}">
      <div class="container">
        <div class="section-head">
          <h2>${p.title}</h2>
          <p>${p.lead}</p>
        </div>
        <div class="plans">
          ${cards}
        </div>
        <p class="plans-note">${p.note}</p>
        <details class="cmp-box">
          <summary>${p.compare}</summary>
          <table class="cmp" role="table">
            <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col"><span class="sr-only">${p.feature}</span></th>${p.items.map((x) => `<th role="columnheader" scope="col">${x.name}</th>`).join('')}</tr></thead>
            ${groups}
          </table>
        </details>
      </div>
    </section>`;
}

/** Datos estructurados: quién es MassUp, el bot con sus precios y las preguntas. */
function structuredData(t: Texts): string {
  const org = { '@id': url('/#org') };
  const plain = (html: string) => html.replace(/<[^>]+>/g, '');
  const graph = [
    { '@type': 'Organization', ...org, name: 'MassUp', url: url('/'), logo: url('/img/avatar.png'), sameAs: [SUPPORT, reviews.url.split('#')[0]] },
    { '@type': 'WebSite', '@id': url('/#web'), url: url('/'), name: 'MassUp', inLanguage: LANGS.map((l) => TEXTS[l].lang), publisher: org },
    {
      '@type': 'SoftwareApplication', name: 'MassUp', applicationCategory: 'GameApplication', applicationSubCategory: t.meta.category, operatingSystem: 'Discord', inLanguage: t.lang,
      url: url(t.paths.home), installUrl: INVITE, image: url(ogImage(t)), description: t.meta.description, publisher: org, offers: t.plans.items.map((p) => p.offer),
    },
    { '@type': 'FAQPage', inLanguage: t.lang, mainEntity: t.faq.items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: plain(a) } })) },
  ];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2).replace(/</g, '\\u003c');
}

const ogImage = (t: Texts) => (t.paths.home === '/' ? '/img/og.png' : `/img${t.paths.home}/og.png`);

export function home(lang: Lang): string {
  const t = TEXTS[lang];
  const m = t.meta;
  const full: Array<[string, number]> = [['Stopper', 2], ['Healer', 1], ['', 1], ['DPS', 3]];
  return `<!doctype html>
<!-- Generado con npm run web:build a partir de web-src/. No lo edites a mano: se perderían los cambios. -->
<html lang="${t.lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${m.title}</title>
  <meta name="description" content="${esc(m.description)}" />
  <meta property="og:title" content="${esc(m.title)}" />
  <meta property="og:description" content="${esc(m.ogDescription)}" />
  <meta property="og:image" content="${url(ogImage(t))}" />
  <meta property="og:url" content="${url(t.paths.home)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="${esc(m.imageAlt)}" />
  <meta property="og:locale" content="${m.locale}" />
  <meta property="og:site_name" content="MassUp" />
  <meta property="og:type" content="website" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="canonical" href="${url(t.paths.home)}" />
  ${LANGS.map((l) => `<link rel="alternate" hreflang="${TEXTS[l].lang}" href="${url(TEXTS[l].paths.home)}" />`).join('\n  ')}
  <link rel="alternate" hreflang="x-default" href="${url('/')}" />
  <meta name="theme-color" content="#0b1216" />
  <meta name="color-scheme" content="dark" />
  <link rel="icon" type="image/png" href="/img/favicon.png" />
  <link rel="apple-touch-icon" href="/img/apple-touch-icon.png" />
  <link rel="preload" as="image" href="/img/scene.webp?v=2" type="image/webp" />
  <link rel="stylesheet" href="/forge.css" />
  <link rel="stylesheet" href="/styles.css" />
  <link rel="stylesheet" href="/demo.css" />
  <link rel="stylesheet" href="/commands.css" />
  <script src="/site.js" defer></script>
  <script src="/ping.js" defer></script>
  <script src="/demo.js" defer></script>
  <script src="/commands.js" defer></script>
  <script type="application/ld+json">
${structuredData(t)}
  </script>
</head>
<body class="f-backdrop" data-page="home">
  ${WEAPON_SYMBOLS}
  ${header(lang, 'home')}

  <main>
    ${hero(t, lang)}

    ${opinions(t)}

    <section id="${t.anchors.features}" class="demo">
      <div class="container">
        <div class="section-head">
          <h2>${t.demo.title}</h2>
          <p>${t.demo.lead}</p>
        </div>
      </div>
      <div class="container container-wide">
      ${demo(t)}
      </div>
    </section>

    <section class="extras">
      <div class="container">
        <h2>${t.extras.title}</h2>
        <dl>${t.extras.items.map(([name, cmd, text], i) => `<div><dt>${icon(EXTRA_ICONS[i])}${name}<code>${cmd}</code></dt><dd>${text}</dd></div>`).join('')}</dl>
        <a href="${t.paths.commands}">${t.extras.all}</a>
      </div>
    </section>

    <section>
      <div class="container">
        <div class="section-head">
          <h2>${t.zones.title}</h2>
          <p>${t.zones.lead}</p>
        </div>
        <div class="zones">
          ${t.zones.items.map((z) => `<div class="zone zone-${z.zone}"><h3>${z.name}</h3><ul>${z.items.map((c, i) => `<li>${icon(ZONE_ICONS[z.zone][i])}<span>${c}</span></li>`).join('')}</ul></div>`).join('\n          ')}
        </div>
      </div>
    </section>

    <section id="${t.anchors.start}">
      <div class="container">
        <div class="section-head"><h2>${t.steps.title}</h2></div>
        <ol class="steps">
          ${t.steps.items.map(([h, p]) => `<li><h3>${h}</h3><p>${p}</p></li>`).join('\n          ')}
        </ol>
      </div>
    </section>

    ${plans(t, lang)}

    <section id="${t.anchors.faq}">
      <div class="container faq-grid">
        <h2>${t.faq.title}</h2>
        <div class="faq">
          ${t.faq.items.map(([q, a]) => `<details>\n            <summary>${q}</summary>\n            <p>${a}</p>\n          </details>`).join('\n          ')}
        </div>
      </div>
    </section>

    <section class="cta">
      <div class="container">
        <h2>${t.cta.title}</h2>
        <p>${t.cta.text}</p>
        <div class="actions">
          <a class="f-btn" href="${esc(INVITE)}">${t.nav.add}</a>
          <a class="f-ghost" href="${SUPPORT}">${t.nav.supportServer}</a>
        </div>
        <div class="mates" aria-hidden="true">${HORN}${mates(full, [['', ''], [''], [''], ['', '', '']], ' loading="lazy"')}</div>
      </div>
    </section>
  </main>

  ${footer(lang, 'home')}
</body>
</html>
`;
}
