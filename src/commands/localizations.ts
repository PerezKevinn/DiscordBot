/**
 * Traducciones de las descripciones de los comandos (y de las opciones fijas) para quien tiene
 * Discord en inglés o en portugués. Los nombres de los comandos no cambian, y el bot sigue
 * respondiendo en español. La clave es el texto en español de definitions.ts; si falta una,
 * Discord muestra el español.
 */
import type { RESTPostAPIApplicationCommandsJSONBody } from 'discord.js';

type Pair = [en: string, pt: string];

export const COMMAND_TEXTS: Record<string, Pair> = {
  'Idioma en el que responde el bot en este servidor': ['Language the bot replies in on this server', 'Idioma em que o bot responde neste servidor'],
  'Idioma del bot': ["The bot's language", 'Idioma do bot'],
  'Español': ['Spanish', 'Espanhol'],
  'Português': ['Portuguese', 'Português'],
  'Arma un ping de contenido (Gankeo, Grupal, Azules, Facciones, ZvZ...)': ['Set up a content ping (ganking, group, blue zones, factions, ZvZ...)', 'Monta um ping de conteúdo (gank, grupo, zonas azuis, facções, ZvZ...)'],
  'Abre el Mando del Caller de tus pings (En ruta, ¡A voz!, GG, Cancelar, puntos y loot)': ['Open the Caller controls for your pings (on the way, to voice, GG, cancel, points, loot)', 'Abre o controle do Caller dos seus pings (a caminho, para a voz, GG, cancelar, pontos, loot)'],
  'Alerta rápida en este canal mencionando a @everyone, @here o un rol': ['Quick alert in this channel mentioning @everyone, @here or a role', 'Alerta rápido neste canal mencionando @everyone, @here ou um cargo'],
  'Qué pasa: «gente de TG», «7.3 gankers», «pelea para el WB»...': ["What's up: “people for TG”, “7.3 gankers”, “fight for the WB”...", 'O que rola: “galera pra TG”, “7.3 gankers”, “luta pro WB”...'],
  'Una de las alertas guardadas en el panel web': ['One of the alerts saved in the web dashboard', 'Um dos alertas salvos no painel web'],
  'A quién mencionar (vacío = lo configurado en el panel)': ['Who to mention (empty = what the dashboard sets)', 'Quem mencionar (vazio = o definido no painel)'],
  'Mencionar a este rol en lugar del aviso configurado': ['Mention this role instead of the configured one', 'Mencionar este cargo em vez do configurado'],
  'Pone el panel fijo de Callers en este canal': ['Post the pinned Callers panel in this channel', 'Coloca o painel fixo de Callers neste canal'],
  'Abre el panel web para configurar contenidos, builds, avisos y marca': ['Open the web dashboard to set up contents, builds, notifications and branding', 'Abre o painel web para configurar conteúdos, builds, avisos e marca'],
  'Muestra el plan del servidor y qué incluye cada plan': ["Show the server's plan and what each plan includes", 'Mostra o plano do servidor e o que cada plano inclui'],
  'Vota por el bot en top.gg y otros directorios (cada 12 h) para ayudarle a crecer': ['Vote for the bot on top.gg and other lists (every 12 h) to help it grow', 'Vote no bot no top.gg e outros diretórios (a cada 12 h) para ajudá-lo a crescer'],
  'Ranking de puntos de actividad del servidor': ["The server's activity points leaderboard", 'Ranking de pontos de atividade do servidor'],
  'Temporada (vacío = la actual)': ['Season (empty = current one)', 'Temporada (vazio = a atual)'],
  'Tus puntos de actividad (o los de otro jugador) y tu puesto': ['Your activity points (or another player’s) and your rank', 'Seus pontos de atividade (ou os de outro jogador) e sua posição'],
  'Jugador a consultar (vacío = tú)': ['Player to look up (empty = you)', 'Jogador a consultar (vazio = você)'],
  'Reparto de loot de las salidas: a partes iguales del total de plata': ['Loot splits for runs: the total silver split equally', 'Divisão de loot das saídas: a prata total em partes iguais'],
  'Reparte (o corrige) el loot de una salida terminada': ['Split (or fix) the loot of a finished run', 'Divide (ou corrige) o loot de uma saída encerrada'],
  'Salida terminada con GG': ['Run finished with GG', 'Saída encerrada com GG'],
  'Plata de loot que te deben (o que le deben a otro jugador)': ['Loot silver you are owed (or another player is owed)', 'Prata de loot que te devem (ou que devem a outro jogador)'],
  'Últimos repartos de loot del servidor': ["The server's latest loot splits", 'Últimas divisões de loot do servidor'],
  'Cómo instalar y usar AO Loot Logger para registrar el loot': ['How to install and use AO Loot Logger to record loot', 'Como instalar e usar o AO Loot Logger para registrar o loot'],
  'Publicarla en el canal para que la vean todos': ['Post it in the channel so everyone can see it', 'Publicar no canal para todos verem'],
  'Ficha de un jugador de Albion: PvP, PvE, recolección y gremios': ['Albion player card: PvP, PvE, gathering and guilds', 'Ficha de um jogador do Albion: PvP, PvE, coleta e guildas'],
  'Nombre del personaje, tal cual sale en el juego': ['Character name, exactly as it appears in game', 'Nome do personagem, exatamente como aparece no jogo'],
  'Servidor de Albion (vacío = el del gremio)': ["Albion server (empty = the guild's)", 'Servidor do Albion (vazio = o da guilda)'],
  'América': ['Americas', 'Américas'],
  'Informe de un gremio rival: cuándo sale, qué armas usa, quién es peligroso y cómo nos va': [
    'Rival guild report: when they play, their weapons, their most dangerous players and our record',
    'Relatório de uma guilda rival: quando joga, armas, jogadores perigosos e nosso histórico',
  ],
  'Red de gremios MassUp: busca mercenarios, alianzas o gente entre los servidores con el bot': [
    'MassUp guild network: find mercenaries, alliances or players across servers with the bot',
    'Rede de guildas MassUp: ache mercenários, alianças ou jogadores entre servidores com o bot',
  ],
  'Publica un anuncio en la red durante 24 h': ['Post an ad on the network for 24 h', 'Publica um anúncio na rede por 24 h'],
  'Qué buscas u ofreces': ["What you're looking for or offering", 'O que você procura ou oferece'],
  'Busco mercenarios': ['Looking for mercenaries', 'Procuro mercenários'],
  'Ofrezco mercenarios': ['Offering mercenaries', 'Ofereço mercenários'],
  'Alianza o NAP': ['Alliance or NAP', 'Aliança ou NAP'],
  'Reclutamiento': ['Recruitment', 'Recrutamento'],
  'El anuncio: contenido, qué necesitas, requisitos...': ['The ad: content, what you need, requirements...', 'O anúncio: conteúdo, o que precisa, requisitos...'],
  'Cuándo: «hoy 20:00 UTC», «sábados»...': ['When: “today 20:00 UTC”, “Saturdays”...', 'Quando: “hoje 20:00 UTC”, “sábados”...'],
  'IP mínima': ['Minimum IP', 'IP mínimo'],
  'Cuántos jugadores': ['How many players', 'Quantos jogadores'],
  'Pago o reparto: «2m por cabeza», «loot a partes iguales»...': ['Pay or split: “2m each”, “loot split equally”...', 'Pagamento ou divisão: “2m por cabeça”, “loot dividido igual”...'],
  'Cierra antes de tiempo un anuncio de tu servidor': ["Close one of your server's ads early", 'Fecha antes da hora um anúncio do seu servidor'],
  'Anuncio abierto de tu servidor': ["One of your server's open ads", 'Anúncio aberto do seu servidor'],
  'Canal donde llegan los anuncios y qué tipos recibes (Gestionar servidor)': [
    'Channel where ads arrive and which types you get (Manage Server)',
    'Canal onde chegam os anúncios e quais tipos você recebe (Gerenciar servidor)',
  ],
  'Canal de la red': ['Network channel', 'Canal da rede'],
  'Dejar de recibir anuncios de la red': ['Stop receiving network ads', 'Parar de receber anúncios da rede'],
  'Nombre del gremio, tal cual sale en el juego': ['Guild name, exactly as it appears in game', 'Nome da guilda, exatamente como aparece no jogo'],
  'Europa': ['Europe', 'Europa'],
  'Asia': ['Asia', 'Ásia'],
  'Vincula tu cuenta de Discord con tu personaje de Albion (roles automáticos del gremio)': ['Link your Discord account to your Albion character (automatic guild roles)', 'Vincula sua conta do Discord ao seu personagem do Albion (cargos automáticos da guilda)'],
  'Nombre de tu personaje, tal cual sale en el juego': ['Your character name, exactly as it appears in game', 'Nome do seu personagem, exatamente como aparece no jogo'],
  'Quita el vínculo con tu personaje de Albion y los roles que te dio el bot': ['Unlink your Albion character and remove the roles the bot gave you', 'Remove o vínculo com seu personagem do Albion e os cargos que o bot te deu'],
  'Pide que te repongan el equipo de una muerte en una salida': ['Request a regear for a death during a run', 'Pede a reposição do equipamento de uma morte em uma saída'],
  'Salida en la que moriste (vacío = la busca el bot)': ['Run where you died (empty = the bot finds it)', 'Saída em que você morreu (vazio = o bot procura)'],
  'Enlace o número del evento en el killboard, si no aparece en la lista': ["Killboard event link or number, if it's not in the list", 'Link ou número do evento no killboard, se não aparecer na lista'],
  'Comparte o importa compos con sus builds usando un código': ['Share or import comps with their builds using a code', 'Compartilhe ou importe comps com as builds usando um código'],
  'Genera el código de uno de tus contenidos (roles, cupos, builds y swaps)': ['Generate the code for one of your contents (roles, slots, builds and swaps)', 'Gera o código de um dos seus conteúdos (funções, vagas, builds e swaps)'],
  'Contenido a compartir': ['Content to share', 'Conteúdo a compartilhar'],
  'Publicarlo en este canal con la tarjeta de builds': ['Post it in this channel with the builds card', 'Publicar neste canal com o cartão de builds'],
  'Mira la compo de un código antes de importarla': ["Preview a code's comp before importing it", 'Veja a comp de um código antes de importar'],
  'Código, p. ej. MU-7KQ3-PX9A': ['Code, e.g. MU-7KQ3-PX9A', 'Código, ex.: MU-7KQ3-PX9A'],
  'Importa la compo de un código (Gestionar servidor)': ["Import a code's comp (Manage Server)", 'Importa a comp de um código (Gerenciar servidor)'],
  'Contenido a sustituir (vacío = crear uno nuevo)': ['Content to replace (empty = create a new one)', 'Conteúdo a substituir (vazio = criar um novo)'],
  'Rutas por el mapa de Albion con los portales de Avalon que registra el gremio': ["Routes across Albion's map using the Avalon portals your guild logs", 'Rotas pelo mapa do Albion com os portais de Avalon que a guilda registra'],
  'Calcula la ruta con menos saltos entre dos zonas o hacia el HO, el continente real…': ['Find the route with the fewest jumps between two zones, or to the HO, the Royal Continent…', 'Calcula a rota com menos saltos entre duas zonas ou até o HO, o continente real…'],
  'Zona de salida (o el HO)': ['Starting zone (or the HO)', 'Zona de saída (ou o HO)'],
  'Zona de destino, el HO, el continente real, una ciudad real…': ['Destination zone, the HO, the Royal Continent, a royal city…', 'Zona de destino, o HO, o continente real, uma cidade real…'],
  'No pasar por zonas rojas ni negras': ['Avoid red and black zones', 'Não passar por zonas vermelhas nem pretas'],
  'Publicar la ruta en el canal de rutas para todo el gremio': ['Post the route in the routes channel for the whole guild', 'Publicar a rota no canal de rotas para toda a guilda'],
  'Registra un portal de los Caminos de Avalon y cuándo se cierra': ['Log a Roads of Avalon portal and when it closes', 'Registra um portal das Estradas de Avalon e quando ele fecha'],
  'Zona donde está el portal': ['Zone where the portal is', 'Zona onde está o portal'],
  'Zona a la que lleva': ['Zone it leads to', 'Zona para onde leva'],
  'Tiempo que le queda, como en el juego: 3h20, 3:20 o 45m': ['Time left, as shown in game: 3h20, 3:20 or 45m', 'Tempo restante, como no jogo: 3h20, 3:20 ou 45m'],
  'Quita un portal mal registrado': ['Remove a wrongly logged portal', 'Remove um portal registrado errado'],
  'Portal a quitar': ['Portal to remove', 'Portal a remover'],
  'Lista los portales activos del gremio': ["List the guild's active portals", 'Lista os portais ativos da guilda'],
  'Canal fijo, quién registra portales y el HO (Gestionar servidor)': ['Pinned channel, who logs portals and the HO (Manage Server)', 'Canal fixo, quem registra portais e o HO (Gerenciar servidor)'],
  'Canal del tablero de portales y las rutas publicadas': ['Channel for the portal board and posted routes', 'Canal do quadro de portais e das rotas publicadas'],
  'Rol que registra portales (@everyone = todos)': ['Role that logs portals (@everyone = everyone)', 'Cargo que registra portais (@everyone = todos)'],
  'Zona donde está el HO del gremio': ["Zone where the guild's HO is", 'Zona onde fica o HO da guilda'],
  'Gestiona el ticket de este canal': ["Manage this channel's ticket", 'Gerencia o ticket deste canal'],
  'Da acceso a este ticket a otro miembro (staff)': ['Give another member access to this ticket (staff)', 'Dá acesso a este ticket a outro membro (staff)'],
  'Miembro a añadir': ['Member to add', 'Membro a adicionar'],
  'Quita a un miembro de este ticket (staff)': ['Remove a member from this ticket (staff)', 'Remove um membro deste ticket (staff)'],
  'Miembro a quitar': ['Member to remove', 'Membro a remover'],
  'Cambia el nombre del canal del ticket (staff)': ["Rename the ticket's channel (staff)", 'Muda o nome do canal do ticket (staff)'],
  'Nuevo nombre': ['New name', 'Novo nome'],
  'Cierra este ticket y guarda la transcripción': ['Close this ticket and save the transcript', 'Fecha este ticket e salva a transcrição'],
  'Motivo del cierre': ['Reason for closing', 'Motivo do fechamento'],
  'Banco del gremio: tu plata y tu loot, retiros y tesorería': ['Guild bank: your silver and your loot, withdrawals and treasury', 'Banco da guilda: sua prata e seu loot, saques e tesouraria'],
  'Tu saldo (o el de otro jugador): plata, loot, total y puesto': ['Your balance (or another player\'s): silver, loot, total and rank', 'Seu saldo (ou o de outro jogador): prata, loot, total e posição'],
  'Miembros con más plata en el banco del gremio': ['Members with the most silver in the guild bank', 'Membros com mais prata no banco da guilda'],
  'Tus últimos movimientos (los de otro jugador: solo banqueros)': ['Your latest transactions (another player\'s: bankers only)', 'Suas últimas movimentações (as de outro jogador: só banqueiros)'],
  'Pide sacar plata o loot: un banquero te lo entrega en el juego': ['Request a silver or loot withdrawal: a banker hands it to you in game', 'Pede um saque de prata ou loot: um banqueiro te entrega no jogo'],
  'Cantidad (2500000, 2,5m, 800k…)': ['Amount (2500000, 2.5m, 800k…)', 'Quantia (2500000, 2,5m, 800k…)'],
  'Plata (por defecto) o loot': ['Silver (default) or loot', 'Prata (padrão) ou loot'],
  'Plata (se paga en plata)': ['Silver (paid in silver)', 'Prata (paga em prata)'],
  'Loot (se paga con items)': ['Loot (paid with items)', 'Loot (pago com itens)'],
  '[Banquero] Suma o resta loot a un miembro (se paga con items en el juego)': ['[Banker] Add or remove loot for a member (paid with items in game)', '[Banqueiro] Soma ou subtrai loot de um membro (pago com itens no jogo)'],
  'Miembro': ['Member', 'Membro'],
  'Cantidad de plata (2500000, 2,5m, 800k…)': ['Amount of silver (2500000, 2.5m, 800k…)', 'Quantia de prata (2500000, 2,5m, 800k…)'],
  'Pasa plata o loot de tu saldo a otro miembro': ['Send silver or loot from your balance to another member', 'Passa prata ou loot do seu saldo para outro membro'],
  'Miembro que la recibe': ['Member who receives it', 'Membro que recebe'],
  'Nota que se guarda en el historial': ['Note saved in the history', 'Nota que fica no histórico'],
  '[Banquero] Registra plata que un miembro entregó en el juego (suma a su plata)': ['[Banker] Record silver a member handed over in game (adds to their silver)', '[Banqueiro] Registra prata que um membro entregou no jogo (soma à prata dele)'],
  'Miembro que deposita': ['Member making the deposit', 'Membro que deposita'],
  '[Banquero] Suma o resta plata al saldo de un miembro': ["[Banker] Add or remove silver from a member's balance", '[Banqueiro] Soma ou subtrai prata do saldo de um membro'],
  'Miembro a ajustar': ['Member to adjust', 'Membro a ajustar'],
  'Con signo: +500k suma, -1,5m resta': ['With a sign: +500k adds, -1.5m subtracts', 'Com sinal: +500k soma, -1,5m subtrai'],
  'Plata del gremio; los banqueros registran ingresos y gastos': ["The guild's silver; bankers record income and expenses", 'Prata da guilda; os banqueiros registram entradas e gastos'],
  '[Banquero] +5m para un ingreso, -800k para un gasto': ['[Banker] +5m for income, -800k for an expense', '[Banqueiro] +5m para uma entrada, -800k para um gasto'],
  'Canjea un código de plan para este servidor': ['Redeem a plan code for this server', 'Resgata um código de plano para este servidor'],
  'Código, ej: MASS-ABCD-EFGH': ['Code, e.g. MASS-ABCD-EFGH', 'Código, ex.: MASS-ABCD-EFGH'],
};

