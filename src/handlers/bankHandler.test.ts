/**
 * Tests de /banco y de los botones de los retiros con interacciones falsas de Discord: pedir más de
 * lo que se tiene, quién puede pagar o rechazar, pagar dos veces el mismo retiro y cancelarlo.
 * Los datos van a una carpeta temporal para no tocar data/.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { ButtonInteraction, ChatInputCommandInteraction, ModalSubmitInteraction } from 'discord.js';
import type { GuildConfig } from '../types/ping';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-bank-handler-'));
let B: typeof import('../utils/bank');
let C: typeof import('../utils/configManager');
let H: typeof import('./bankHandler');

before(async () => {
  process.chdir(tmp);
  B = await import('../utils/bank');
  C = await import('../utils/configManager');
  H = await import('./bankHandler');
});

after(async () => {
  (await import('../utils/db')).closeDb(); // Windows no deja borrar la carpeta con la base abierta.
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const ANA = '800000000000000030';
const BANKER = '800000000000000040';
const OTHER = '800000000000000050';
const ROLE = '800000000000000900';
const CHANNEL = '800000000000000700';

let n = 200000;
function guild(): GuildConfig {
  const config = C.ConfigManager.getConfig(String(++n), 'Gremio');
  config.bank = { enabled: true, bankerRoleId: ROLE, channelId: CHANNEL };
  return config;
}

/** Lo que el bot respondió o publicó en una interacción. */
interface Log {
  replies: { content?: string; ephemeral: boolean; components?: unknown[] }[];
  posted: { components: unknown[] }[];
  edits: unknown[];
  dms: string[];
}

function env(config: GuildConfig) {
  const log: Log = { replies: [], posted: [], edits: [], dms: [] };
  const message = {
    id: '800000000000000800',
    channelId: CHANNEL,
    url: 'https://discord.com/channels/x/y/z',
    edit: async (body: unknown) => {
      log.edits.push(body);
    },
  };
  const channel = {
    type: 0, // GuildText
    isTextBased: () => true,
    send: async (body: { components: unknown[] }) => {
      log.posted.push(body);
      return message;
    },
    messages: { fetch: async () => message },
  };
  const client = {
    channels: { fetch: async (id: string) => (id === CHANNEL ? channel : null) },
    users: {
      send: async (_id: string, body: { content: string }) => {
        log.dms.push(body.content);
      },
    },
  };
  const g = {
    id: config.guildId,
    name: 'Gremio',
    members: { fetch: async (id: string) => ({ id, displayName: id === ANA ? 'Ana' : 'Otro' }) },
  };
  /** Base común de las interacciones de un usuario con o sin rol de banquero. */
  const base = (userId: string, roles: string[]) => {
    const i = {
      guildId: config.guildId,
      guild: g,
      client,
      channel,
      user: { id: userId, bot: false, username: 'u', displayName: userId === ANA ? 'Ana' : 'Otro', displayAvatarURL: () => '' },
      member: { displayName: userId === ANA ? 'Ana' : 'Otro', roles },
      memberPermissions: { has: () => false },
      deferred: false,
      replied: false,
      reply: async (body: { content?: string; flags?: unknown; components?: unknown[] }) => {
        i.replied = true;
        log.replies.push({ content: body.content, ephemeral: Boolean(body.flags), components: body.components });
      },
      followUp: async (body: { content?: string; flags?: unknown }) => {
        log.replies.push({ content: body.content, ephemeral: Boolean(body.flags) });
      },
      deferReply: async () => {
        i.deferred = true;
      },
      editReply: async (body: { content?: string; components?: unknown[] }) => {
        log.replies.push({ content: body.content, ephemeral: true, components: body.components });
      },
      deferUpdate: async () => {
        i.deferred = true;
      },
      update: async (body: { content?: string }) => {
        i.replied = true;
        log.replies.push({ content: body.content, ephemeral: true });
      },
      showModal: async () => {
        log.replies.push({ content: '[modal]', ephemeral: true });
      },
    };
    return i;
  };
  const command = (userId: string, sub: string, opts: Record<string, string> = {}, roles: string[] = []) =>
    ({
      ...base(userId, roles),
      options: {
        getSubcommand: () => sub,
        getString: (name: string) => opts[name] ?? null,
        getUser: () => null,
      },
    }) as unknown as ChatInputCommandInteraction;
  const button = (userId: string, customId: string, roles: string[] = []) =>
    ({ ...base(userId, roles), customId, isButton: () => true, isModalSubmit: () => false }) as unknown as ButtonInteraction;
  const modal = (userId: string, customId: string, fields: Record<string, string>, roles: string[] = []) =>
    ({
      ...base(userId, roles),
      customId,
      isButton: () => false,
      isModalSubmit: () => true,
      fields: { getTextInputValue: (k: string) => fields[k] ?? '' },
    }) as unknown as ModalSubmitInteraction;
  return { log, command, button, modal };
}

