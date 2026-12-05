/**
 * Pestaña "Contenidos y builds": lista de plantillas de contenido y su editor (datos por defecto,
 * compo de roles, builds y swaps). Lo que se está editando se guarda como borrador en el
 * navegador para no perderlo si caduca la sesión.
 */
import { useEffect, useState } from 'react';
import { api } from '../api';
import { BUILD_SLOTS, iconUrl, MAX_SWAPS_PER_ROLE, type BuildSwap, type Content, type GuildData, type Role, type SharedCompo } from '../types';
import { useToast } from './Toast';
import type { Save } from './GuildPanel';
import { BuildEditor } from './BuildEditor';
import { useCatalog } from './ItemPicker';
import { ago, clearDraft, readDraft, setReopen, takeReopen, writeDraft, type ContentDraft } from '../drafts';

const COMMON_EMOJIS = ['🛡️', '⚔️', '⛓️', '💚', '✨', '🌿', '🍃', '🔮', '⚡', '🗡️', '🔥', '💥', '🏹', '❄️', '👁️', '🔍', '⛏️', '🐎', '💰', '🚩'];

// Tamaño de la party: el fijo si lo hay; si no, la suma de cupos (null si algún rol no tiene límite).
const partyOf = (c: Content): number | null =>
  c.partySize ? c.partySize : c.roles.some((r) => r.maxSlots === 0) ? null : c.roles.reduce((a, r) => a + r.maxSlots, 0);

const blankRole = (): Role => ({ name: '', weapons: '', emoji: '⚔️', maxSlots: 1, description: '', build: {}, swaps: [] });
const blankContent = (): Content => ({
  id: '',
  name: '',
  emoji: '🔥',
  subtitle: 'OBJETIVO DEL GREMIO',
  accentColor: '#D4AF37',
  defaultGearTier: 'Equivalente T8',
  defaultMount: 'Garrapresta',
  defaultZone: 'Escondite (HO)',
  createVoice: true,
  createThread: true,
  roles: [
    { ...blankRole(), name: 'Tanque', emoji: '🛡️' },
    { ...blankRole(), name: 'Sanador', emoji: '💚' },
    { ...blankRole(), name: 'Daño', emoji: '🗡️', maxSlots: 3 },
  ],
});

// Copia de un contenido como contenido nuevo: misma compo y builds, sin ids.
const duplicateContent = (c: Content): Content => {
  const copy = structuredClone(c);
  const suffix = ' (copia)';
  return {
    ...copy,
    id: '',
    name: `${copy.name.slice(0, 60 - suffix.length)}${suffix}`,
    roles: copy.roles.map(({ id: _id, ...r }) => r),
  };
};

const SWAP_SUGGESTIONS = ['Boss', 'Clear', 'Falce'];

