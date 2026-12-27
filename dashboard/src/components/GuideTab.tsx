/**
 * Pestaña "Primeros pasos": las cinco misiones para dejar lo básico del bot funcionando, pensadas
 * para quien acaba de añadirlo. Cada misión se resuelve aquí mismo o con un comando en Discord y se
 * marca sola al detectarla en los datos del servidor. Lo que el panel no puede ver (elegir que los
 * pings salgan donde se usa /ping, o que cualquiera sea Caller) se guarda en este navegador.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import type { GuildData } from '../types';
import type { Save } from './GuildPanel';
import { RoleSelect } from './SettingsTab';
import { t } from '../i18n';
import { Icon, type IconName } from './Icon';

type StepId = 'caller' | 'channel' | 'notify' | 'panel' | 'ping';
type Manual = Partial<Record<StepId, boolean>>;

const STEP_IDS: StepId[] = ['caller', 'channel', 'notify', 'panel', 'ping'];

/** Evento de ventana al marcar una misión a mano, para que el menú actualice su contador. */
export const GUIDE_EVENT = 'massup-guide';

const storageKey = (guildId: string) => `massup_guide_${guildId}`;

function readManual(guildId: string): Manual {
  try {
    return JSON.parse(localStorage.getItem(storageKey(guildId)) ?? '{}') as Manual;
  } catch {
    return {};
  }
}

function writeManual(guildId: string, m: Manual) {
  try {
    localStorage.setItem(storageKey(guildId), JSON.stringify(m));
    window.dispatchEvent(new Event(GUIDE_EVENT));
  } catch {
    // Sin almacenamiento: las misiones manuales se vuelven a pedir en la próxima visita.
  }
}

/** Qué misiones están hechas, con lo que dicen los datos del servidor y lo marcado a mano. */
function doneSteps(data: GuildData, manual: Manual): Record<StepId, boolean> {
  const s = data.settings;
  return {
    caller: Boolean(s.callerRoleId) || Boolean(manual.caller),
    channel: Boolean(s.pingTargetChannelId) || data.contents.some((c) => c.channelId) || Boolean(manual.channel),
    notify: Boolean(s.defaultPingRoleId) || Object.keys(s.pingRoles).length > 0,
    panel: data.callerPanel.posted.length > 0 || Boolean(manual.panel),
    ping: data.pings.length > 0 || Boolean(manual.ping),
  };
}

/** Misiones que faltan; la usa el menú para el contador. */
export function guidePending(data: GuildData): number {
  const done = doneSteps(data, readManual(data.guild.id));
  return STEP_IDS.filter((id) => !done[id]).length;
}

// Un rango por cada misión completada.
const RANKS: Array<{ icon: IconName; name: string }> = [
  { icon: 'sword', name: 'Recluta' },
  { icon: 'shield', name: 'Escudero' },
  { icon: 'pings', name: 'Guerrero' },
  { icon: 'target', name: 'Veterano' },
  { icon: 'crown', name: 'Señor de la guerra' },
  { icon: 'points', name: 'Leyenda del gremio' },
];

