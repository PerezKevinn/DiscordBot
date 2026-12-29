/** Votos de los directorios de bots. */
import { isValidVoteAuth, parseVote, recordVote, webhookSecret } from '../../utils/botLists';
import { PanelContext } from '../context';

export function registerVoteRoutes({ app }: PanelContext) {
  // ---------- Votos de los directorios de bots (top.gg, discordbotlist.com) ----------
  // Cada directorio manda la clave configurada en su web en la cabecera Authorization.
  for (const site of ['topgg', 'dbl'] as const) {
    app.post(`/webhooks/${site}`, { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
      const secret = webhookSecret(site);
      if (!secret) return reply.status(404).send('votos desactivados');
      if (!isValidVoteAuth(req.headers.authorization, secret)) return reply.status(401).send('no autorizado');
      const vote = parseVote(site, req.body);
      if (!vote) return reply.status(400).send('voto no válido');
      if (!vote.test) recordVote(site, vote.userId);
      console.log(`🗳️ Voto ${vote.test ? 'de prueba ' : ''}en ${site} de ${vote.userId}`);
      return reply.send('ok');
    });
  }
}
