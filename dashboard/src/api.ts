/**
 * Cliente de la API del panel. Todas las rutas son del mismo origen y van con la cookie de sesión;
 * el servidor rechaza las escrituras que no traen el Origin del panel (CSRF).
 */
import type {
  AdminGuild,
  CallerPanel,
  AlbionData,
  AuditEntry,
  AlbionGuildMatch,
  AlbionServer,
  AlbionSettings,
  KillfeedData,
  KillfeedSettings,
  RegearData,
  RegearSettings,
  BankData,
  BankSettings,
  MemberHit,
  AdminOverview,
  CatalogItem,
  Content,
  GuildData,
  Me,
  MembershipEvent,
  PaidTier,
  PaymentMethod,
  PaymentOrder,
  LootData,
  LootSettings,
  PointsData,
  PointsEditor,
  SeasonId,
  RedeemCode,
  SharedCompo,
  TicketsData,
} from './types';
import { tServer } from './i18n';

/** Error de la API con su código HTTP; el mensaje es el que devuelve el servidor (traducido si está en el diccionario), apto para mostrar. */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, tServer((data as { error?: string }).error || `Error ${res.status}`));
  return data as T;
}

type ContentBody = Omit<Content, 'id'>;

/**
 * Llamadas a la API, una por ruta. Las escrituras devuelven el estado completo actualizado
 * (GuildData o PointsData), así el panel no necesita volver a pedirlo.
 */