// Swaps de un rol: cada uno con nombre y solo los huecos que cambian respecto a la build.
function SwapsEditor({ role, onChange }: { role: Role; onChange: (swaps: BuildSwap[]) => void }) {
  const swaps = role.swaps ?? [];
  const setSwap = (i: number, patch: Partial<BuildSwap>) => onChange(swaps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const add = () => {
    const used = new Set(swaps.map((s) => s.label.toLowerCase()));
    const label = SWAP_SUGGESTIONS.find((l) => !used.has(l.toLowerCase())) ?? `Swap ${swaps.length + 1}`;
    onChange([...swaps, { label, build: {} }]);
  };

  return (
    <div className="swaps">
      {swaps.map((s, i) => (
        <div key={i} className="swap">
          <div className="row" style={{ gap: 8 }}>
            <span className="badge">🔄 Swap</span>
            <input
              className="swap-name"
              value={s.label}
              maxLength={20}
              onChange={(e) => setSwap(i, { label: e.target.value })}
              placeholder="Boss, Falce 3…"
              aria-label="Nombre del swap"
            />
            <span className="muted small">Elige solo lo que cambia; lo demás se queda como en la build.</span>
            <span className="spacer" />
            <button className="btn-icon btn-danger" title="Quitar swap" onClick={() => onChange(swaps.filter((_, j) => j !== i))}>✕</button>
          </div>
          <BuildEditor build={s.build} base={role.build} onChange={(build) => setSwap(i, { build })} />
        </div>
      ))}
      {swaps.length < MAX_SWAPS_PER_ROLE && (
        <div>
          <button className="btn-sm btn-ghost" onClick={add}>
            + Añadir swap {swaps.length === 0 ? '(p. ej. para el boss)' : ''}
          </button>
        </div>
      )}
    </div>
  );
}

/** Lista de contenidos y editor del que se haya abierto. */
export function ContentsTab({ data, save }: { data: GuildData; save: Save }) {
  // Si se estaba editando algo antes de iniciar sesión o recargar, se vuelve a abrir.
  const [editing, setEditing] = useState<Content | null>(() => {
    const reopen = takeReopen(data.guild.id);
    if (reopen === null) return null;
    if (reopen === '') return blankContent();
    const found = data.contents.find((c) => c.id === reopen);
    return found ? structuredClone(found) : null;
  });
  const atLimit = data.contents.length >= data.plan.limits.maxContentTypes;
  const [shared, setShared] = useState<{ id: string; code: string; copied: boolean } | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const toast = useToast();

  if (editing) {
    return (
      <ContentEditor
        key={editing.id || `nuevo-${editing.name}`}
        data={data}
        initial={editing}
        save={save}
        onDone={() => setEditing(null)}
        onDuplicate={atLimit ? undefined : (c) => setEditing(duplicateContent(c))}
      />
    );
  }

  const builds = (c: Content) => c.roles.filter((r) => Object.keys(r.build).length > 0).length;
  const newDraft = readDraft(data.guild.id, '');
  // Copia al portapapeles; algunos navegadores lo bloquean y entonces queda el botón Copiar.
  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast('Código copiado');
      return true;
    } catch {
      toast('No se pudo copiar solo: selecciona el código y cópialo', true);
      return false;
    }
  };
  const share = async (c: Content) => {
    setSharing(c.id);
    try {
      const { code } = await api.shareContent(data.guild.id, c.id);
      let copied = false;
      try {
        await navigator.clipboard.writeText(code);
        copied = true;
      } catch {
        /* sin permiso de portapapeles: se muestra el código para copiarlo a mano */
      }
      setShared({ id: c.id, code, copied });
      toast(`✅ Código de «${c.name}» generado${copied ? ' y copiado' : ''}: ${code}`);
    } catch (e) {
      toast(`No se pudo generar el código: ${(e as Error).message}`, true);
    } finally {
      setSharing(null);
    }
  };

  const closeMenu = () => setMenu(null);

  return (
    <div className="stack">
      <div className="cl-head">
        <div>
          <strong>{data.contents.length}</strong>
          <span className="muted"> de {data.plan.limits.maxContentTypes} contenidos</span>
          <div className="cl-meter"><div style={{ width: `${Math.min(100, (data.contents.length / data.plan.limits.maxContentTypes) * 100)}%` }} /></div>
        </div>
        <span className="spacer" />
        <button className="btn-sm" onClick={() => setImporting(!importing)}>📥 Importar código</button>
        <button className="btn-primary btn-sm" disabled={atLimit} onClick={() => setEditing(blankContent())}>+ Nuevo contenido</button>
      </div>
      {importing && <ImportCompo data={data} save={save} atLimit={atLimit} onDone={() => setImporting(false)} />}
      {newDraft && !atLimit && (
        <p className="notice row" style={{ margin: 0 }}>
          ✏️ Tienes un contenido nuevo sin guardar{newDraft.content.name ? ` («${newDraft.content.name}»)` : ''}, {ago(newDraft.savedAt)}.
          <span className="spacer" />
          <button className="btn-sm" onClick={() => setEditing(blankContent())}>Retomar</button>
        </p>
      )}
      {menu && <div className="cl-menu-backdrop" onClick={closeMenu} />}
      <div className="cl-grid">
        {data.contents.map((c) => {
          const slots = partyOf(c);
          const done = builds(c);
          const open = () => setEditing(structuredClone(c));
          return (
            <article key={c.id} className="cl-card" style={{ ['--brand' as string]: c.accentColor }}>
              <button className="cl-main" onClick={open} title="Editar compo y builds">
                <div className="cl-banner">
                  <span className="cl-emoji">{c.emoji}</span>
                  <div style={{ minWidth: 0 }}>
                    <div className="cl-name">{c.name}</div>
                    <div className="cl-sub">{c.subtitle}</div>
                  </div>
                </div>
                <div className="cl-body">
                  <div className="cl-roles" aria-label="Roles">
                    {c.roles.slice(0, 10).map((r, i) => (
                      <span key={r.id ?? i} className="cl-role" title={r.name}>
                        {r.emoji}
                        <small>{r.maxSlots === 0 ? '∞' : r.maxSlots}</small>
                      </span>
                    ))}
                    {c.roles.length > 10 && <span className="muted small">+{c.roles.length - 10}</span>}
                  </div>
                  <div className="cl-meta">
                    <span>👥 {slots ? `Party de ${slots}` : 'Sin límite'}</span>
                    <span className={done === c.roles.length ? 'cl-ok' : ''}>🧩 {done}/{c.roles.length} builds</span>
                    {readDraft(data.guild.id, c.id) && <span className="tk-state tk-state-pending">✏️ Sin guardar</span>}
                  </div>
                </div>
              </button>
              <div className="cl-actions">
                <button className="btn-sm btn-ghost" onClick={open}>✏️ Editar</button>
                <span className="spacer" />
                <div className="cl-menu-wrap">
                  <button className="btn-sm btn-ghost" aria-haspopup="menu" aria-expanded={menu === c.id} aria-label="Más opciones" onClick={() => setMenu(menu === c.id ? null : c.id)}>
                    ⋯
                  </button>
                  {menu === c.id && (
                    <div className="cl-menu" role="menu">
                      <button role="menuitem" disabled={sharing === c.id} onClick={() => { closeMenu(); void share(c); }}>
                        🔗 <span><strong>Compartir con código</strong><small>Para otros servidores</small></span>
                      </button>
                      <button role="menuitem" disabled={atLimit} onClick={() => { closeMenu(); setEditing(duplicateContent(c)); }}>
                        ⧉ <span><strong>Duplicar</strong><small>{atLimit ? 'Llegaste al límite del plan' : 'Misma compo y builds'}</small></span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
              {shared?.id === c.id && (
                <div className="cl-share">
                  <div className="row" style={{ gap: 8 }}>
                    <span className="small">✅ {shared.copied ? 'Copiado' : 'Código'}:</span>
                    <code>{shared.code}</code>
                    <span className="spacer" />
                    <button className="btn-sm" onClick={() => void copy(shared.code)}>Copiar</button>
                    <button className="btn-sm btn-ghost" onClick={() => setShared(null)} aria-label="Cerrar">✕</button>
                  </div>
                  <span className="muted small">Se importa con <code>/compo importar</code> o en «Importar código».</span>
                </div>
              )}
            </article>
          );
        })}
        {!atLimit && (
          <button className="cl-new" onClick={() => setEditing(blankContent())}>
            <span>＋</span>
            Nuevo contenido
          </button>
        )}
      </div>
      <div className="row">
        <button
          className="btn-ghost btn-sm"
          onClick={() =>
            window.confirm('Esto vuelve a las plantillas por defecto y borra tus contenidos personalizados y sus builds. ¿Seguro?') &&
            void save(() => api.resetContents(data.guild.id), 'Plantillas restablecidas')
          }
        >
          Restablecer plantillas por defecto
        </button>
      </div>
    </div>
  );
}

/** Importar una compo con código: vista previa y elegir si se crea un contenido nuevo o se sustituye uno. */
function ImportCompo({ data, save, atLimit, onDone }: { data: GuildData; save: Save; atLimit: boolean; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<SharedCompo | null>(null);
  const [replaceId, setReplaceId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const look = async () => {
    setBusy(true);
    try {
      setPreview(await api.sharedCompo(code));
    } catch (e) {
      setPreview(null);
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const doImport = async () => {
    if (!preview) return;
    if (replaceId && !window.confirm('Se sustituirán los roles y las builds de ese contenido. ¿Seguro?')) return;
    setBusy(true);
    const ok = await save(() => api.importCompo(data.guild.id, preview.code, replaceId || null), replaceId ? 'Contenido sustituido' : 'Compo importada');
    setBusy(false);
    if (ok) onDone();
  };

  const withBuild = preview ? preview.content.roles.filter((r) => Object.keys(r.build).length > 0).length : 0;
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>📥 Importar una compo con código</h3>
      <div className="row">
        <input
          value={code}
          placeholder="MU-XXXX-XXXX"
          maxLength={20}
          style={{ maxWidth: 220, fontFamily: 'monospace', textTransform: 'uppercase' }}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && code.trim().length >= 8 && !busy && void look()}
        />
        <button className="btn-sm" disabled={code.trim().length < 8 || busy} onClick={() => void look()}>Ver</button>
      </div>
      {preview && (
        <>
          <div>
            <strong>{preview.content.emoji} {preview.content.name}</strong>
            <span className="muted small"> · compartida por {preview.fromGuild} · {preview.content.roles.length} roles · {withBuild} con build</span>
            <div className="muted small" style={{ marginTop: 4 }}>
              {preview.content.roles.map((r) => `${r.emoji} ${r.name}${r.maxSlots ? ` ×${r.maxSlots}` : ''}`).join(' · ')}
            </div>
          </div>
          <div className="row">
            <select value={replaceId} onChange={(e) => setReplaceId(e.target.value)} style={{ maxWidth: 320 }}>
              <option value="" disabled={atLimit}>Crear un contenido nuevo{atLimit ? ' (llegaste al límite)' : ''}</option>
              {data.contents.map((c) => (
                <option key={c.id} value={c.id}>Sustituir {c.emoji} {c.name}</option>
              ))}
            </select>
            <button className="btn-primary" disabled={busy || (!replaceId && atLimit)} onClick={() => void doImport()}>Importar</button>
            <button className="btn-ghost btn-sm" onClick={onDone}>Cancelar</button>
          </div>
        </>
      )}
    </div>
  );
}

function ContentEditor({
  data,
  initial,
  save,
  onDone,
  onDuplicate,
}: {
  data: GuildData;
  initial: Content;
  save: Save;
  onDone: () => void;
  /** Sin valor no se ofrece duplicar (se llegó al límite del plan). */
  onDuplicate?: (c: Content) => void;
}) {
  const [c, setC] = useState<Content>(initial);
  const isNew = !initial.id;
  // Pestaña del editor y rol desplegado (solo uno a la vez, para que no se haga eterno).
  const [tab, setTab] = useState<'datos' | 'roles' | 'ping'>(isNew ? 'datos' : 'roles');
  const [openRole, setOpenRole] = useState<string | null>(null);
  const guildId = data.guild.id;
  const same = (a: Content, b: Content) => JSON.stringify(a) === JSON.stringify(b);

  // Borrador de una visita anterior (sesión caducada, recarga, pestaña cerrada…).
  const [offer, setOffer] = useState<ContentDraft | null>(() => {
    const d = readDraft(guildId, initial.id);
    return d && !same(d.content, initial) ? d : null;
  });
  const dirty = !same(c, initial);

  // Recuerda qué se está editando, para reabrirlo tras iniciar sesión o recargar.
  useEffect(() => {
    setReopen(guildId, initial.id);
  }, [guildId, initial.id]);

  // Guarda el borrador mientras se edita, con 400 ms de espera. No pisa uno pendiente de recuperar.
  useEffect(() => {
    if (offer || !dirty) return;
    const t = setTimeout(() => writeDraft(guildId, initial.id, c), 400);
    return () => clearTimeout(t);
  }, [c, dirty, offer, guildId, initial.id]);

  // Avisa antes de cerrar o recargar la pestaña con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const recover = () => {
    if (!offer) return;
    // Los ids de roles del borrador valen si el contenido sigue existiendo; en uno nuevo no hay ids.
    setC({ ...offer.content, id: initial.id });
    setOffer(null);
  };
  const discardOffer = () => {
    clearDraft(guildId, initial.id);
    setOffer(null);
  };
  const leave = () => {
    if (dirty && !window.confirm('Tienes cambios sin guardar. ¿Descartarlos?')) return;
    clearDraft(guildId, initial.id);
    setReopen(guildId, null);
    onDone();
  };
  const set = <K extends keyof Content>(k: K, v: Content[K]) => setC((p) => ({ ...p, [k]: v }));
  const setRole = (i: number, patch: Partial<Role>) =>
    setC((p) => ({ ...p, roles: p.roles.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const duplicateRole = (i: number) =>
    setC((p) => {
      if (p.roles.length >= 20) return p;
      const { id: _id, ...copy } = structuredClone(p.roles[i]);
      const roles = [...p.roles];
      roles.splice(i + 1, 0, copy);
      return { ...p, roles };
    });
  const moveRole = (i: number, d: -1 | 1) =>
    setC((p) => {
      const roles = [...p.roles];
      const j = i + d;
      if (j < 0 || j >= roles.length) return p;
      [roles[i], roles[j]] = [roles[j], roles[i]];
      return { ...p, roles };
    });

  const submit = async () => {
    const { id, ...rest } = c;
    const body = { ...rest, partySize: c.partySize ?? null, createVoice: c.createVoice !== false, voiceLimit: c.voiceLimit ?? null, createThread: c.createThread !== false };
    const ok = await save(
      () => (isNew ? api.createContent(data.guild.id, body) : api.saveContent(data.guild.id, id, body)),
      isNew ? 'Contenido creado' : 'Contenido guardado'
    );
    if (ok) {
      clearDraft(guildId, initial.id);
      setReopen(guildId, null);
      onDone();
    }
  };

  const remove = () => {
    if (!window.confirm(`¿Borrar "${initial.name}"? No se puede deshacer.`)) return;
    void save(() => api.deleteContent(data.guild.id, initial.id), 'Contenido borrado').then((ok) => {
      if (!ok) return;
      clearDraft(guildId, initial.id);
      setReopen(guildId, null);
      onDone();
    });
  };

  const sumSlots = c.roles.some((r) => r.maxSlots === 0) ? null : c.roles.reduce((a, r) => a + r.maxSlots, 0);
  const total = partyOf(c);
  const capped = c.roles.filter((r) => r.maxSlots > 0).reduce((a, r) => a + r.maxSlots, 0);
  const partyTooSmall = Boolean(c.partySize && capped > c.partySize);
  const partyNeeded = !c.partySize && sumSlots === null;
  const withBuild = c.roles.filter((r) => Object.keys(r.build).length > 0).length;
  const keyOf = (r: Role, i: number) => r.id ?? `nuevo-${i}`;
  const toggle = (k: string) => setOpenRole((prev) => (prev === k ? null : k));
  const addRole = () => {
    if (c.roles.length >= 20) return;
    setOpenRole(`nuevo-${c.roles.length}`);
    set('roles', [...c.roles, blankRole()]);
  };
  const removeRole = (i: number) => {
    setOpenRole(null);
    set('roles', c.roles.filter((_, j) => j !== i));
  };
  const warnings = [
    partyNeeded && 'Hay roles sin límite y la party no tiene tamaño fijo: el ping no mostrará un total ni mandará a nadie a banca.',
    partyTooSmall && `Los roles con cupo ya suman ${capped}, más que la party de ${c.partySize}: algunos cupos nunca se llenarán.`,
  ].filter(Boolean) as string[];

  return (
    <div className="stack">
      <div className="ce-head">
        <button className="btn-ghost btn-sm" onClick={leave}>← Volver</button>
        <span className="ce-head-emoji" style={{ ['--brand' as string]: c.accentColor }}>{c.emoji || '⚔️'}</span>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0 }} className="pt-ellipsis">{c.name || (isNew ? 'Nuevo contenido' : 'Sin nombre')}</h2>
          <div className="muted small">
            👥 {total ? `Party de ${total}` : 'Sin tamaño fijo'} · {c.roles.length} roles · 🧩 {withBuild}/{c.roles.length} con build
          </div>
        </div>
        <span className="spacer" />
        {!isNew && (
          <button
            className="btn-sm btn-ghost"
            disabled={!onDuplicate}
            title={onDuplicate ? 'Crear un contenido nuevo con esta compo y sus builds (incluye cambios sin guardar)' : 'Llegaste al límite de contenidos de tu plan'}
            onClick={() => onDuplicate?.(c)}
          >
            ⧉ Duplicar
          </button>
        )}
        {!isNew && <button className="btn-sm btn-ghost pg-cancel" onClick={remove}>Borrar</button>}
      </div>

      {offer && (
        <p className="notice row" style={{ margin: 0 }}>
          ✏️ Tienes cambios sin guardar {offer.content.name && isNew ? `de «${offer.content.name}» ` : ''}{ago(offer.savedAt)}.
          ¿Quieres recuperarlos?
          <span className="spacer" />
          <button className="btn-sm btn-primary" onClick={recover}>Recuperar</button>
          <button className="btn-sm btn-ghost" onClick={discardOffer}>Descartar</button>
        </p>
      )}

      <div className="segmented ce-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'datos'} className={tab === 'datos' ? 'active' : ''} onClick={() => setTab('datos')}>📋 Datos</button>
        <button role="tab" aria-selected={tab === 'roles'} className={tab === 'roles' ? 'active' : ''} onClick={() => setTab('roles')}>
          👥 Roles y builds <span className="pg-count">{c.roles.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'ping'} className={tab === 'ping' ? 'active' : ''} onClick={() => setTab('ping')}>⚙️ Opciones del ping</button>
      </div>

      {tab === 'datos' && (
        <div className="card stack ce-panel">
          <div className="ce-banner" style={{ ['--brand' as string]: c.accentColor }}>
            <span className="ce-banner-emoji">{c.emoji || '⚔️'}</span>
            <div style={{ minWidth: 0 }}>
              <div className="ce-banner-name">{c.name || 'Nombre del contenido'}</div>
              <div className="ce-banner-sub">{c.subtitle || 'SUBTÍTULO DEL BANNER'}</div>
            </div>
          </div>
          <div className="ce-fields">
            <label className="field ce-wide">
              Nombre
              <input value={c.name} maxLength={60} onChange={(e) => set('name', e.target.value)} placeholder="Gankeo en Tierras Lejanas" autoFocus={isNew} />
            </label>
            <label className="field ce-wide">
              Subtítulo del banner
              <input value={c.subtitle} maxLength={60} onChange={(e) => set('subtitle', e.target.value)} placeholder="ZONA NEGRA • CAZA DE JUGADORES" />
            </label>
            <label className="field">
              Emoji
              <input value={c.emoji} maxLength={16} onChange={(e) => set('emoji', e.target.value)} />
            </label>
            <label className="field">
              Color del banner
              <span className="br-color">
                <input type="color" value={c.accentColor} onChange={(e) => set('accentColor', e.target.value.toUpperCase())} />
                <code>{c.accentColor}</code>
              </span>
            </label>
          </div>
          {isNew && (
            <div className="row">
              <span className="spacer" />
              <button className="btn-sm" onClick={() => setTab('roles')}>Siguiente: roles y builds →</button>
            </div>
          )}
        </div>
      )}

      {tab === 'roles' && (
        <div className="card stack ce-panel">
          <div className="ce-rolebar">
            <label className="ce-party">
              <span className="muted small">Tamaño de la party</span>
              <select value={c.partySize ?? 0} onChange={(e) => set('partySize', Number(e.target.value) || null)}>
                <option value={0}>{sumSlots ? `Automático (${sumSlots})` : 'Sin tamaño fijo'}</option>
                {Array.from({ length: 50 }, (_, n) => n + 1).map((n) => (
                  <option key={n} value={n}>{n} jugadores</option>
                ))}
              </select>
            </label>
            <span className="spacer" />
            <button className="btn-sm" disabled={c.roles.length >= 20} onClick={addRole}>+ Añadir rol</button>
          </div>
          {warnings.map((w) => (
            <p key={w} className="notice small" style={{ margin: 0 }}>⚠️ {w}</p>
          ))}

          <div className="ce-roles">
            {c.roles.map((r, i) => {
              const k = keyOf(r, i);
              const open = openRole === k;
              return (
                <div key={k} className={`ce-role${open ? ' open' : ''}`}>
                  <button className="ce-role-toggle" onClick={() => toggle(k)} aria-expanded={open}>
                    <span className="ce-role-emoji">{r.emoji}</span>
                    <span className="ce-role-name">
                      <strong className="pt-ellipsis">{r.name || 'Rol sin nombre'}</strong>
                      <span className="muted small pt-ellipsis">
                        {r.maxSlots === 0 ? 'Sin límite' : `${r.maxSlots} ${r.maxSlots === 1 ? 'cupo' : 'cupos'}`}
                        {r.swaps.length > 0 && ` · 🔄 ${r.swaps.length} swap${r.swaps.length > 1 ? 's' : ''}`}
                      </span>
                    </span>
                    <BuildStrip build={r.build} />
                    <span className="ce-chevron" aria-hidden="true">{open ? '▴' : '▾'}</span>
                  </button>
                  {open && (
                    <div className="ce-role-body stack">
                      <div className="role-top ce-role-top">
                        <label className="field">
                          Emoji
                          <select value={r.emoji} onChange={(e) => setRole(i, { emoji: e.target.value })}>
                            {[...new Set([r.emoji, ...COMMON_EMOJIS])].map((e) => (
                              <option key={e} value={e}>{e}</option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          Nombre del rol
                          <input value={r.name} maxLength={60} onChange={(e) => setRole(i, { name: e.target.value })} placeholder="Tanque, Sanador, Daño…" />
                        </label>
                        <label className="field">
                          Armas sugeridas
                          <input value={r.weapons} maxLength={80} onChange={(e) => setRole(i, { weapons: e.target.value })} placeholder="Opcional si pones build" />
                        </label>
                        <label className="field">
                          Cupos
                          <select value={r.maxSlots} onChange={(e) => setRole(i, { maxSlots: Number(e.target.value) })}>
                            <option value={0}>Sin límite</option>
                            {Array.from({ length: 30 }, (_, n) => n + 1).map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label className="field">
                        Descripción
                        <input value={r.description} maxLength={100} onChange={(e) => setRole(i, { description: e.target.value })} placeholder="Se ve al elegir el rol en Discord" />
                      </label>
                      <div className="ce-section-label">🧩 Build</div>
                      <BuildEditor build={r.build} onChange={(build) => setRole(i, { build })} />
                      <SwapsEditor role={r} onChange={(swaps) => setRole(i, { swaps })} />
                      <div className="ce-role-tools">
                        <button className="btn-sm btn-ghost" disabled={i === 0} onClick={() => moveRole(i, -1)}>↑ Subir</button>
                        <button className="btn-sm btn-ghost" disabled={i === c.roles.length - 1} onClick={() => moveRole(i, 1)}>↓ Bajar</button>
                        <button className="btn-sm btn-ghost" disabled={c.roles.length >= 20} onClick={() => duplicateRole(i)}>⧉ Duplicar rol</button>
                        <span className="spacer" />
                        <button className="btn-sm btn-ghost pg-cancel" disabled={c.roles.length <= 1} onClick={() => removeRole(i)}>Quitar rol</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <button className="ce-add" disabled={c.roles.length >= 20} onClick={addRole}>+ Añadir rol</button>
        </div>
      )}

      {tab === 'ping' && (
        <div className="card stack ce-panel">
          <p className="muted small" style={{ margin: 0 }}>
            Es lo que usa cada <code>/ping</code> de este contenido: en Discord solo se elige la hora y el canal.
          </p>
          <div className="ce-fields">
            <label className="field">
              IP / build por defecto
              <input value={c.defaultGearTier} maxLength={100} onChange={(e) => set('defaultGearTier', e.target.value)} />
            </label>
            <label className="field">
              Montura por defecto
              <input value={c.defaultMount} maxLength={100} onChange={(e) => set('defaultMount', e.target.value)} />
            </label>
            <label className="field ce-wide">
              Lugar de masa por defecto
              <input value={c.defaultZone} maxLength={100} onChange={(e) => set('defaultZone', e.target.value)} />
            </label>
          </div>
          <div className="stack" style={{ gap: 8 }}>
            <label className="kf-check">
              <input type="checkbox" checked={c.createVoice !== false} onChange={(e) => set('createVoice', e.target.checked)} />
              🔊 Crear canal de voz temporal al publicar
            </label>
            {c.createVoice !== false && (
              <label className="field ce-voice-limit">
                Límite de personas en la voz
                <select
                  value={c.voiceLimit == null ? 'none' : String(c.voiceLimit)}
                  onChange={(e) => {
                    const v = e.target.value;
                    set('voiceLimit', v === 'none' ? null : v === 'party' ? 'party' : Number(v));
                  }}
                >
                  <option value="none">Sin límite</option>
                  <option value="party">{partyOf(c) ? `Tamaño de la party (${Math.min(partyOf(c)!, 99)})` : 'Tamaño de la party (sin máximo ahora)'}</option>
                  {Array.from({ length: 99 }, (_, n) => n + 1).map((n) => (
                    <option key={n} value={n}>{n} {n === 1 ? 'persona' : 'personas'}</option>
                  ))}
                </select>
                <span className="muted small">
                  {c.voiceLimit === 'party' && !partyOf(c)
                    ? 'Algún rol no tiene cupo y no hay tamaño fijo: la voz se creará sin límite.'
                    : 'Los que tienen el permiso Mover miembros (staff) pueden entrar aunque esté llena.'}
                </span>
              </label>
            )}
            <label className="kf-check">
              <input type="checkbox" checked={c.createThread !== false} onChange={(e) => set('createThread', e.target.checked)} />
              🧵 Crear hilo de builds al publicar
            </label>
          </div>
        </div>
      )}

      {(dirty || isNew) && (
        <div className="savebar" role="status">
          <span>{isNew ? '✨ Contenido nuevo' : '✏️ Tienes cambios sin guardar'}</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" onClick={leave}>Cancelar</button>
          <button className="btn-primary btn-sm" onClick={() => void submit()}>{isNew ? 'Crear contenido' : 'Guardar cambios'}</button>
        </div>
      )}
    </div>
  );
}

/** Tira con los iconos de la build de un rol, para verla sin desplegar el rol. */
function BuildStrip({ build }: { build: Role['build'] }) {
  const catalog = useCatalog();
  const ids = BUILD_SLOTS.map(({ slot }) => build[slot]).filter((id): id is string => Boolean(id));
  if (ids.length === 0) return <span className="tk-state">Sin build</span>;
  return (
    <span className="ce-strip">
      {ids.slice(0, 6).map((id) => {
        const item = catalog?.find((x) => x.id === id);
        return item ? (
          <img key={id} src={iconUrl(item, 64)} alt="" title={item.name} loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
        ) : (
          <span key={id} className="ce-strip-empty" />
        );
      })}
      {ids.length > 6 && <span className="muted small">+{ids.length - 6}</span>}
    </span>
  );
}
