/**
 * Raíz del panel: comprueba la sesión, enruta por el hash de la URL y muestra el selector de
 * servidores, el panel de un servidor o la administración.
 */
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api';
import type { Me } from './types';
import { GuildPicker } from './components/GuildPicker';
import { GuildPanel } from './components/GuildPanel';
import { ToastProvider } from './components/Toast';
import { AdminPanel } from './components/AdminPanel';
import { MotionToggle } from './components/MotionToggle';
import { LangSelect, t } from './i18n';
import { Icon } from './components/Icon';

// Enrutado mínimo por hash: #/ (servidores), #/g/<id>/<pestaña> o #/admin. El hash no llega al
// servidor, así que Fastify solo tiene que servir index.html.
function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const m = hash.match(/^#\/g\/(\d{15,25})(?:\/([a-z]+))?/);
  return { guildId: m?.[1] ?? null, tab: m?.[2] ?? '', admin: hash.startsWith('#/admin') };
}

/** Componente raíz de la aplicación. */
export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'login' | 'ready' | 'error'>('loading');
  const route = useHashRoute();
  const loginError = new URLSearchParams(window.location.search).get('error') === 'login';

  const load = useCallback(async () => {
    try {
      setMe(await api.me());
      // Vuelve a la pantalla que se quería abrir antes de iniciar sesión (p. ej. desde el botón "Configurar").
      const pending = sessionStorage.getItem('massup_after_login');
      if (pending) {
        sessionStorage.removeItem('massup_after_login');
        if (!window.location.hash && /^#\/g\/\d{15,25}\/[a-z]+$/.test(pending)) window.location.hash = pending;
      }
      setState('ready');
    } catch (err) {
      setState(err instanceof ApiError && err.status === 401 ? 'login' : 'error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (state === 'loading') return <div className="login"><p className="muted">{t('Cargando…')}</p></div>;

  if (state === 'login') {
    return (
      <div className="login">
        <div className="login-tools">
          <LangSelect />
          <MotionToggle />
        </div>
        <div>
          <img src="/avatar-192.webp" alt="" width="96" height="96" />
          <h1>{t('Panel de MassUp')}</h1>
          <p className="muted">{t('Administra los pings, contenidos, compos y builds de tu gremio.')}</p>
          {loginError && <p className="notice">{t('No se pudo iniciar sesión. Inténtalo de nuevo.')}</p>}
          <a
            className="btn btn-discord"
            href="/auth/login"
            onClick={() => window.location.hash && sessionStorage.setItem('massup_after_login', window.location.hash)}
          >
            {t('Entrar con Discord')}
          </a>
          <p className="muted small" style={{ marginTop: 16 }}>
            {t('Solo leemos tu usuario y la lista de tus servidores. Nunca actuamos en tu nombre.')}
          </p>
        </div>
      </div>
    );
  }

  if (state === 'error' || !me) {
    return (
      <div className="login">
        <div>
          <h2>{t('No se pudo conectar con el panel')}</h2>
          <button onClick={() => void load()}>{t('Reintentar')}</button>
        </div>
      </div>
    );
  }

  const logout = async () => {
    await api.logout().catch(() => null);
    window.location.hash = '';
    setState('login');
  };

  return (
    <ToastProvider>
      <header className="topbar">
        <a className="brand" href="#/">
          <img src="/avatar-192.webp" alt="" width="96" height="96" />
          MassUp
        </a>
        <span className="spacer" />
        <a className="btn btn-sm btn-ghost" href={me.supportUrl} target="_blank" rel="noopener" title={t('Soporte')}>
          <Icon name="chat" /> <span className="topbar-label">{t('Soporte')}</span>
        </a>
        {me.user.isOwner && (
          <a className={`btn btn-sm${route.admin ? ' btn-primary' : ''}`} href="#/admin" title={t('Administración')}>
            <Icon name="tools" /> <span className="topbar-label">{t('Administración')}</span>
          </a>
        )}
        <span className="user">
          {me.user.avatar && <img src={me.user.avatar} alt="" />}
          {me.user.name}
        </span>
        <LangSelect />
        <MotionToggle />
        <button className="btn-ghost btn-sm" onClick={() => void logout()}>{t('Salir')}</button>
      </header>
      <main className="page">
        {route.admin && me.user.isOwner ? (
          <AdminPanel />
        ) : route.guildId ? (
          <GuildPanel key={route.guildId} guildId={route.guildId} tab={route.tab} />
        ) : (
          <GuildPicker guilds={me.guilds} />
        )}
      </main>
    </ToastProvider>
  );
}
