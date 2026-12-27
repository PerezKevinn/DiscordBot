/**
 * Definición de los comandos de barra. Se registran en src/index.ts y se atienden en
 * src/handlers/interactionHandler.ts. setDefaultMemberPermissions es solo el valor por defecto:
 * los administradores de cada servidor pueden cambiarlo en Ajustes > Integraciones.
 */
import { ChannelType, PermissionFlagsBits, SlashCommandBuilder, SlashCommandStringOption } from 'discord.js';
import { localizeCommands } from './localizations';

/** Saldo del banco del que sale un retiro o una transferencia. */
const bankCurrencyOption = (o: SlashCommandStringOption) =>
  o
    .setName('tipo')
    .setDescription('Plata (por defecto) o loot')
    .addChoices({ name: 'Plata (se paga en plata)', value: 'silver' }, { name: 'Loot (se paga con items)', value: 'loot' });

/** Comandos públicos; se registran globalmente, en todos los servidores. */
export const publicCommands = [
  new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Arma un ping de contenido (Gankeo, Grupal, Azules, Facciones, ZvZ...)')
    .setDMPermission(false),

  new SlashCommandBuilder()
    .setName('alerta')
    .setDescription('Alerta rápida en este canal mencionando a @everyone, @here o un rol')
    .setDMPermission(false)
    .addStringOption((o) => o.setName('plantilla').setDescription('Una de las alertas guardadas en el panel web').setAutocomplete(true))
    .addStringOption((o) =>
      o.setName('mensaje').setDescription('Qué pasa: «gente de TG», «7.3 gankers», «pelea para el WB»...').setMaxLength(1500)
    )
    .addStringOption((o) =>
      o
        .setName('aviso')
        .setDescription('A quién mencionar (vacío = lo configurado en el panel)')
        .addChoices({ name: '@everyone', value: 'everyone' }, { name: '@here', value: 'here' })
    )
    .addRoleOption((o) => o.setName('rol').setDescription('Mencionar a este rol en lugar del aviso configurado')),

  new SlashCommandBuilder()
    .setName('mando')
    .setDescription('Abre el Mando del Caller de tus pings (En ruta, ¡A voz!, GG, Cancelar, puntos y loot)')
    .setDMPermission(false),

  new SlashCommandBuilder()
    .setName('panel-ping')
    .setDescription('Pone el panel fijo de Callers en este canal')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setDMPermission(false),

  new SlashCommandBuilder()
    .setName('panel')
    .setDescription('Abre el panel web para configurar contenidos, builds, avisos y marca')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),

  new SlashCommandBuilder()
    .setName('plan')
    .setDescription('Muestra el plan del servidor y qué incluye cada plan')
    .setDMPermission(false),

  new SlashCommandBuilder()
    .setName('idioma')
    .setDescription('Idioma en el que responde el bot en este servidor')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) =>
      o
        .setName('idioma')
        .setDescription('Idioma del bot')
        .setRequired(true)
        .addChoices({ name: 'Español', value: 'es' }, { name: 'Português', value: 'pt' })
    ),

  new SlashCommandBuilder()
    .setName('votar')
    .setDescription('Vota por el bot en top.gg y otros directorios (cada 12 h) para ayudarle a crecer')
    .setDMPermission(false),

  new SlashCommandBuilder()
    .setName('ranking')
    .setDescription('Ranking de puntos de actividad del servidor')
    .setDMPermission(false)
    .addStringOption((o) => o.setName('temporada').setDescription('Temporada (vacío = la actual)').setAutocomplete(true)),

  new SlashCommandBuilder()
    .setName('puntos')
    .setDescription('Tus puntos de actividad (o los de otro jugador) y tu puesto')
    .setDMPermission(false)
    .addUserOption((o) => o.setName('jugador').setDescription('Jugador a consultar (vacío = tú)')),

  new SlashCommandBuilder()
    .setName('loot')
    .setDescription('Reparto de loot de las salidas: a partes iguales del total de plata')
    .addSubcommand((s) =>
      s
        .setName('repartir')
        .setDescription('Reparte (o corrige) el loot de una salida terminada')
        .addStringOption((o) => o.setName('salida').setDescription('Salida terminada con GG').setRequired(true).setAutocomplete(true))
    )
    .addSubcommand((s) =>
      s
        .setName('pendientes')
        .setDescription('Plata de loot que te deben (o que le deben a otro jugador)')
        .addUserOption((o) => o.setName('jugador').setDescription('Jugador a consultar (vacío = tú)'))
    )
    .addSubcommand((s) => s.setName('historial').setDescription('Últimos repartos de loot del servidor'))
    .addSubcommand((s) =>
      s
        .setName('guia')
        .setDescription('Cómo instalar y usar AO Loot Logger para registrar el loot')
        .addBooleanOption((o) => o.setName('publicar').setDescription('Publicarla en el canal para que la vean todos'))
    ),
  new SlashCommandBuilder()
    .setName('banco')
    .setDescription('Banco del gremio: tu plata y tu loot, retiros y tesorería')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('saldo')
        .setDescription('Tu saldo (o el de otro jugador): plata, loot, total y puesto')
        .addUserOption((o) => o.setName('jugador').setDescription('Jugador a consultar (vacío = tú)'))
    )
    .addSubcommand((s) => s.setName('ranking').setDescription('Miembros con más plata en el banco del gremio'))
    .addSubcommand((s) =>
      s
        .setName('historial')
        .setDescription('Tus últimos movimientos (los de otro jugador: solo banqueros)')
        .addUserOption((o) => o.setName('jugador').setDescription('Jugador a consultar (vacío = tú)'))
    )
    .addSubcommand((s) =>
      s
        .setName('retirar')
        .setDescription('Pide sacar plata o loot: un banquero te lo entrega en el juego')
        .addStringOption((o) => o.setName('cantidad').setDescription('Cantidad (2500000, 2,5m, 800k…)').setRequired(true).setMaxLength(30))
        .addStringOption((o) => bankCurrencyOption(o))
    )
    .addSubcommand((s) =>
      s
        .setName('transferir')
        .setDescription('Pasa plata o loot de tu saldo a otro miembro')
        .addUserOption((o) => o.setName('jugador').setDescription('Miembro que la recibe').setRequired(true))
        .addStringOption((o) => o.setName('cantidad').setDescription('Cantidad (2500000, 2,5m, 800k…)').setRequired(true).setMaxLength(30))
        .addStringOption((o) => bankCurrencyOption(o))
        .addStringOption((o) => o.setName('nota').setDescription('Nota que se guarda en el historial').setMaxLength(120))
    )
    .addSubcommand((s) =>
      s
        .setName('depositar')
        .setDescription('[Banquero] Registra plata que un miembro entregó en el juego (suma a su plata)')
        .addUserOption((o) => o.setName('jugador').setDescription('Miembro que deposita').setRequired(true))
        .addStringOption((o) => o.setName('cantidad').setDescription('Cantidad de plata (2500000, 2,5m, 800k…)').setRequired(true).setMaxLength(30))
        .addStringOption((o) => o.setName('nota').setDescription('Nota que se guarda en el historial').setMaxLength(120))
    )
    .addSubcommand((s) =>
      s
        .setName('loot')
        .setDescription('[Banquero] Suma o resta loot a un miembro (se paga con items en el juego)')
        .addUserOption((o) => o.setName('jugador').setDescription('Miembro').setRequired(true))
        .addStringOption((o) => o.setName('cantidad').setDescription('Con signo: +500k suma, -1,5m resta').setRequired(true).setMaxLength(30))
        .addStringOption((o) => o.setName('nota').setDescription('Nota que se guarda en el historial').setMaxLength(120))
    )
    .addSubcommand((s) =>
      s
        .setName('ajustar')
        .setDescription('[Banquero] Suma o resta plata al saldo de un miembro')
        .addUserOption((o) => o.setName('jugador').setDescription('Miembro a ajustar').setRequired(true))
        .addStringOption((o) => o.setName('cantidad').setDescription('Con signo: +500k suma, -1,5m resta').setRequired(true).setMaxLength(30))
        .addStringOption((o) => o.setName('nota').setDescription('Nota que se guarda en el historial').setMaxLength(120))
    )
    .addSubcommand((s) =>
      s
        .setName('tesoreria')
        .setDescription('Plata del gremio; los banqueros registran ingresos y gastos')
        .addStringOption((o) => o.setName('cantidad').setDescription('[Banquero] +5m para un ingreso, -800k para un gasto').setMaxLength(30))
        .addStringOption((o) => o.setName('nota').setDescription('Nota que se guarda en el historial').setMaxLength(120))
    ),
  new SlashCommandBuilder()
    .setName('stats')
    .setDescription('Ficha de un jugador de Albion: PvP, PvE, recolección y gremios')
    .setDMPermission(false)
    .addStringOption((o) =>
      o.setName('personaje').setDescription('Nombre del personaje, tal cual sale en el juego').setRequired(true).setMinLength(3).setMaxLength(16)
    )
    .addStringOption((o) =>
      o
        .setName('servidor')
        .setDescription('Servidor de Albion (vacío = el del gremio)')
        .addChoices({ name: 'América', value: 'americas' }, { name: 'Europa', value: 'europe' }, { name: 'Asia', value: 'asia' })
    ),

  new SlashCommandBuilder()
    .setName('rival')
    .setDescription('Informe de un gremio rival: cuándo sale, qué armas usa, quién es peligroso y cómo nos va')
    .setDMPermission(false)
    .addStringOption((o) => o.setName('gremio').setDescription('Nombre del gremio, tal cual sale en el juego').setRequired(true).setMinLength(2).setMaxLength(40))
    .addStringOption((o) =>
      o
        .setName('servidor')
        .setDescription('Servidor de Albion (vacío = el del gremio)')
        .addChoices({ name: 'América', value: 'americas' }, { name: 'Europa', value: 'europe' }, { name: 'Asia', value: 'asia' })
    ),

  new SlashCommandBuilder()
    .setName('red')
    .setDescription('Red de gremios MassUp: busca mercenarios, alianzas o gente entre los servidores con el bot')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('publicar')
        .setDescription('Publica un anuncio en la red durante 24 h')
        .addStringOption((o) =>
          o
            .setName('tipo')
            .setDescription('Qué buscas u ofreces')
            .setRequired(true)
            .addChoices(
              { name: 'Busco mercenarios', value: 'mercs_wanted' },
              { name: 'Ofrezco mercenarios', value: 'mercs_offer' },
              { name: 'Alianza o NAP', value: 'alliance' },
              { name: 'Reclutamiento', value: 'recruit' }
            )
        )
        .addStringOption((o) => o.setName('mensaje').setDescription('El anuncio: contenido, qué necesitas, requisitos...').setRequired(true).setMinLength(10).setMaxLength(1000))
        .addStringOption((o) => o.setName('hora').setDescription('Cuándo: «hoy 20:00 UTC», «sábados»...').setMaxLength(60))
        .addIntegerOption((o) => o.setName('ip_minima').setDescription('IP mínima').setMinValue(400).setMaxValue(2000))
        .addIntegerOption((o) => o.setName('plazas').setDescription('Cuántos jugadores').setMinValue(1).setMaxValue(300))
        .addStringOption((o) => o.setName('pago').setDescription('Pago o reparto: «2m por cabeza», «loot a partes iguales»...').setMaxLength(60))
    )
    .addSubcommand((s) =>
      s
        .setName('cerrar')
        .setDescription('Cierra antes de tiempo un anuncio de tu servidor')
        .addStringOption((o) => o.setName('anuncio').setDescription('Anuncio abierto de tu servidor').setRequired(true).setAutocomplete(true))
    )
    .addSubcommand((s) =>
      s
        .setName('configurar')
        .setDescription('Canal donde llegan los anuncios y qué tipos recibes (Gestionar servidor)')
        .addChannelOption((o) => o.setName('canal').setDescription('Canal de la red').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addBooleanOption((o) => o.setName('desactivar').setDescription('Dejar de recibir anuncios de la red'))
    ),

  new SlashCommandBuilder()
    .setName('vincular')
    .setDescription('Vincula tu cuenta de Discord con tu personaje de Albion (roles automáticos del gremio)')
    .setDMPermission(false)
    .addStringOption((o) =>
      o.setName('personaje').setDescription('Nombre de tu personaje, tal cual sale en el juego').setRequired(true).setMinLength(3).setMaxLength(16)
    )
    .addStringOption((o) =>
      o
        .setName('servidor')
        .setDescription('Servidor de Albion (vacío = el del gremio)')
        .addChoices({ name: 'América', value: 'americas' }, { name: 'Europa', value: 'europe' }, { name: 'Asia', value: 'asia' })
    ),

  new SlashCommandBuilder()
    .setName('desvincular')
    .setDescription('Quita el vínculo con tu personaje de Albion y los roles que te dio el bot')
    .setDMPermission(false),

  new SlashCommandBuilder()
    .setName('regear')
    .setDescription('Pide que te repongan el equipo de una muerte en una salida')
    .setDMPermission(false)
    .addStringOption((o) => o.setName('salida').setDescription('Salida en la que moriste (vacío = la busca el bot)').setAutocomplete(true))
    .addStringOption((o) => o.setName('evento').setDescription('Enlace o número del evento en el killboard, si no aparece en la lista').setMaxLength(120)),

  new SlashCommandBuilder()
    .setName('compo')
    .setDescription('Comparte o importa compos con sus builds usando un código')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('compartir')
        .setDescription('Genera el código de uno de tus contenidos (roles, cupos, builds y swaps)')
        .addStringOption((o) => o.setName('contenido').setDescription('Contenido a compartir').setRequired(true).setAutocomplete(true))
        .addBooleanOption((o) => o.setName('publicar').setDescription('Publicarlo en este canal con la tarjeta de builds'))
    )
    .addSubcommand((s) =>
      s
        .setName('ver')
        .setDescription('Mira la compo de un código antes de importarla')
        .addStringOption((o) => o.setName('codigo').setDescription('Código, p. ej. MU-7KQ3-PX9A').setRequired(true).setMaxLength(20))
    )
    .addSubcommand((s) =>
      s
        .setName('importar')
        .setDescription('Importa la compo de un código (Gestionar servidor)')
        .addStringOption((o) => o.setName('codigo').setDescription('Código, p. ej. MU-7KQ3-PX9A').setRequired(true).setMaxLength(20))
        .addStringOption((o) => o.setName('sustituir').setDescription('Contenido a sustituir (vacío = crear uno nuevo)').setAutocomplete(true))
    ),

  new SlashCommandBuilder()
    .setName('ruta')
    .setDescription('Rutas por el mapa de Albion con los portales de Avalon que registra el gremio')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('buscar')
        .setDescription('Calcula la ruta con menos saltos entre dos zonas o hacia el HO, el continente real…')
        .addStringOption((o) => o.setName('desde').setDescription('Zona de salida (o el HO)').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('hasta').setDescription('Zona de destino, el HO, el continente real, una ciudad real…').setRequired(true).setAutocomplete(true))
        .addBooleanOption((o) => o.setName('evitar_peligro').setDescription('No pasar por zonas rojas ni negras'))
        .addBooleanOption((o) => o.setName('publicar').setDescription('Publicar la ruta en el canal de rutas para todo el gremio'))
    )
    .addSubcommand((s) =>
      s
        .setName('portal')
        .setDescription('Registra un portal de los Caminos de Avalon y cuándo se cierra')
        .addStringOption((o) => o.setName('desde').setDescription('Zona donde está el portal').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('hasta').setDescription('Zona a la que lleva').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('tiempo').setDescription('Tiempo que le queda, como en el juego: 3h20, 3:20 o 45m').setRequired(true).setMaxLength(10))
    )
    .addSubcommand((s) =>
      s
        .setName('quitar')
        .setDescription('Quita un portal mal registrado')
        .addStringOption((o) => o.setName('portal').setDescription('Portal a quitar').setRequired(true).setAutocomplete(true))
    )
    .addSubcommand((s) => s.setName('portales').setDescription('Lista los portales activos del gremio'))
    .addSubcommand((s) =>
      s
        .setName('configurar')
        .setDescription('Canal fijo, quién registra portales y el HO (Gestionar servidor)')
        .addChannelOption((o) => o.setName('canal').setDescription('Canal del tablero de portales y las rutas publicadas').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addRoleOption((o) => o.setName('rol').setDescription('Rol que registra portales (@everyone = todos)'))
        .addStringOption((o) => o.setName('ho').setDescription('Zona donde está el HO del gremio').setAutocomplete(true))
    ),

  new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Gestiona el ticket de este canal')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('añadir')
        .setDescription('Da acceso a este ticket a otro miembro (staff)')
        .addUserOption((o) => o.setName('usuario').setDescription('Miembro a añadir').setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('quitar')
        .setDescription('Quita a un miembro de este ticket (staff)')
        .addUserOption((o) => o.setName('usuario').setDescription('Miembro a quitar').setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('renombrar')
        .setDescription('Cambia el nombre del canal del ticket (staff)')
        .addStringOption((o) => o.setName('nombre').setDescription('Nuevo nombre').setRequired(true).setMaxLength(90))
    )
    .addSubcommand((s) =>
      s
        .setName('cerrar')
        .setDescription('Cierra este ticket y guarda la transcripción')
        .addStringOption((o) => o.setName('motivo').setDescription('Motivo del cierre').setMaxLength(500))
    ),

  new SlashCommandBuilder()
    .setName('canjear')
    .setDescription('Canjea un código de plan para este servidor')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addStringOption((o) =>
      o.setName('codigo').setDescription('Código, ej: MASS-ABCD-EFGH').setRequired(true).setMinLength(8).setMaxLength(32)
    ),
].map((c) => c.toJSON());

// Descripciones en inglés y portugués para quien tiene Discord en esos idiomas (ver localizations.ts).
localizeCommands(publicCommands);

/** Comandos del dueño del bot; solo se registran en su servidor (GUILD_ID). */
export const ownerCommands = [
  new SlashCommandBuilder()
    .setName('red-admin')
    .setDescription('[Dueño del bot] Modera la red de gremios')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('vetar')
        .setDescription('Saca a un servidor de la red y retira sus anuncios')
        .addStringOption((o) => o.setName('servidor').setDescription('ID del servidor').setRequired(true))
        .addStringOption((o) => o.setName('motivo').setDescription('Motivo (solo para ti)').setMaxLength(200))
    )
    .addSubcommand((s) =>
      s
        .setName('permitir')
        .setDescription('Quita el veto a un servidor')
        .addStringOption((o) => o.setName('servidor').setDescription('ID del servidor').setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('quitar')
        .setDescription('Retira un anuncio de la red')
        .addStringOption((o) => o.setName('anuncio').setDescription('Id del anuncio (R-XXXXXX)').setRequired(true))
    ),
  new SlashCommandBuilder()
    .setName('plan-admin')
    .setDescription('[Dueño del bot] Cambia el plan de un servidor')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addStringOption((o) => o.setName('servidor').setDescription('ID del servidor').setRequired(true))
    .addStringOption((o) =>
      o
        .setName('plan')
        .setDescription('Plan')
        .setRequired(true)
        .addChoices(
          { name: 'Aprendiz (gratis)', value: 'free' },
          { name: 'Adepto', value: 'adept' },
          { name: 'Maestro', value: 'master' },
          { name: 'Anciano', value: 'elder' }
        )
    )
    .addIntegerOption((o) =>
      o.setName('dias').setDescription('Días del plan (vacío = de por vida)').setMinValue(1).setMaxValue(3650)
    ),
].map((c) => c.toJSON());