const last = (log: Log) => log.replies[log.replies.length - 1];

test('/banco retirar más de lo que tiene: error privado y no se crea la solicitud', async () => {
  const config = guild();
  B.deposit(config, ANA, 'Ana', 1_000_000, BANKER);
  const { log, command } = env(config);
  await H.handleBankCommand(command(ANA, 'retirar', { cantidad: '1,5m' }), config);
  assert.equal(log.replies.length, 1);
  assert.equal(log.replies[0].ephemeral, true);
  assert.match(log.replies[0].content ?? '', /No tienes tanta plata disponible/);
  assert.equal(B.listWithdrawals(config.guildId).length, 0);
  assert.equal(log.posted.length, 0);
});

test('/banco retirar: queda retenido y se publica con los botones del banquero (el intento fallido no deja enfriamiento)', async () => {
  const config = guild();
  B.deposit(config, ANA, 'Ana', 1_000_000, BANKER);
  const { log, command } = env(config);
  await H.handleBankCommand(command(ANA, 'retirar', { cantidad: '600k' }), config);
  const [r] = B.listWithdrawals(config.guildId, 'pending');
  assert.equal(r.amount, 600_000);
  assert.equal(B.balanceOf(config.guildId, ANA).available.silver, 400_000);
  assert.equal(log.posted.length, 1);
  assert.equal(log.posted[0].components.length, 1, 'botones Pagado / Rechazar');
  assert.deepEqual(B.getWithdrawal(config.guildId, r.id)?.message, { channelId: CHANNEL, messageId: '800000000000000800' });
  assert.match(last(log).content ?? '', /Pediste retirar/);
});

test('solo un banquero puede pagar; pagar dos veces el mismo retiro no lo cobra dos veces', async () => {
  const config = guild();
  B.deposit(config, ANA, 'Ana', 1_000_000, BANKER);
  B.treasuryMove(config, 5_000_000, BANKER);
  const r = B.requestWithdrawal(config, ANA, 'Ana', 700_000);
  B.setWithdrawalMessage(config.guildId, r.id, { channelId: CHANNEL, messageId: '800000000000000800' });
  const { log, button } = env(config);

  // Un miembro sin rol de banquero (ni siquiera quien lo pidió) no puede pagarlo.
  await H.handleBankInteraction(button(ANA, `bk_paid:${r.id}`), config);
  assert.match(last(log).content ?? '', /Solo los banqueros/);
  assert.equal(B.getWithdrawal(config.guildId, r.id)?.status, 'pending');

  await H.handleBankInteraction(button(BANKER, `bk_paid:${r.id}`, [ROLE]), config);
  assert.equal(B.getWithdrawal(config.guildId, r.id)?.status, 'paid');
  assert.equal(B.balanceOf(config.guildId, ANA).total, 300_000);
  assert.equal(B.treasuryOf(config.guildId), 4_300_000);
  assert.equal(log.edits.length, 1, 'se actualiza el mensaje de la solicitud');
  assert.equal(log.dms.length, 1);

  // Segundo clic (o un banquero que llegó tarde).
  await H.handleBankInteraction(button(BANKER, `bk_paid:${r.id}`, [ROLE]), config);
  assert.match(last(log).content ?? '', /ya se resolvió/);
  assert.equal(B.balanceOf(config.guildId, ANA).total, 300_000);
  assert.equal(B.treasuryOf(config.guildId), 4_300_000);
  assert.equal(B.bankHistory(config.guildId).filter((t) => t.kind === 'withdraw').length, 1);
  assert.equal(log.dms.length, 1);
});

test('dos clics en Pagado a la vez: solo uno cobra', async () => {
  const config = guild();
  B.deposit(config, ANA, 'Ana', 1_000_000, BANKER);
  B.treasuryMove(config, 5_000_000, BANKER);
  const r = B.requestWithdrawal(config, ANA, 'Ana', 1_000_000);
  const { log, button } = env(config);
  await Promise.all([
    H.handleBankInteraction(button(BANKER, `bk_paid:${r.id}`, [ROLE]), config),
    H.handleBankInteraction(button(OTHER, `bk_paid:${r.id}`, [ROLE]), config),
  ]);
  assert.equal(B.balanceOf(config.guildId, ANA).total, 0);
  assert.equal(B.treasuryOf(config.guildId), 4_000_000);
  assert.equal(log.replies.filter((x) => /ya se resolvió/.test(x.content ?? '')).length, 1);
});

