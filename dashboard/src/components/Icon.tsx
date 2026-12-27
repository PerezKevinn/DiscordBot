/** Iconos de trazo del panel: 24×24, un solo grosor y el color del texto que los rodea. */
import type { ReactNode } from 'react';

const PATHS = {
  pings: <><path d="M14.5 17.5 3 6V3h3l11.5 11.5" /><path d="m13 19 6-6" /><path d="m16 16 4 4" /><path d="m19 21 2-2" /></>,
  points: <><path d="M8 21h8" /><path d="M12 17v4" /><path d="M7 4h10v5a5 5 0 0 1-10 0V4z" /><path d="M17 5h3v2a3 3 0 0 1-3 3" /><path d="M7 5H4v2a3 3 0 0 0 3 3" /></>,
  loot: <><path d="M6 8h12l1.5 12h-15L6 8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /><path d="M12 12v4" /><path d="M10 14h4" /></>,
  tickets: <><path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4V8z" /><path d="M9 6v12" strokeDasharray="2 2" /></>,
  albion: <><path d="M9 17H7A5 5 0 0 1 7 7h2" /><path d="M15 7h2a5 5 0 0 1 0 10h-2" /><path d="M8 12h8" /></>,
  killboard: <><path d="M12 2 4 6v6c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V6l-8-4z" /><path d="m9 9 6 6" /><path d="m15 9-6 6" /></>,
  bank: <><path d="M3 10h18" /><path d="M12 3 3 8v2h18V8l-9-5z" /><path d="M5 10v8" /><path d="M10 10v8" /><path d="M14 10v8" /><path d="M19 10v8" /><path d="M3 21h18" /></>,
  regear: <><path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z" /><path d="M12 9v6" /><path d="M9 12h6" /></>,
  callerPanel: <><rect x="3" y="4" width="18" height="14" rx="2" /><path d="M7 9h10M7 13h6" /><path d="M9 21h6" /></>,
  alerts: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  contents: <><path d="M12 3 3 8l9 5 9-5-9-5z" /><path d="m3 13 9 5 9-5" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  brand: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3z" /><path d="m9 12 2 2 4-4" /></>,
  plan: <><path d="M6 3h12l4 6-10 12L2 9l4-6z" /><path d="M2 9h20" /><path d="m12 21-4-12 4-6 4 6-4 12" /></>,
  guide: <><path d="M4 22V4a1 1 0 0 1 1-1h11l-2 4 2 4H5" /></>,
  chevron: <path d="m6 9 6 6 6-6" />,
  sword: <><path d="M14.5 17.5 3 6V3h3l11.5 11.5" /><path d="m13 19 6-6" /><path d="m16 16 4 4" /></>,
  shield: <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3z" />,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  crown: <path d="m3 7 4.5 4L12 4l4.5 7L21 7l-2 12H5L3 7z" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4z" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />,
  deposit: <path d="M12 3v11M7.5 9.5 12 14l4.5-4.5M4 16v4h16v-4" />,
  withdraw: <path d="M12 14V3M7.5 7.5 12 3l4.5 4.5M4 16v4h16v-4" />,
  transfer: <path d="M4 8h15l-4-4M20 16H5l4 4" />,
  coin: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5 15.5 12 12 16.5 8.5 12 12 7.5z" /></>,
  history: <path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5M12 8v4.5l3 1.5" />,
  chat: <path d="M4 5h16v11H9l-5 4V5z" />,
  tools: <path d="M14.5 6.5a4 4 0 0 1 5-1.5L17 7.5 18.5 9 21 6.5a4 4 0 0 1-5.5 5L7 20a2 2 0 0 1-3-3l8.5-8.5a4 4 0 0 1 2-2z" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 6" /></>,
  pin: <><path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></>,
  inbox: <path d="M4 13 7 5h10l3 8v6H4v-6zM4 13h5a3 3 0 0 0 6 0h5" />,
  castle: <path d="M4 21V4h3v3h3V4h4v3h3V4h3v17H4zM10 21v-5a2 2 0 0 1 4 0v5" />,
  gift: <path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7S7.5 7 7.5 4.5 11 3 12 7zM12 7s4.5 0 4.5-2.5S13 3 12 7z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/** Icono decorativo; el texto o el aria-label del botón es lo que lee un lector de pantalla. */
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
