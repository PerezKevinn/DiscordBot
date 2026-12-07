/** Arranque de la aplicación React del panel. */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { LangProvider, ready } from './i18n';
import './styles.css';

// En inglés o portugués se espera al diccionario para no pintar primero en español.
void ready().then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <LangProvider>
        <App />
      </LangProvider>
    </StrictMode>
  )
);
