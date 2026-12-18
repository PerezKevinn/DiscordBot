/**
 * Registro de tickets: aviso de apertura y cierre en el canal de registro y transcripción.
 */
import { AttachmentBuilder, ChannelType, Client, Message } from 'discord.js';
import { GuildConfig } from '../../types/ping';
import { SERVER_LABEL } from '../../utils/albion';
import { botBrandName, getLimits } from '../../utils/plans';
import { Ticket, ticketNumber } from '../../utils/tickets';
import { baseEmbed, UI_COLORS } from '../../utils/ui';
import { TicketChannel, ticketSettings } from './common';

// ---------- Registro y transcripción ----------

export async function logEvent(client: Client, config: GuildConfig, ticket: Ticket, event: 'open' | 'close', channel?: TicketChannel) {
  const logId = ticketSettings(config).logChannelId;
  if (!logId) return;
  try {
    const log = await client.channels.fetch(logId).catch(() => null);
    if (!log || log.type !== ChannelType.GuildText) return;
    const embed = baseEmbed(config, 'Registro de tickets')
      .setColor(event === 'open' ? UI_COLORS.success : UI_COLORS.muted)
      .setTitle(`${event === 'open' ? '📬 Abierto' : '🔒 Cerrado'} · ${ticket.typeName} #${ticketNumber(ticket.number)}`)
      .addFields(
        { name: 'Autor', value: `<@${ticket.userId}>`, inline: true },
        { name: 'Canal', value: `<#${ticket.channelId}>`, inline: true }
      );
    if (ticket.albion) embed.addFields({ name: 'Personaje', value: `${ticket.albion.name} · ${SERVER_LABEL[ticket.albion.server]}`, inline: true });
    const files: AttachmentBuilder[] = [];
    if (event === 'close') {
      if (ticket.claimedBy) embed.addFields({ name: 'Atendió', value: `<@${ticket.claimedBy}>`, inline: true });
      embed.addFields({ name: 'Cerró', value: `<@${ticket.closedBy}>`, inline: true });
      if (ticket.decision) embed.addFields({ name: 'Decisión', value: ticket.decision.result === 'accepted' ? '✅ Aceptado' : '❌ Rechazado', inline: true });
      if (ticket.closeReason) embed.addFields({ name: 'Motivo', value: ticket.closeReason.slice(0, 1024) });
      if (channel) {
        const html = getLimits(config).htmlTranscripts;
        const messages = await fetchAllMessages(channel);
        const body = html ? transcriptHtml(config, ticket, messages) : transcriptText(ticket, messages);
        files.push(new AttachmentBuilder(Buffer.from(body, 'utf-8'), { name: `ticket-${ticketNumber(ticket.number)}.${html ? 'html' : 'txt'}` }));
        embed.addFields({ name: 'Mensajes', value: String(messages.length), inline: true });
      }
    }
    await log.send({ embeds: [embed], files, allowedMentions: { parse: [] } });
  } catch (err) {
    console.warn(`[${config.guildId}] Registro de tickets:`, (err as Error).message);
  }
}

// Hasta 2000 mensajes, del más antiguo al más nuevo.
async function fetchAllMessages(channel: TicketChannel): Promise<Message[]> {
  const out: Message[] = [];
  let before: string | undefined;
  for (let i = 0; i < 20; i++) {
    const batch = await channel.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!batch || batch.size === 0) break;
    out.push(...batch.values());
    before = batch.last()?.id;
    if (batch.size < 100) break;
  }
  return out.reverse();
}

function messageText(m: Message): string {
  const parts = [m.cleanContent];
  for (const e of m.embeds) parts.push([e.title, e.description, ...e.fields.map((f) => `${f.name}: ${f.value}`)].filter(Boolean).join('\n'));
  for (const a of m.attachments.values()) parts.push(`[Adjunto] ${a.name}: ${a.url}`);
  return parts.filter(Boolean).join('\n');
}

function transcriptText(ticket: Ticket, messages: Message[]): string {
  const head = [
    `Ticket #${ticketNumber(ticket.number)} · ${ticket.typeName}`,
    `Autor: ${ticket.userName} (${ticket.userId})`,
    `Abierto: ${new Date(ticket.createdAt).toISOString()}`,
    `Cerrado: ${ticket.closedAt ? new Date(ticket.closedAt).toISOString() : '-'}`,
    '',
  ];
  const lines = messages.map((m) => `[${m.createdAt.toISOString().replace('T', ' ').slice(0, 16)}] ${m.author.tag}: ${messageText(m)}`);
  return [...head, ...lines].join('\n');
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function transcriptHtml(config: GuildConfig, ticket: Ticket, messages: Message[]): string {
  const gold = `#${config.colors.embedHex.toString(16).padStart(6, '0')}`;
  const rows = messages
    .map((m) => {
      const avatar = escHtml(m.author.displayAvatarURL({ size: 64 }));
      const text = escHtml(messageText(m)).replace(/\n/g, '<br>');
      return `<div class="msg"><img src="${avatar}" alt=""><div><b>${escHtml(m.member?.displayName ?? m.author.username)}</b><span>${escHtml(m.createdAt.toISOString().replace('T', ' ').slice(0, 16))} UTC</span><p>${text || '<i>(sin texto)</i>'}</p></div></div>`;
    })
    .join('\n');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ticket #${ticketNumber(ticket.number)}</title>
<style>body{margin:0;background:#0f0f13;color:#ddd;font:15px/1.45 system-ui,sans-serif}header{padding:20px 24px;border-bottom:2px solid ${gold};background:#16161c}h1{margin:0;color:${gold};font-size:20px}header p{margin:4px 0 0;color:#999}.msg{display:flex;gap:12px;padding:10px 24px}.msg:hover{background:#16161c}.msg img{width:40px;height:40px;border-radius:50%}.msg b{color:#fff;margin-right:8px}.msg span{color:#777;font-size:12px}.msg p{margin:2px 0 0;white-space:normal;word-break:break-word}</style></head>
<body><header><h1>${escHtml(ticket.typeName)} · #${ticketNumber(ticket.number)}</h1><p>${escHtml(ticket.userName)} · ${messages.length} mensajes · ${escHtml(botBrandName())}</p></header>
${rows}
</body></html>`;
}