export const api = {
  me: () => request<Me>('GET', '/api/me'),
  logout: () => request<{ ok: true }>('POST', '/api/logout', {}),
  items: () => request<CatalogItem[]>('GET', '/api/items'),
  guild: (id: string) => request<GuildData>('GET', `/api/guilds/${id}`),
  saveSettings: (id: string, body: Partial<GuildData['settings']>) =>
    request<GuildData>('PATCH', `/api/guilds/${id}/settings`, body),
  createContent: (id: string, body: ContentBody) => request<GuildData>('POST', `/api/guilds/${id}/contents`, body),
  saveContent: (id: string, contentId: string, body: ContentBody) =>
    request<GuildData>('PUT', `/api/guilds/${id}/contents/${encodeURIComponent(contentId)}`, body),
  deleteContent: (id: string, contentId: string) =>
    request<GuildData>('DELETE', `/api/guilds/${id}/contents/${encodeURIComponent(contentId)}`),
  audit: (id: string) => request<{ entries: AuditEntry[]; keepDays: number }>('GET', `/api/guilds/${id}/audit`),
  activateContent: (id: string, contentId: string, replaceId: string) =>
    request<GuildData>('POST', `/api/guilds/${id}/contents/${encodeURIComponent(contentId)}/activate`, { replaceId }),
  resetContents: (id: string) => request<GuildData>('POST', `/api/guilds/${id}/contents/reset`, {}),
  shareContent: (id: string, contentId: string) => request<{ code: string }>('POST', `/api/guilds/${id}/contents/${contentId}/share`, {}),
  sharedCompo: (code: string) => request<SharedCompo>('GET', `/api/shared-compos/${encodeURIComponent(code.trim())}`),
  importCompo: (id: string, code: string, replaceId: string | null) => request<GuildData>('POST', `/api/guilds/${id}/contents/import`, { code: code.trim(), replaceId }),
  saveBranding: (id: string, body: { guildName?: string; guildTag?: string; motto?: string; color?: string }) =>
    request<GuildData>('PATCH', `/api/guilds/${id}/branding`, body),
  uploadLogo: (id: string, dataUrl: string) => request<GuildData>('PUT', `/api/guilds/${id}/logo`, { dataUrl }),
  deleteLogo: (id: string) => request<GuildData>('DELETE', `/api/guilds/${id}/logo`),
  closePing: (id: string, pingId: string, status: 'CLOSED' | 'CANCELLED') =>
    request<GuildData>('POST', `/api/guilds/${id}/pings/${encodeURIComponent(pingId)}/close`, { status }),
  redeem: (id: string, code: string) => request<GuildData>('POST', `/api/guilds/${id}/redeem`, { code }),
  startTrial: (id: string) => request<GuildData>('POST', `/api/guilds/${id}/trial`, {}),
  checkout: (id: string, tier: PaidTier, packageId: string, provider: PaymentMethod['id'], lang: string) =>
    request<{ url: string; test: boolean; invoice: string }>('POST', `/api/guilds/${id}/checkout`, { tier, packageId, provider, lang }),
  order: (id: string, invoice: string) =>
    request<{ status: PaymentOrder['status']; days: number; amount: number }>('GET', `/api/guilds/${id}/orders/${encodeURIComponent(invoice)}`),

  // Reparto de loot.
  loot: (id: string) => request<LootData>('GET', `/api/guilds/${id}/loot`),
  saveLootSettings: (id: string, body: Partial<LootSettings>) => request<LootData>('PATCH', `/api/guilds/${id}/loot/settings`, body),
  setLootPaid: (id: string, splitId: string, userId: string, paid: boolean) =>
    request<LootData>('PUT', `/api/guilds/${id}/loot/splits/${encodeURIComponent(splitId)}/paid`, { userId, paid }),
  deleteLootSplit: (id: string, splitId: string) => request<LootData>('DELETE', `/api/guilds/${id}/loot/splits/${encodeURIComponent(splitId)}`),
  lootCsvUrl: (id: string) => `/api/guilds/${id}/loot/export.csv`,

  // Vínculo de Albion.
  albion: (id: string) => request<AlbionData>('GET', `/api/guilds/${id}/albion`),
  saveAlbionSettings: (id: string, body: Omit<AlbionSettings, 'rules'> & { rules: Array<Pick<AlbionSettings['rules'][number], 'id' | 'kind' | 'albionId' | 'roleId'>> }) =>
    request<AlbionData>('PUT', `/api/guilds/${id}/albion/settings`, body),
  searchAlbionGuilds: (id: string, server: AlbionServer, q: string) =>
    request<AlbionGuildMatch[]>('GET', `/api/guilds/${id}/albion/guilds?server=${server}&q=${encodeURIComponent(q)}`),
  approveAlbionLink: (id: string, userId: string) => request<AlbionData>('POST', `/api/guilds/${id}/albion/links/${userId}/approve`, {}),
  rejectAlbionLink: (id: string, userId: string) => request<AlbionData>('POST', `/api/guilds/${id}/albion/links/${userId}/reject`, {}),
  deleteAlbionLink: (id: string, userId: string) => request<AlbionData>('DELETE', `/api/guilds/${id}/albion/links/${userId}`),
  syncAlbion: (id: string, confirmRemovals = false) => request<AlbionData>('POST', `/api/guilds/${id}/albion/sync`, { confirmRemovals }),

  // Killboard. Los gremios se mandan solo con su id; el nombre lo pone el bot.
  killfeed: (id: string) => request<KillfeedData>('GET', `/api/guilds/${id}/killfeed`),
  saveKillfeed: (id: string, body: Omit<KillfeedSettings, 'guilds'> & { guildIds: string[] }) => request<KillfeedData>('PUT', `/api/guilds/${id}/killfeed`, body),
  testKillfeed: (id: string) => request<KillfeedData>('POST', `/api/guilds/${id}/killfeed/test`, {}),

  // Regear.
  regear: (id: string) => request<RegearData>('GET', `/api/guilds/${id}/regear`),
  saveRegearSettings: (id: string, body: Partial<RegearSettings>) => request<RegearData>('PATCH', `/api/guilds/${id}/regear/settings`, body),
  setRegearStatus: (id: string, regearId: string, status: 'approved' | 'rejected' | 'delivered', reason?: string, silver?: number) =>
    request<RegearData>('POST', `/api/guilds/${id}/regear/${encodeURIComponent(regearId)}/status`, { status, ...(reason ? { reason } : {}), ...(silver ? { silver } : {}) }),
  regearCsvUrl: (id: string) => `/api/guilds/${id}/regear/export.csv`,

  // Banco del gremio.
  bank: (id: string) => request<BankData>('GET', `/api/guilds/${id}/bank`),
  saveBankSettings: (id: string, body: Partial<BankSettings>) => request<BankData>('PATCH', `/api/guilds/${id}/bank/settings`, body),
  bankMove: (id: string, body: { kind: 'deposit' | 'adjust' | 'loot' | 'treasury'; userId?: string; amount: number; note?: string }) =>
    request<BankData>('POST', `/api/guilds/${id}/bank/moves`, body),
  settleWithdrawal: (id: string, withdrawalId: string, action: 'paid' | 'rejected', reason?: string) =>
    request<BankData>('POST', `/api/guilds/${id}/bank/withdrawals/${encodeURIComponent(withdrawalId)}`, { action, ...(reason ? { reason } : {}) }),
  bankCsvUrl: (id: string) => `/api/guilds/${id}/bank/export.csv`,
  searchMembers: (id: string, q: string) => request<{ members: MemberHit[] }>('GET', `/api/guilds/${id}/members/search?q=${encodeURIComponent(q)}`),

  // Tickets.
  saveTickets: (id: string, body: Omit<TicketsData, 'open' | 'issues'>) => request<GuildData>('PUT', `/api/guilds/${id}/tickets`, body),
  saveCallerPanel: (id: string, body: Partial<Omit<CallerPanel, 'posted'>>) => request<GuildData>('PATCH', `/api/guilds/${id}/caller-panel`, body),
  publishCallerPanel: (id: string, channelId: string) => request<GuildData>('POST', `/api/guilds/${id}/caller-panel/publish`, { channelId }),
  removeCallerPanel: (id: string, messageId: string) =>
    request<GuildData>('DELETE', `/api/guilds/${id}/caller-panel/posted/${encodeURIComponent(messageId)}`),
  publishTicketPanel: (id: string, panelId: string) =>
    request<GuildData>('POST', `/api/guilds/${id}/tickets/panels/${encodeURIComponent(panelId)}/publish`, {}),

  // Puntos de actividad. La temporada va en todas las llamadas porque la respuesta trae su ranking.
  points: (id: string, season: SeasonId) => request<PointsData>('GET', `/api/guilds/${id}/points?season=${season}`),
  savePointsSettings: (id: string, season: SeasonId, body: Partial<PointsData['settings']>) =>
    request<PointsData>('PATCH', `/api/guilds/${id}/points/settings?season=${season}`, body),
  pointsEditor: (id: string, pingId: string) =>
    request<PointsEditor>('GET', `/api/guilds/${id}/points/pings/${encodeURIComponent(pingId)}`),
  saveActivityPoints: (id: string, season: SeasonId, pingId: string, entries: Array<{ userId: string; points: number }>) =>
    request<PointsData>('PUT', `/api/guilds/${id}/points/pings/${encodeURIComponent(pingId)}?season=${season}`, { entries }),
  adjustPoints: (id: string, season: SeasonId, body: { userId: string; points: number; note?: string }) =>
    request<PointsData>('POST', `/api/guilds/${id}/points/adjust?season=${season}`, body),
  deletePointsAward: (id: string, season: SeasonId, awardId: string) =>
    request<PointsData>('DELETE', `/api/guilds/${id}/points/awards/${encodeURIComponent(awardId)}?season=${season}`),
  newSeason: (id: string, body: { name: string; announceChannelId: string | null }) =>
    request<PointsData>('POST', `/api/guilds/${id}/points/season`, body),

  // Administración, solo para el dueño del bot.
  adminOverview: () => request<AdminOverview>('GET', '/api/admin/overview'),
  adminPlan: (
    guildId: string,
    body:
      | { action: 'grant'; days: number | null; tier?: PaidTier; note?: string }
      | { action: 'extend'; days: number; note?: string }
      | { action: 'revoke'; note?: string }
  ) => request<{ guild: AdminGuild; history: MembershipEvent[] }>('POST', `/api/admin/guilds/${guildId}/plan`, body),
  createCodes: (body: { days: number | null; tier?: PaidTier; maxUses: number; count: number; expiresInDays?: number | null; note?: string }) =>
    request<{ created: RedeemCode[]; codes: RedeemCode[] }>('POST', '/api/admin/codes', body),
  setCodeDisabled: (code: string, disabled: boolean) =>
    request<{ codes: RedeemCode[] }>('PATCH', `/api/admin/codes/${encodeURIComponent(code)}`, { disabled }),
  deleteCode: (code: string) => request<{ codes: RedeemCode[] }>('DELETE', `/api/admin/codes/${encodeURIComponent(code)}`),
};
