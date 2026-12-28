/**
 * Pestaña "Tickets": ajustes generales, tipos de ticket (con preguntas y reclutamiento), paneles
 * con su botón de publicar y la lista de tickets abiertos. Todo se guarda de una vez; publicar un
 * panel necesita los cambios guardados.
 */
import { useState } from 'react';
import { api } from '../api';
import { featureTier, tierLabel, upgradeWith, type GuildData, type TicketPanel, type TicketQuestion, type TicketsData, type TicketType } from '../types';
import type { Save } from './GuildPanel';
import { t as tl, tServer } from '../i18n';
import { Icon } from './Icon';
import { SwapSelect } from './SwapSelect';

type Editable = Omit<TicketsData, 'open' | 'issues'>;
type Roles = GuildData['discord']['roles'];

// Mismos límites que el bot (src/panel/validation.ts y handlers/ticketHandler.ts).
const MAX_QUESTIONS = 5;
const MAX_RECRUIT_QUESTIONS = 3;

const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const SERVER_OPTIONS: Array<{ value: TicketsData['albionServer']; label: string }> = [
  { value: 'americas', label: 'América' },
  { value: 'europe', label: 'Europa' },
  { value: 'asia', label: 'Asia' },
  { value: 'ask', label: 'Que lo elija el aspirante' },
];

const STYLE_OPTIONS: Array<{ value: TicketType['buttonStyle']; label: string }> = [
  { value: 'primary', label: 'Azul' },
  { value: 'secondary', label: 'Gris' },
  { value: 'success', label: 'Verde' },
  { value: 'danger', label: 'Rojo' },
];

function blankType(recruitment: boolean): TicketType {
  return {
    id: newId('t_'),
    name: recruitment ? tl('Aplicar al gremio') : tl('Soporte'),
    emoji: recruitment ? '⚔️' : '🎫',
    description: recruitment ? tl('Únete a nosotros: te pediremos tu personaje.') : tl('Dudas, problemas o reportes.'),
    buttonStyle: recruitment ? 'success' : 'primary',
    mode: 'channel',
    categoryId: null,
    threadChannelId: null,
    staffRoleIds: [],
    pingStaff: true,
    welcome: recruitment
      ? tl('¡Gracias por aplicar! Abajo tienes la ficha de tu personaje. Un reclutador revisará tu solicitud pronto.')
      : tl('Gracias por escribir. Cuéntanos con detalle y el staff te atenderá pronto.'),
    questions: recruitment
      ? [
          { id: newId('q_'), label: tl('¿Qué contenido te gusta hacer?'), placeholder: tl('ZvZ, gankeo, grupales, recolección…'), style: 'short', required: true },
          { id: newId('q_'), label: tl('¿En qué horario juegas?'), placeholder: tl('Ej.: 20:00–00:00 UTC'), style: 'short', required: false },
        ]
      : [],
    recruitment,
    acceptRoleIds: [],
    removeRoleIds: [],
    setNickname: recruitment,
  };
}