export function GuideTab({ data, save }: { data: GuildData; save: Save }) {
  const guildId = data.guild.id;
  const [manual, setManual] = useState<Manual>(() => readManual(guildId));
  const done = doneSteps(data, manual);
  const count = STEP_IDS.filter((id) => done[id]).length;
  const allDone = count === STEP_IDS.length;
  const firstPending = STEP_IDS.find((id) => !done[id]) ?? null;
  const [open, setOpen] = useState<StepId | null>(firstPending);

  // Al completar una misión se abre la siguiente pendiente.
  const prevCount = useRef(count);
  const [party, setParty] = useState(false);
  useEffect(() => {
    if (count > prevCount.current) {
      setOpen(STEP_IDS.find((id) => !done[id]) ?? null);
      if (count === STEP_IDS.length) setParty(true);
    }
    prevCount.current = count;
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps

  // Los pings activos marcan la misión del primer ping para siempre, aunque se cierren luego.
  useEffect(() => {
    if (data.pings.length > 0 && !manual.ping) mark('ping');
  }, [data.pings.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const mark = (id: StepId, value = true) => {
    const next = { ...manual, [id]: value };
    setManual(next);
    writeManual(guildId, next);
  };
  const later = (id: StepId) => {
    const i = STEP_IDS.indexOf(id);
    setOpen(STEP_IDS.slice(i + 1).find((x) => !done[x]) ?? STEP_IDS.find((x) => !done[x] && x !== id) ?? null);
  };

  const rank = RANKS[count];
  const steps: Record<StepId, { icon: IconName; title: string; why: string; body: ReactNode }> = {
    caller: {
      icon: 'crown',
      title: t('Elige a tus Callers'),
      why: t('Los Callers son quienes arman las salidas. Solo ellos podrán tirar pings (y los admins, siempre).'),
      body: <CallerStep data={data} save={save} onAnyone={() => mark('caller')} onLater={() => later('caller')} />,
    },
    channel: {
      icon: 'pin',
      title: t('¿Dónde salen los pings?'),
      why: t('Un canal fijo para las salidas, así nadie se las pierde entre la charla.'),
      body: <ChannelStep data={data} save={save} onAnywhere={() => mark('channel')} onLater={() => later('channel')} />,
    },
    notify: {
      icon: 'alerts',
      title: t('¿A quién avisamos?'),
      why: t('El rol que recibe la mención cuando sale un ping. Suele ser el rol de miembros del gremio.'),
      body: <NotifyStep data={data} save={save} onLater={() => later('notify')} />,
    },
    panel: {
      icon: 'callerPanel',
      title: t('Pon el panel de Callers'),
      why: t('Un mensaje fijo con un botón gigante de «Crear ping». Tus Callers no tendrán que recordar ningún comando.'),
      body: (
        <CommandStep
          command="/panel-ping"
          steps={[t('Ve al canal donde estén tus Callers.'), t('Escribe el comando y pulsa Enter.'), t('¡Listo! El panel queda fijo en ese canal.')]}
          extra={<a href={`#/g/${guildId}/mesa`}>{t('Personalizar el panel')}</a>}
          onDone={() => mark('panel')}
          onLater={() => later('panel')}
        />
      ),
    },
    ping: {
      icon: 'pings',
      title: t('¡Tira tu primer ping!'),
      why: t('La prueba de fuego: arma una salida y mira cómo se anota tu gente por roles.'),
      body: (
        <CommandStep
          command="/ping"
          steps={[t('Escribe el comando en cualquier canal (o pulsa el botón del panel).'), t('Elige el contenido, la hora y la compo.'), t('Publica y comparte el enlace con tu gremio.')]}
          extra={<span className="muted small">{t('Tranquilo: puedes cancelarlo desde el Mando Caller.')}</span>}
          onDone={() => mark('ping')}
          onLater={() => later('ping')}
        />
      ),
    },
  };

  return (
    <div className="stack gd">
      <div className={`card gd-hero${allDone ? ' gd-hero-done' : ''}`}>
        {party && <Confetti />}
        <div className="gd-rank" aria-hidden="true"><Icon name={rank.icon} size={32} /></div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <span className="gd-kicker">{allDone ? t('¡Misión cumplida!') : t('Tu rango: {rank}', { rank: t(rank.name) })}</span>
          <h2 className="gd-title">
            {allDone ? t('{guild} está listo para la guerra', { guild: data.guild.name }) : count === 0 ? t('¡Bienvenido a MassUp!') : t('¡Vas muy bien, sigue así!')}
          </h2>
          <p className="muted small" style={{ margin: '2px 0 10px' }}>
            {allDone
              ? t('Ya tienes lo básico. Abajo hay misiones extra por si quieres sacarle todo el jugo al bot.')
              : t('Cinco misiones rápidas y tu gremio queda listo. Menos de 3 minutos, prometido.')}
          </p>
          <div className="gd-bar" role="progressbar" aria-valuemin={0} aria-valuemax={STEP_IDS.length} aria-valuenow={count} aria-label={t('Progreso')}>
            {STEP_IDS.map((id) => (
              <span key={id} className={done[id] ? 'on' : ''} />
            ))}
          </div>
          <span className="small gd-count">{t('{n} de {total} misiones', { n: count, total: STEP_IDS.length })}</span>
        </div>
      </div>

      <ol className="gd-steps">
        {STEP_IDS.map((id, i) => {
          const st = steps[id];
          const isOpen = open === id;
          return (
            <li key={id} className={`gd-step${done[id] ? ' done' : ''}${isOpen ? ' open' : ''}`}>
              <button className="gd-step-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}>
                <span className="gd-step-badge">{done[id] ? <Icon name="check" size={16} /> : i + 1}</span>
                <span className="gd-step-emoji" aria-hidden="true"><Icon name={st.icon} size={20} /></span>
                <strong className="gd-step-title">{st.title}</strong>
                <span className="gd-step-state small">{done[id] ? t('Hecho') : id === firstPending ? t('Siguiente') : ''}</span>
              </button>
              {isOpen && (
                <div className="gd-step-body">
                  <p className="gd-why">{st.why}</p>
                  {st.body}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="card stack">
        <h2 style={{ margin: 0 }}>{t('Misiones extra')}</h2>
        <p className="muted small" style={{ margin: 0 }}>{t('Cuando quieras, sin prisa. Cada una se configura en su pestaña.')}</p>
        <div className="gd-extras">
          <Extra href={`#/g/${guildId}/albion`} icon="albion" title={t('Vincular personaje')} text={t('Roles automáticos según el gremio del juego.')} />
          <Extra href={`#/g/${guildId}/killboard`} icon="killboard" title="Killboard" text={t('Las kills y muertes del gremio en un canal.')} />
          <Extra href={`#/g/${guildId}/tickets`} icon="tickets" title={t('Tickets')} text={t('Reclutamiento con la ficha de Albion del aspirante.')} />
          <Extra href={`#/g/${guildId}/contenidos`} icon="contents" title={t('Contenidos y builds')} text={t('Tus propias salidas, compos y builds por rol.')} />
        </div>
      </div>
    </div>
  );
}

function Later({ onClick }: { onClick: () => void }) {
  return (
    <button className="btn-ghost btn-sm" onClick={onClick}>
      {t('Lo hago luego')}
    </button>
  );
}

function CallerStep({ data, save, onAnyone, onLater }: { data: GuildData; save: Save; onAnyone: () => void; onLater: () => void }) {
  const [role, setRole] = useState<string | null>(data.settings.callerRoleId);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <label className="field">
        {t('Rol de Caller')}
        <RoleSelect value={role} onChange={setRole} roles={data.discord.roles} emptyLabel={t('Elige un rol…')} />
      </label>
      <div className="gd-actions">
        <button className="btn-primary btn-sm" disabled={!role || role === data.settings.callerRoleId} onClick={() => void save(() => api.saveSettings(data.guild.id, { callerRoleId: role }), t('¡Callers listos!'))}>
          {t('Guardar')}
        </button>
        <button className="btn-sm" onClick={onAnyone}>{t('Que cualquiera pueda')}</button>
        <Later onClick={onLater} />
      </div>
      <Tip>{t('¿No tienes un rol para Callers? Créalo en Discord (Ajustes del servidor → Roles) y recarga esta página.')}</Tip>
    </div>
  );
}

function ChannelStep({ data, save, onAnywhere, onLater }: { data: GuildData; save: Save; onAnywhere: () => void; onLater: () => void }) {
  const [channel, setChannel] = useState<string | null>(data.settings.pingTargetChannelId);
  const picked = data.discord.channels.find((c) => c.id === channel);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <label className="field">
        {t('Canal de pings')}
        <select value={channel ?? ''} onChange={(e) => setChannel(e.target.value || null)}>
          <option value="">{t('Elige un canal…')}</option>
          {data.discord.channels.map((c) => (
            <option key={c.id} value={c.id}>#{c.name}{c.pingMissing.length ? ` (${t('al bot le faltan permisos')})` : ''}</option>
          ))}
        </select>
      </label>
      {picked && picked.pingMissing.length > 0 && (
        <p className="notice" style={{ margin: 0 }}>
          {t('Al bot le faltan permisos en #{name}: {perms}. Los pings fallarán hasta que se los des.', { name: picked.name, perms: picked.pingMissing.map((p) => t(p)).join(', ') })}
        </p>
      )}
      <div className="gd-actions">
        <button className="btn-primary btn-sm" disabled={!channel || channel === data.settings.pingTargetChannelId} onClick={() => void save(() => api.saveSettings(data.guild.id, { pingTargetChannelId: channel }), t('¡Canal listo!'))}>
          {t('Guardar')}
        </button>
        <button className="btn-sm" onClick={onAnywhere}>{t('Donde se use /ping')}</button>
        <Later onClick={onLater} />
      </div>
      <Tip>{t('Es el canal por defecto. Si quieres que cada contenido salga en su propio canal (ZvZ en #zvz, gankeo en #gank…), elígelo en Contenidos → Opciones del ping.')}</Tip>
    </div>
  );
}

function NotifyStep({ data, save, onLater }: { data: GuildData; save: Save; onLater: () => void }) {
  const [role, setRole] = useState<string | null>(data.settings.defaultPingRoleId);
  const picked = data.discord.roles.find((r) => r.id === role);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <label className="field">
        {t('Rol que se menciona')}
        <RoleSelect value={role} onChange={setRole} roles={data.discord.roles} emptyLabel={t('Elige un rol…')} />
      </label>
      {picked && !picked.mentionable && (
        <p className="notice" style={{ margin: 0 }}>{t('@{role} no es mencionable: activa «Permitir que cualquiera @mencione este rol» en Discord, o da al bot el permiso de mencionar a todos.', { role: picked.name })}</p>
      )}
      <div className="gd-actions">
        <button className="btn-primary btn-sm" disabled={!role || role === data.settings.defaultPingRoleId} onClick={() => void save(() => api.saveSettings(data.guild.id, { defaultPingRoleId: role }), t('¡Avisos listos!'))}>
          {t('Guardar')}
        </button>
        <Later onClick={onLater} />
      </div>
      <Tip>
        {t('¿Un rol distinto para cada contenido (ZvZ, Ava, Gankeo…)? Lo afinas luego en')} <a href={`#/g/${data.guild.id}/ajustes`}>{t('Ajustes')}</a>.
      </Tip>
    </div>
  );
}

function CommandStep({ command, steps, extra, onDone, onLater }: { command: string; steps: string[]; extra: ReactNode; onDone: () => void; onLater: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="gd-discord">
        <span className="gd-discord-slash">{command}</span>
        <button className="btn-sm" onClick={copy}>{copied ? t('¡Copiado!') : t('Copiar')}</button>
      </div>
      <ol className="gd-mini">
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div className="gd-actions">
        <button className="btn-primary btn-sm" onClick={onDone}>{t('¡Hecho!')}</button>
        <Later onClick={onLater} />
        <span className="spacer" />
        {extra}
      </div>
    </div>
  );
}

function Tip({ children }: { children: ReactNode }) {
  return <p className="gd-tip">{children}</p>;
}

function Extra({ href, icon, title, text }: { href: string; icon: IconName; title: string; text: string }) {
  return (
    <a className="gd-extra" href={href}>
      <span className="gd-extra-emoji" aria-hidden="true"><Icon name={icon} size={20} /></span>
      <strong>{title}</strong>
      <span className="muted small">{text}</span>
    </a>
  );
}

/** Lluvia de confeti al completar todas las misiones; solo CSS. */
function Confetti() {
  const colors = ['var(--gold)', 'var(--accent)', 'var(--success)', '#e05a8a', '#9b6bff'];
  return (
    <div className="gd-confetti" aria-hidden="true">
      {Array.from({ length: 36 }, (_, i) => (
        <span
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            background: colors[i % colors.length],
            animationDelay: `${(i % 9) * 0.08}s`,
            animationDuration: `${1.6 + (i % 5) * 0.25}s`,
            transform: `rotate(${i * 29}deg)`,
          }}
        />
      ))}
    </div>
  );
}