/** Textos que Discord no muestra traducidos (comandos del dueño, solo en su servidor). */
const SKIP = new Set(['@everyone', '@here', '[Dueño del bot] Cambia el plan de un servidor', 'ID del servidor', 'Plan', 'Aprendiz (gratis)', 'Adepto', 'Maestro', 'Anciano', 'Días del plan (vacío = de por vida)']);

const locales = (es: string) => {
  const tr = COMMAND_TEXTS[es];
  return tr ? { 'en-US': tr[0], 'en-GB': tr[0], 'pt-BR': tr[1] } : undefined;
};

interface Localizable {
  description?: string;
  description_localizations?: Record<string, string> | null;
  choices?: Array<{ name: string; name_localizations?: Record<string, string> | null }>;
  options?: Localizable[];
}

function walk(o: Localizable): void {
  const d = o.description ? locales(o.description) : undefined;
  if (d) o.description_localizations = d;
  for (const c of o.choices ?? []) {
    const n = locales(c.name);
    if (n) c.name_localizations = n;
  }
  for (const x of o.options ?? []) walk(x);
}

/** Añade las traducciones a los comandos ya convertidos a JSON. */
export function localizeCommands<T extends RESTPostAPIApplicationCommandsJSONBody>(commands: T[]): T[] {
  for (const c of commands) walk(c as unknown as Localizable);
  return commands;
}

/** Textos de los comandos sin traducción (para el test). */
export function missingTexts(commands: RESTPostAPIApplicationCommandsJSONBody[]): string[] {
  const out: string[] = [];
  const visit = (o: Localizable) => {
    if (o.description && !COMMAND_TEXTS[o.description] && !SKIP.has(o.description)) out.push(o.description);
    for (const c of o.choices ?? []) if (!COMMAND_TEXTS[c.name] && !SKIP.has(c.name)) out.push(c.name);
    for (const x of o.options ?? []) visit(x);
  };
  for (const c of commands) visit(c as unknown as Localizable);
  return out;
}