/** Intercambia de sitio dos elementos: los primeros de la lista son los que se usan con el plan actual. */
function swapById<T extends { id: string }>(list: T[], a: string, b: string): T[] {
  const x = list.find((v) => v.id === a);
  const y = list.find((v) => v.id === b);
  return x && y ? list.map((v) => (v.id === a ? y : v.id === b ? x : v)) : list;
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
      <input type="checkbox" style={{ width: 18, height: 18 }} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

/** Varios roles: los elegidos como insignias con ✕ y un desplegable para añadir. */
function RolesPicker({ value, onChange, roles, placeholder }: { value: string[]; onChange: (v: string[]) => void; roles: Roles; placeholder: string }) {
  const byId = new Map(roles.map((r) => [r.id, r]));
  return (
    <div className="stack" style={{ gap: 6 }}>
      {value.length > 0 && (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {value.map((id) => (
            <span key={id} className="badge">
              @{byId.get(id)?.name ?? tl('rol borrado')}{' '}
              <button className="btn-ghost btn-sm" style={{ padding: '0 4px' }} onClick={() => onChange(value.filter((v) => v !== id))} aria-label={tl('Quitar')}>
                <Icon name="close" size={14} />
              </button>
            </span>
          ))}
        </div>
      )}
      {value.length < 10 && (
        <select value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
          <option value="">{placeholder}</option>
          {roles.filter((r) => !value.includes(r.id)).map((r) => (
            <option key={r.id} value={r.id}>@{r.name}</option>
          ))}
        </select>
      )}
    </div>
  );
}

function QuestionsEditor({ questions, max, onChange }: { questions: TicketQuestion[]; max: number; onChange: (q: TicketQuestion[]) => void }) {
  const set = (i: number, patch: Partial<TicketQuestion>) => onChange(questions.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  return (
    <div className="stack">
      {questions.map((q, i) => (
        <div key={q.id} className="list-item" style={{ flexWrap: 'wrap', gap: 8 }}>
          <input style={{ flex: 2, minWidth: 180 }} value={q.label} maxLength={45} placeholder={tl('Pregunta')} onChange={(e) => set(i, { label: e.target.value })} />
          <input style={{ flex: 2, minWidth: 180 }} value={q.placeholder} maxLength={100} placeholder={tl('Ejemplo de respuesta (opcional)')} onChange={(e) => set(i, { placeholder: e.target.value })} />
          <select style={{ width: 'auto', minWidth: 130 }} value={q.style} onChange={(e) => set(i, { style: e.target.value as TicketQuestion['style'] })}>
            <option value="short">{tl('Respuesta corta')}</option>
            <option value="paragraph">{tl('Párrafo')}</option>
          </select>
          <Check checked={q.required} onChange={(v) => set(i, { required: v })}>{tl('Obligatoria')}</Check>
          <button className="btn-icon btn-danger" onClick={() => onChange(questions.filter((_, j) => j !== i))} aria-label={tl('Borrar pregunta')}><Icon name="trash" size={16} /></button>
        </div>
      ))}
      <div className="row">
        <button
          className="btn-sm"
          disabled={questions.length >= max}
          onClick={() => onChange([...questions, { id: newId('q_'), label: '', placeholder: '', style: 'short', required: true }])}
        >
          {tl('+ Pregunta')}
        </button>
        <span className="muted small">{tl('{n} de {max}. Discord admite 5 campos por formulario.', { n: questions.length, max })}</span>
      </div>
    </div>
  );
}

function TypeEditor({ t, data, onChange, onDelete }: { t: TicketType; data: GuildData; onChange: (t: TicketType) => void; onDelete: () => void }) {
  const set = <K extends keyof TicketType>(k: K, v: TicketType[K]) => onChange({ ...t, [k]: v });
  const { roles, channels, categories } = data.discord;
  const maxQ = t.recruitment ? MAX_RECRUIT_QUESTIONS : MAX_QUESTIONS;
  return (
    <div className="stack">
      <div className="grid-2">
        <label className="field">
          {tl('Nombre del botón')}
          <input value={t.name} maxLength={40} onChange={(e) => set('name', e.target.value)} />
        </label>
        <div className="row" style={{ gap: 8 }}>
          <label className="field" style={{ width: 90 }}>
            Emoji
            <input value={t.emoji} maxLength={64} onChange={(e) => set('emoji', e.target.value)} />
          </label>
          <label className="field" style={{ flex: 1 }}>
            {tl('Color del botón')}
            <select value={t.buttonStyle} onChange={(e) => set('buttonStyle', e.target.value as TicketType['buttonStyle'])}>
              {STYLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{tl(o.label)}</option>)}
            </select>
          </label>
        </div>
        <label className="field">
          {tl('Descripción en el panel')}
          <input value={t.description} maxLength={100} onChange={(e) => set('description', e.target.value)} />
        </label>
        <label className="field">
          {tl('Dónde se abre')}
          <select value={t.mode} onChange={(e) => set('mode', e.target.value as TicketType['mode'])}>
            <option value="channel">{tl('Canal privado')}</option>
            <option value="thread">{tl('Hilo privado')}</option>
          </select>
        </label>
        {t.mode === 'channel' ? (
          <label className="field">
            {tl('Categoría de los canales')}
            <select value={t.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value || null)}>
              <option value="">{tl('La del canal del panel')}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        ) : (
          <label className="field">
            {tl('Canal donde se crean los hilos')}
            <select value={t.threadChannelId ?? ''} onChange={(e) => set('threadChannelId', e.target.value || null)}>
              <option value="">{tl('El canal del panel')}</option>
              {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
            </select>
          </label>
        )}
        <div className="field">
          {tl('Roles de staff (ven y gestionan el ticket)')}
          <RolesPicker value={t.staffRoleIds} onChange={(v) => set('staffRoleIds', v)} roles={roles} placeholder={tl('Añadir rol de staff…')} />
        </div>
      </div>
      <Check checked={t.pingStaff || t.mode === 'thread'} onChange={(v) => set('pingStaff', v)}>
        {tl('Mencionar al staff al abrir')}{t.mode === 'thread' ? tl(' (obligatorio en hilos: es lo que los añade al hilo)') : ''}
      </Check>
      <label className="field">
        {tl('Mensaje de bienvenida')}
        <textarea rows={3} value={t.welcome} maxLength={1500} onChange={(e) => set('welcome', e.target.value)} />
      </label>

      <div className="card stack" style={{ margin: 0 }}>
        <Check
          checked={t.recruitment}
          onChange={(v) => onChange({ ...t, recruitment: v, questions: v ? t.questions.slice(0, MAX_RECRUIT_QUESTIONS) : t.questions })}
        >
          <span dangerouslySetInnerHTML={{ __html: tl('<b>Ticket de reclutamiento</b>: pide el personaje de Albion y publica su ficha (PvP, PvE, recolección, gremios)') }} />
        </Check>
        {t.recruitment && (
          <div className="grid-2">
            <div className="field">
              {tl('Roles que se dan al aceptar')}
              <RolesPicker value={t.acceptRoleIds} onChange={(v) => set('acceptRoleIds', v)} roles={roles} placeholder={tl('Añadir rol…')} />
            </div>
            <div className="field">
              {tl('Roles que se quitan al aceptar')}
              <RolesPicker value={t.removeRoleIds} onChange={(v) => set('removeRoleIds', v)} roles={roles} placeholder={tl('Añadir rol (p. ej. Invitado)…')} />
            </div>
            <Check checked={t.setNickname} onChange={(v) => set('setNickname', v)}>{tl('Poner el nombre del personaje como apodo')}</Check>
          </div>
        )}
      </div>

      <h3 style={{ margin: 0 }}>{tl('Preguntas del formulario')}</h3>
      {t.recruitment && <p className="muted small" style={{ margin: 0 }}>{tl('El nombre del personaje (y el servidor, si lo elige el aspirante) se piden siempre.')}</p>}
      <QuestionsEditor questions={t.questions} max={maxQ} onChange={(q) => set('questions', q)} />

      <div className="row">
        <span className="spacer" />
        <button className="btn-danger btn-sm" onClick={onDelete}>{tl('Borrar tipo')}</button>
      </div>
    </div>
  );
}

/** Botón como se verá en Discord, con su color. */
function ButtonPreview({ t }: { t: TicketType }) {
  return (
    <span className={`tk-btn tk-btn-${t.buttonStyle}`}>
      {t.emoji} {t.name || tl('Sin nombre')}
    </span>
  );
}

function PanelEditor({ p, types, data, dirty, onChange, onDelete, onPublish }: {
  p: TicketPanel;
  types: TicketType[];
  data: GuildData;
  dirty: boolean;
  onChange: (p: TicketPanel) => void;
  onDelete: () => void;
  onPublish: () => void;
}) {
  const set = <K extends keyof TicketPanel>(k: K, v: TicketPanel[K]) => onChange({ ...p, [k]: v });
  const saved = data.tickets.panels.some((x) => x.id === p.id);
  const channel = data.discord.channels.find((c) => c.id === p.channelId);
  const status = !saved || dirty ? { cls: 'pending', text: tl('Cambios sin guardar') } : p.url ? { cls: 'ok', text: tl('Publicado') } : { cls: 'off', text: tl('Sin publicar') };
  const shown = types.filter((t) => p.typeIds.includes(t.id));
  return (
    <div className="tk-panel">
      <div className="tk-panel-form stack">
        <div className="row" style={{ gap: 8 }}>
          <strong>{channel ? `#${channel.name}` : tl('Panel sin canal')}</strong>
          <span className={`tk-state tk-state-${status.cls}`}>{status.text}</span>
        </div>
        <div className="grid-2">
          <label className="field">
            {tl('Canal')}
            <select value={p.channelId} onChange={(e) => set('channelId', e.target.value)}>
              <option value="">{tl('Elige un canal…')}</option>
              {data.discord.channels.map((c) => (
                <option key={c.id} value={c.id}>#{c.name}{c.botCanSend ? '' : tl(' (el bot no puede escribir)')}</option>
              ))}
            </select>
          </label>
          <label className="field">
            {tl('Título')}
            <input value={p.title} maxLength={100} onChange={(e) => set('title', e.target.value)} />
          </label>
        </div>
        <label className="field">
          {tl('Texto')}
          <textarea rows={2} value={p.description} maxLength={1500} onChange={(e) => set('description', e.target.value)} />
        </label>
        <div className="field">
          {tl('Botones del panel')}
          <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
            {types.map((t) => (
              <Check
                key={t.id}
                checked={p.typeIds.includes(t.id)}
                onChange={(v) => set('typeIds', v ? [...p.typeIds, t.id] : p.typeIds.filter((id) => id !== t.id))}
              >
                {t.emoji} {t.name || tl('Sin nombre')}
              </Check>
            ))}
            {types.length === 0 && <span className="muted">{tl('Crea antes un tipo de ticket.')}</span>}
          </div>
        </div>
        <div className="row">
          <button className="btn-primary btn-sm" disabled={dirty || !saved || !p.channelId} onClick={onPublish} title={dirty ? tl('Guarda los cambios antes de publicar') : undefined}>
            {p.url ? tl('Actualizar en Discord') : tl('Publicar en Discord')}
          </button>
          {p.url && <a className="btn btn-sm btn-ghost" href={p.url} target="_blank" rel="noreferrer">{tl('Ver mensaje')}</a>}
          <span className="spacer" />
          <button className="btn-sm btn-ghost pg-cancel" onClick={onDelete}>{tl('Borrar panel')}</button>
        </div>
      </div>
      <div className="tk-preview" aria-label={tl('Vista previa en Discord')}>
        <div className="muted small" style={{ marginBottom: 6 }}>{tl('Vista previa')}</div>
        <div className="tk-embed">
          <strong>{p.title || tl('Sin título')}</strong>
          <div className="small tk-embed-text">{p.description}</div>
        </div>
        <div className="tk-buttons">
          {shown.length ? shown.map((t) => <ButtonPreview key={t.id} t={t} />) : <span className="muted small">{tl('Sin botones')}</span>}
        </div>
      </div>
    </div>
  );
}

/** "hace 25 min", "hace 3 h", "hace 2 días". */
function ago(ms: number): string {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (min < 60) return tl('hace {n} min', { n: min });
  const h = Math.round(min / 60);
  if (h < 48) return tl('hace {n} h', { n: h });
  return tl('hace {n} días', { n: Math.round(h / 24) });
}

function Kpi({ value, label, hint, tone }: { value: number | string; label: string; hint: string; tone?: 'gold' }) {
  return (
    <div className={`kpi${tone ? ` kpi-${tone}` : ''}`}>
      <div className="kpi-value">{value}</div>
      <div className="kpi-label">{label}</div>
      <div className="muted small">{hint}</div>
    </div>
  );
}

/** Pestaña de tickets. */
export function TicketsTab({ data, save }: { data: GuildData; save: Save }) {
  const initial = (): Editable => {
    const { open: _o, issues: _i, ...rest } = data.tickets;
    void _o;
    void _i;
    return { ...rest, panels: rest.panels.map(({ url: _u, ...p }) => (void _u, p)) };
  };
  const [s, setS] = useState<Editable>(initial);
  const [openType, setOpenType] = useState<string | null>(null);
  const dirty = JSON.stringify(s) !== JSON.stringify(initial());
  const limits = data.plan.limits;
  const moreTypes = upgradeWith(data.plan, (l) => l.maxTicketTypes > limits.maxTicketTypes);

  const setType = (id: string, t: TicketType) => setS((prev) => ({ ...prev, types: prev.types.map((x) => (x.id === id ? t : x)) }));
  const setPanel = (id: string, p: TicketPanel) => setS((prev) => ({ ...prev, panels: prev.panels.map((x) => (x.id === id ? p : x)) }));

  const addType = (recruitment: boolean) => {
    const t = blankType(recruitment);
    setS((prev) => ({ ...prev, types: [...prev.types, t] }));
    setOpenType(t.id);
  };

  const removeType = (id: string) =>
    setS((prev) => ({
      ...prev,
      types: prev.types.filter((x) => x.id !== id),
      panels: prev.panels.map((p) => ({ ...p, typeIds: p.typeIds.filter((x) => x !== id) })),
    }));

  const submit = async () => {
    if (await save(() => api.saveTickets(data.guild.id, s), tl('Tickets guardados'))) setOpenType(null);
  };

  // Tras guardar, data cambia: el estado local se rehace con lo que devolvió el servidor.
  const [seen, setSeen] = useState(data);
  if (seen !== data) {
    setSeen(data);
    setS(initial());
  }

  const open = [...data.tickets.open].sort((a, b) => Number(a.claimed) - Number(b.claimed) || a.createdAt - b.createdAt);
  const unclaimed = open.filter((o) => !o.claimed).length;
  const published = data.tickets.panels.filter((p) => p.url).length;
  const usableTypes = s.types.slice(0, limits.maxTicketTypes);
  const usablePanels = s.panels.slice(0, limits.maxTicketPanels);
  const over = s.types.length > usableTypes.length || s.panels.length > usablePanels.length;
  const panelName = (p: { title: string; channelId: string }) => {
    const ch = data.discord.channels.find((c) => c.id === p.channelId);
    return `${p.title || tl('Sin título')}${ch ? ` · #${ch.name}` : ''}`;
  };
  const typeOf = (name: string) => s.types.find((t) => t.name === name);

  return (
    <div className="stack">
      {data.tickets.issues.length > 0 && (
        <div className="notice stack" style={{ gap: 4 }}>
          <b>{tl('Revisa los permisos del bot')}</b>
          {data.tickets.issues.map((i) => (
            // Los avisos vienen con **negrita** de Discord: las partes impares van en negrita.
            <span key={i}>{tServer(i).split('**').map((part, n) => (n % 2 ? <b key={n}>{part}</b> : part))}</span>
          ))}
          <span className="muted small">{tl('Si el bot entró antes de que existieran los tickets, vuelve a invitarlo desde el panel o da esos permisos a su rol.')}</span>
        </div>
      )}

      {over && (
        <p className="notice row" style={{ margin: 0 }}>
          {tl('Tienes más tipos o paneles de los que permite tu plan ({types} tipos, {panels} paneles). Los bloqueados no se pierden, pero no abren tickets nuevos. Elige cuáles usar con «Usar en lugar de…», guarda y pulsa «Actualizar en Discord».', { types: limits.maxTicketTypes, panels: limits.maxTicketPanels })}
          <span className="spacer" />
          <a className="btn btn-sm" href={`#/g/${data.guild.id}/plan`}>{tl('Ver planes')}</a>
        </p>
      )}

      <div className="kpis">
        <Kpi value={open.length} label={tl('Abiertos')} hint={tl('tickets en curso')} />
        <Kpi value={unclaimed} label={tl('Sin atender')} hint={unclaimed ? tl('nadie del staff los ha tomado') : tl('todo atendido')} tone={unclaimed ? 'gold' : undefined} />
        <Kpi value={`${s.types.length}/${limits.maxTicketTypes}`} label={tl('Tipos')} hint={tl('botones disponibles')} />
        <Kpi value={`${published}/${data.tickets.panels.length}`} label={tl('Paneles')} hint={tl('publicados en Discord')} />
      </div>

      <div className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 style={{ margin: 0 }}>{tl('Tickets abiertos')}</h2>
          <span className="muted small">{open.length ? tl('Primero los que nadie atiende') : ''}</span>
        </div>
        {open.length === 0 ? (
          <div className="pt-empty">
            <Icon name="inbox" size={28} />
            <strong>{tl('No hay tickets abiertos')}</strong>
            <span className="muted small">{tl('Cuando alguien pulse un botón de tus paneles, aparecerá aquí.')}</span>
          </div>
        ) : (
          <div className="tk-open">
            {open.map((o) => (
              <div key={o.id} className={`tk-open-row${o.claimed ? '' : ' unclaimed'}`}>
                <span className="tk-open-emoji">{typeOf(o.typeName)?.emoji ?? '🎫'}</span>
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <strong className="pt-ellipsis">{o.userName}</strong>
                    <span className="muted small">#{o.number}</span>
                  </div>
                  <div className="muted small pt-ellipsis">
                    {o.typeName}
                    {o.character && ` · ${o.character}`} · {ago(o.createdAt)}
                  </div>
                </div>
                <span className={`tk-state tk-state-${o.claimed ? 'ok' : 'pending'}`}>{o.claimed ? tl('Atendido') : tl('Sin atender')}</span>
                <a className="btn btn-sm" href={o.url} target="_blank" rel="noreferrer">{tl('Abrir')}</a>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 style={{ margin: 0 }}>
            <span className="tk-step">1</span> {tl('Tipos de ticket')}
          </h2>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn-sm" disabled={s.types.length >= limits.maxTicketTypes} onClick={() => addType(true)}>{tl('+ Reclutamiento')}</button>
            <button className="btn-sm" disabled={s.types.length >= limits.maxTicketTypes} onClick={() => addType(false)}>{tl('+ Otro tipo')}</button>
          </div>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          {tl('Cada tipo es un botón: qué formulario pide, quién lo atiende y dónde se abre. {n} de {max}.', { n: s.types.length, max: limits.maxTicketTypes })}
          {s.types.length >= limits.maxTicketTypes && moreTypes && tl(' Con {plan}: {types} tipos de ticket y {panels} paneles.', { plan: tierLabel(moreTypes), types: data.plan.allLimits[moreTypes].maxTicketTypes, panels: data.plan.allLimits[moreTypes].maxTicketPanels })}
        </p>
        {s.types.length === 0 && <p className="muted">{tl('Aún no hay tipos. Empieza por uno de reclutamiento.')}</p>}
        <div className="stack" style={{ gap: 8 }}>
          {s.types.slice(usableTypes.length).map((t) => (
            <div key={t.id} className="tk-type tk-locked" style={{ order: 1 }}>
              <ButtonPreview t={t} />
              <span className="tk-state tk-state-pending">{tl('Bloqueado')}</span>
              <span className="spacer" />
              <SwapSelect
                options={usableTypes.map((x) => ({ id: x.id, label: `${x.emoji} ${x.name || tl('Sin nombre')}` }))}
                onPick={(id) => setS((prev) => ({ ...prev, types: swapById(prev.types, t.id, id) }))}
              />
              <button className="btn-sm btn-ghost btn-danger" onClick={() => removeType(t.id)}>{tl('Borrar tipo')}</button>
            </div>
          ))}
          {usableTypes.map((t) => (
            <div key={t.id} className={`tk-type${openType === t.id ? ' open' : ''}`}>
              <button className="tk-type-head" onClick={() => setOpenType(openType === t.id ? null : t.id)} aria-expanded={openType === t.id}>
                <ButtonPreview t={t} />
                <span className="muted small tk-type-meta">
                  {t.recruitment && <span className="tk-state tk-state-gold">{tl('Reclutamiento')}</span>}
                  {t.mode === 'channel' ? tl('Canal privado') : tl('Hilo privado')} · {t.questions.length === 1 ? tl('1 pregunta') : tl('{n} preguntas', { n: t.questions.length })} ·{' '}
                  {t.staffRoleIds.length ? (t.staffRoleIds.length === 1 ? tl('1 rol de staff') : tl('{n} roles de staff', { n: t.staffRoleIds.length })) : tl('sin staff')}
                </span>
                <span className="muted">{openType === t.id ? '▲' : '▼'}</span>
              </button>
              {openType === t.id && (
                <div className="tk-type-body">
                  <TypeEditor
                    t={t}
                    data={data}
                    onChange={(nt) => setType(t.id, nt)}
                    onDelete={() => removeType(t.id)}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 style={{ margin: 0 }}>
            <span className="tk-step">2</span> {tl('Paneles')}
          </h2>
          <button
            className="btn-sm"
            disabled={s.panels.length >= limits.maxTicketPanels || s.types.length === 0}
            onClick={() =>
              setS((prev) => ({
                ...prev,
                panels: [...prev.panels, { id: newId('p_'), channelId: '', title: 'Tickets', description: tl('Pulsa un botón para abrir un ticket.'), typeIds: prev.types.slice(0, limits.maxTicketTypes).map((t) => t.id) }],
              }))
            }
          >
            {tl('+ Panel')}
          </button>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          {tl('El panel es el mensaje con los botones. Guarda los cambios y pulsa «Publicar en Discord». {n} de {max}.', { n: s.panels.length, max: limits.maxTicketPanels })}
        </p>
        {s.panels.length === 0 && <p className="muted">{tl('Aún no hay paneles.')}</p>}
        {usablePanels.map((p) => (
          <PanelEditor
            key={p.id}
            p={{ ...p, url: data.tickets.panels.find((x) => x.id === p.id && x.channelId === p.channelId)?.url ?? null }}
            types={usableTypes}
            data={data}
            dirty={dirty}
            onChange={({ url: _u, ...np }) => (void _u, setPanel(p.id, np))}
            onDelete={() => setS((prev) => ({ ...prev, panels: prev.panels.filter((x) => x.id !== p.id) }))}
            onPublish={() => void save(() => api.publishTicketPanel(data.guild.id, p.id), tl('Panel publicado'))}
          />
        ))}
        {s.panels.slice(usablePanels.length).map((p) => (
          <div key={p.id} className="tk-type tk-locked">
            <strong>{panelName(p)}</strong>
            <span className="tk-state tk-state-pending">{tl('Bloqueado')}</span>
            <span className="spacer" />
            <SwapSelect
              options={usablePanels.map((x) => ({ id: x.id, label: panelName(x) }))}
              onPick={(id) => setS((prev) => ({ ...prev, panels: swapById(prev.panels, p.id, id) }))}
            />
            <button className="btn-sm btn-ghost btn-danger" onClick={() => setS((prev) => ({ ...prev, panels: prev.panels.filter((x) => x.id !== p.id) }))}>{tl('Borrar panel')}</button>
          </div>
        ))}
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0 }}>
          <span className="tk-step">3</span> {tl('General')}
        </h2>
        <div className="grid-2">
          <label className="field">
            {tl('Canal de registro (aperturas, cierres y transcripciones)')}
            <select value={s.logChannelId ?? ''} onChange={(e) => setS({ ...s, logChannelId: e.target.value || null })}>
              <option value="">{tl('Sin registro')}</option>
              {data.discord.channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
            </select>
          </label>
          <label className="field">
            {tl('Servidor de Albion del gremio')}
            <select value={s.albionServer} onChange={(e) => setS({ ...s, albionServer: e.target.value as TicketsData['albionServer'] })}>
              {SERVER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{tl(o.label)}</option>)}
            </select>
          </label>
        </div>
        <Check checked={s.dmUser} onChange={(v) => setS({ ...s, dmUser: v })}>{tl('Avisar al autor por mensaje privado al cerrar, aceptar o rechazar')}</Check>
        <p className="muted small" style={{ margin: 0 }}>
          {limits.htmlTranscripts ? tl('Transcripción en HTML con formato.') : tl('Transcripción en texto plano ({plan}: HTML con formato).', { plan: featureTier('htmlTranscripts') })}{' '}
          {limits.albionGuildHistory ? tl('Ficha de Albion con gremios anteriores.') : tl('Ficha de Albion sin gremios anteriores ({plan}).', { plan: featureTier('albionGuildHistory') })}
        </p>
      </div>

      {dirty && (
        <div className="savebar" role="status">
          <span>{tl('Tienes cambios sin guardar')}</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" onClick={() => setS(initial())}>{tl('Descartar')}</button>
          <button className="btn-primary btn-sm" onClick={() => void submit()}>{tl('Guardar cambios')}</button>
        </div>
      )}
    </div>
  );
}