test('rechazar con motivo desde el formulario y cancelar solo quien lo pidió', async () => {
  const config = guild();
  B.deposit(config, ANA, 'Ana', 1_000_000, BANKER);
  const r1 = B.requestWithdrawal(config, ANA, 'Ana', 500_000);
  const r2 = B.requestWithdrawal(config, ANA, 'Ana', 500_000);
  const { log, button, modal } = env(config);

  await H.handleBankInteraction(button(BANKER, `bk_rej:${r1.id}`, [ROLE]), config);
  assert.equal(last(log).content, '[modal]');
  await H.handleBankInteraction(modal(BANKER, `bk_rejm:${r1.id}`, { reason: 'debes regear' }, [ROLE]), config);
  assert.equal(B.getWithdrawal(config.guildId, r1.id)?.status, 'rejected');
  assert.equal(B.getWithdrawal(config.guildId, r1.id)?.reason, 'debes regear');
  assert.match(log.dms[0], /Motivo: debes regear/);

  await H.handleBankInteraction(button(OTHER, `bk_cancel:${r2.id}`), config);
  assert.match(last(log).content ?? '', /Solo quien la pidió/);
  await H.handleBankInteraction(button(ANA, `bk_cancel:${r2.id}`), config);
  assert.equal(B.getWithdrawal(config.guildId, r2.id)?.status, 'cancelled');
  assert.deepEqual([B.balanceOf(config.guildId, ANA).total, B.balanceOf(config.guildId, ANA).held.silver], [1_000_000, 0]);
});

test('con el banco desactivado los botones no pagan, pero se puede cancelar', async () => {
  const config = guild();
  B.deposit(config, ANA, 'Ana', 1_000_000, BANKER);
  B.treasuryMove(config, 5_000_000, BANKER);
  const r = B.requestWithdrawal(config, ANA, 'Ana', 100_000);
  config.bank = { ...config.bank!, enabled: false };
  const { log, button } = env(config);
  await H.handleBankInteraction(button(BANKER, `bk_paid:${r.id}`, [ROLE]), config);
  assert.match(last(log).content ?? '', /desactivado/);
  assert.equal(B.treasuryOf(config.guildId), 5_000_000);
  await H.handleBankInteraction(button(ANA, `bk_cancel:${r.id}`), config);
  assert.equal(B.getWithdrawal(config.guildId, r.id)?.status, 'cancelled');
});

test('depositar y tesorería son solo para banqueros', async () => {
  const config = guild();
  const { log, command } = env(config);
  await H.handleBankCommand(command(ANA, 'tesoreria', { cantidad: '+5m' }), config);
  assert.match(last(log).content ?? '', /Solo los banqueros/);
  assert.equal(B.treasuryOf(config.guildId), 0);
});

test('/banco loot: solo banqueros; suma o resta loot sin tocar la tesorería', async () => {
  const config = guild();
  const { log, command } = env(config);
  const withUser = (i: ChatInputCommandInteraction) => {
    (i.options as unknown as { getUser: () => unknown }).getUser = () => ({ id: ANA, bot: false, username: 'ana', displayName: 'Ana', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' });
    return i;
  };
  await H.handleBankCommand(withUser(command(ANA, 'loot', { cantidad: '+5m' })), config);
  assert.match(last(log).content ?? '', /Solo los banqueros/);
  await H.handleBankCommand(withUser(command(BANKER, 'loot', { cantidad: '+5m', nota: 'ZvZ' }, [ROLE])), config);
  assert.match(last(log).content ?? '', /Loot de \*\*\+5\.000\.000\*\*/);
  await H.handleBankCommand(withUser(command(BANKER, 'loot', { cantidad: '-1m' }, [ROLE])), config);
  assert.deepEqual([B.balanceOf(config.guildId, ANA).loot, B.balanceOf(config.guildId, ANA).silver, B.treasuryOf(config.guildId)], [4_000_000, 0, 0]);
  await H.handleBankCommand(withUser(command(BANKER, 'loot', { cantidad: 'abc' }, [ROLE])), config);
  assert.match(last(log).content ?? '', /No entiendo esa cantidad/);
});

test('/banco retirar tipo loot: retiene el loot y al pagarlo se entrega en items sin tocar la tesorería', async () => {
  const config = guild();
  B.lootMove(config, OTHER, 'Otro', 2_000_000, BANKER);
  const { log, command, button } = env(config);
  // Pedir de más no deja enfriamiento.
  await H.handleBankCommand(command(OTHER, 'retirar', { cantidad: '2,5m', tipo: 'loot' }), config);
  assert.match(last(log).content ?? '', /tanto loot/);
  await H.handleBankCommand(command(OTHER, 'retirar', { cantidad: '1,5m', tipo: 'loot' }), config);
  const [r] = B.listWithdrawals(config.guildId, 'pending');
  assert.deepEqual([r.amount, r.currency], [1_500_000, 'loot']);
  assert.match(last(log).content ?? '', /de loot/);
  await H.handleBankInteraction(button(BANKER, `bk_paid:${r.id}`, [ROLE]), config);
  assert.equal(B.getWithdrawal(config.guildId, r.id)?.status, 'paid');
  assert.deepEqual([B.balanceOf(config.guildId, OTHER).loot, B.treasuryOf(config.guildId)], [500_000, 0]);
  assert.match(log.dms[0], /de loot \(en items\)/);
});
