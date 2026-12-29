/** Pagos con Mercado Pago (COP) y Polar (USD): compra, avisos firmados y revisión periódica. */
import { FastifyRequest } from 'fastify';
import { botBrandName, hasTimedPremium, premiumPackages, tierLabel, timedTier } from '../../utils/plans';
import {
  checkAccount,
  createPreference,
  credentialsMismatch,
  getPayment,
  isForeignAccountNotice,
  isValidSignature,
  mapStatus,
  mercadoPagoEnv,
  MpPayment,
  searchPayments,
} from '../../payments/mercadopago';
import {
  checkPolarSetup,
  createPolarCheckout,
  getPolarCheckout,
  getPolarOrder,
  listPolarOrdersByCheckout,
  mapPolarOrderStatus,
  polarEnv,
  PolarOrder,
  polarOrderMismatch,
  PolarWebhookEvent,
  polarWebhookTarget,
  verifyPolarWebhook,
} from '../../payments/polar';
import { createOrder, getOrder, listOrders, ordersToReview, PaymentOrder, setProviderOrderId, settleOrder } from '../../utils/memberships';
import { reportError } from '../../utils/alerts';
import { checkoutSchema } from '../validation';
import { PanelContext } from '../context';
import { HttpError, membershipCall, parse } from '../http';

export async function registerPaymentRoutes({ app, panelUrl, requireGuild }: PanelContext): Promise<void> {
  // ---------- Pagos (paquetes prepagados): Mercado Pago en COP y Polar en USD ----------
  app.post('/api/guilds/:guildId/checkout', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { packageId, provider, lang, tier } = parse(checkoutSchema, req.body);
    const pkg = premiumPackages(tier).find((p) => p.id === packageId);
    if (!pkg) throw new HttpError(400, 'Paquete no válido');
    if (hasTimedPremium(config) && !config.premiumUntil) throw new HttpError(400, `Este servidor ya tiene ${tierLabel(timedTier(config))} de por vida`);
    const title = `${botBrandName()} ${tierLabel(tier)} · ${pkg.label}`;
    const description = `Plan ${tierLabel(tier)} ${pkg.label} para ${guild.name}`;

    if (provider === 'polar') {
      const polar = polarEnv();
      if (!polar) throw new HttpError(404, 'Los pagos internacionales con tarjeta no están activados');
      const order = createOrder({
        guildId: guild.id,
        guildName: guild.name,
        userId: session.userId,
        packageId: pkg.id,
        tier,
        days: pkg.days,
        amount: pkg.priceUsd,
        currency: 'USD',
        test: polar.test,
        provider: 'polar',
      });
      try {
        const { id, url } = await createPolarCheckout(polar, {
          invoice: order.invoice,
          guildId: guild.id,
          amount: pkg.priceUsd,
          successUrl: `${panelUrl}/pago/polar/${order.invoice}`,
          returnUrl: `${panelUrl}/#/g/${guild.id}/plan`,
          locale: lang === 'pt' ? 'pt' : lang === 'en' ? 'en' : lang === 'es' ? 'es' : undefined,
        });
        setProviderOrderId(order.invoice, id);
        return { url, test: polar.test, invoice: order.invoice };
      } catch (err) {
        void reportError('Polar · crear el pago', err);
        throw new HttpError(502, 'No se pudo iniciar el pago. Inténtalo en unos minutos.');
      }
    }

    const pay = mercadoPagoEnv();
    if (!pay) throw new HttpError(404, 'Los pagos con Mercado Pago no están activados');
    const order = createOrder({
      guildId: guild.id,
      guildName: guild.name,
      userId: session.userId,
      packageId: pkg.id,
      tier,
      days: pkg.days,
      amount: pkg.priceCop,
      currency: 'COP',
      test: pay.test,
      provider: 'mercadopago',
    });
    try {
      const url = await createPreference(pay, {
        invoice: order.invoice,
        title,
        description: description.slice(0, 250),
        amount: pkg.priceCop,
        returnUrl: `${panelUrl}/pago/respuesta/${order.invoice}`,
        // source_news=webhooks: solo avisos en formato Webhooks (firmados), no los IPN antiguos.
        notificationUrl: `${panelUrl}/webhooks/mercadopago?source_news=webhooks`,
      });
      return { url, test: pay.test, invoice: order.invoice };
    } catch (err) {
      void reportError('Mercado Pago · crear el pago', err);
      throw new HttpError(502, 'No se pudo iniciar el pago. Inténtalo en unos minutos.');
    }
  });

  app.get('/api/guilds/:guildId/orders/:invoice', async (req) => {
    const { guild } = await requireGuild(req);
    const { invoice } = req.params as { invoice: string };
    const order = getOrder(invoice);
    if (!order || order.guildId !== guild.id) throw new HttpError(404, 'Pago no encontrado');
    return { status: order.status, days: order.days, amount: order.amount, tier: order.tier ?? 'master' };
  });

  // Consulta un pago a la API de Mercado Pago y lo aplica a su orden. Es la única vía que da o quita
  // Premium: el webhook y la vuelta del usuario solo aportan el id del pago.
  const syncMercadoPagoPayment = async (paymentId: string, source: string) => {
    const pay = mercadoPagoEnv();
    if (!pay || !/^\d{1,20}$/.test(paymentId)) return;
    const p = await getPayment(pay, paymentId);
    if (!p) {
      console.warn(`[Mercado Pago] ${source}: el pago ${paymentId} no existe o no es de esta cuenta.`);
      return;
    }
    applyMercadoPagoPayment(p, source);
  };

  // Problemas de pagos ya avisados, para no repetir la alerta en cada revisión.
  const reportedPayments = new Set<string>();
  const reportPayment = (key: string, context: string, message: string) => {
    if (reportedPayments.has(key)) return;
    reportedPayments.add(key);
    void reportError(context, new Error(message));
  };
  const isOurInvoice = (ref: string) => /^MU-[0-9A-F]{12}$/.test(ref);

  // Aplica a su orden un pago ya consultado a la API, nunca datos que vengan del navegador.
  // Descarta pagos de órdenes desconocidas, con otro importe o moneda, o de prueba en una orden real.
  const applyMercadoPagoPayment = (p: MpPayment, source: string) => {
    const order = getOrder(p.external_reference ?? '');
    if (!order) {
      // Con nuestro formato de orden es un cobro sin plan; sin él, un pago de la cuenta ajeno al bot.
      const ref = p.external_reference ?? '';
      if (isOurInvoice(ref) && p.status === 'approved') {
        reportPayment(`mp:${p.id}`, 'Mercado Pago · cobro sin orden', `El pago ${p.id} está aprobado, pero la orden ${ref} ya no existe. Da el plan a mano o reembólsalo.`);
      } else console.warn(`[Mercado Pago] ${source}: pago ${p.id} de una orden desconocida (${ref || 'sin referencia'}).`);
      return;
    }
    if (Number(p.transaction_amount) !== order.amount || p.currency_id !== order.currency) {
      reportPayment(`mp:${p.id}`, 'Mercado Pago · importe que no cuadra', `${order.invoice}: el pago ${p.id} (${p.status}) es de ${p.transaction_amount} ${p.currency_id} y la orden, de ${order.amount} ${order.currency}. No se toca el plan.`);
      return;
    }
    // Una orden real (MP_TEST=false) solo se paga con dinero real: un pago de prueba no da Premium.
    if (!order.test && p.live_mode === false) {
      reportPayment(
        `mp:${p.id}`,
        'Mercado Pago · pago de prueba en producción',
        `La orden ${order.invoice} recibió el pago de prueba ${p.id}; no se activa Premium. Revisa que MP_ACCESS_TOKEN sea de producción.`
      );
      return;
    }
    if (p.status === 'approved' && (p.transaction_amount_refunded ?? 0) > 0) {
      reportPayment(`mp:${p.id}:partial`, 'Mercado Pago · reembolso parcial', `La orden ${order.invoice} (pago ${p.id}) tiene un reembolso parcial: el plan no se toca, revísalo a mano.`);
    }
    const state = mapStatus(p.status);
    if (!state) return;
    const { changed, duplicate } = membershipCall(() => settleOrder(order.invoice, state, { paymentRef: String(p.id) }));
    if (duplicate) reportPayment(`mp:${p.id}`, 'Mercado Pago · pago doble', `La orden ${order.invoice} ya estaba pagada con ${order.paymentRef} y llegó otro pago aprobado, ${p.id}. Reembólsalo a mano.`);
    if (changed) console.log(`💳 Mercado Pago ${order.invoice} (${order.guildName ?? order.guildId}): ${state} · pago ${p.id}${order.test ? ' [prueba]' : ''} · vía ${source}.`);
  };

  // Página a la que vuelve el usuario tras pagar. Si trae el id del pago se consulta en el momento,
  // por si el webhook tarda; el resultado se toma de la API, nunca de los parámetros de la URL.
  app.get('/pago/respuesta/:invoice', async (req, reply) => {
    const { invoice } = req.params as { invoice: string };
    const order = /^MU-[0-9A-F]{12}$/.test(invoice) ? getOrder(invoice) : undefined;
    if (!order) return reply.redirect('/', 303);
    const q = req.query as Record<string, unknown>;
    const paymentId = String(q.payment_id ?? q.collection_id ?? '');
    if (paymentId && paymentId !== 'null') {
      await syncMercadoPagoPayment(paymentId, 'vuelta del usuario').catch((err) =>
        console.warn('[Mercado Pago] No se pudo consultar el pago al volver:', (err as Error).message)
      );
    }
    return reply.redirect(`/?pago=${order.invoice}#/g/${order.guildId}/plan`, 303);
  });

  // Avisos de Mercado Pago, servidor a servidor. Llegan en formato Webhooks (?data.id=&type=payment,
  // con cuerpo JSON) o IPN antiguo (?topic=payment&id=). Responder 500 hace que Mercado Pago reintente.
  //
  // El aviso solo trae un id y el Premium sale siempre de consultar el pago a la API con nuestro
  // token, así que un aviso falso no puede dar nada por sí solo. Aun así:
  //  - En producción (MP_TEST=false) con MP_WEBHOOK_SECRET la firma es obligatoria: los avisos sin
  //    firma válida, y los IPN, que no se firman, se rechazan y se avisa por el canal de alertas.
  //    MP_WEBHOOK_STRICT=false vuelve al modo tolerante.
  //  - En pruebas la firma se comprueba pero no bloquea, y se registra el detalle para diagnosticar.
  const strictSignature = (pay: NonNullable<ReturnType<typeof mercadoPagoEnv>>) =>
    Boolean(pay.webhookSecret && !pay.test && process.env.MP_WEBHOOK_STRICT !== 'false');
  // Comprobaciones de la configuración de Mercado Pago al arrancar; los problemas van al canal de alertas.
  {
    const pay = mercadoPagoEnv();
    if (pay && !pay.test && !pay.webhookSecret) {
      void reportError('Mercado Pago', new Error('Pagos en producción sin MP_WEBHOOK_SECRET: no se puede verificar la firma de los avisos.'));
    }
    const mismatch = pay && credentialsMismatch(pay);
    if (mismatch) void reportError('Mercado Pago', new Error(mismatch));
    else if (pay) {
      checkAccount(pay)
        .then((warning) => warning && void reportError('Mercado Pago · configuración', new Error(warning)))
        .catch((err) => console.warn('[Mercado Pago] No se pudo comprobar la cuenta al arrancar:', (err as Error).message));
    }
  }

  // Red de seguridad: si un aviso de Mercado Pago se pierde o se rechaza, la orden quedaría pendiente
  // para siempre (PSE y Efecty se aprueban horas después). Cada 20 min se buscan en la API los pagos
  // de las órdenes sin pagar recientes y se aplican igual que un aviso; una vez al día, también los de
  // las pagadas, por si se perdió el aviso de un reembolso.
  const reconcileOrders = async (deep = false) => {
    const pay = mercadoPagoEnv();
    if (!pay) return;
    for (const o of ordersToReview('mercadopago', deep)) {
      try {
        const payments = await searchPayments(pay, o.invoice);
        // Del más antiguo al más reciente, para que el último estado sea el que cuente.
        for (const p of payments.reverse()) applyMercadoPagoPayment(p, 'revisión periódica');
      } catch (err) {
        void reportError('Mercado Pago · revisión de órdenes pendientes', err);
        return; // Si la API falla, se reintenta en la siguiente vuelta.
      }
    }
  };
  setTimeout(() => void reconcileOrders(), 60_000).unref();
  setInterval(() => void reconcileOrders(), 20 * 60_000).unref();
  setTimeout(() => void reconcileOrders(true), 10 * 60_000).unref();
  setInterval(() => void reconcileOrders(true), 24 * 60 * 60_000).unref();

  // ---------- Polar (pagos internacionales con tarjeta en USD) ----------

  // Avisos de órdenes de Polar ya avisados por no cuadrar, para no repetir la alerta en cada revisión.
  const reportedPolarMismatch = new Set<string>();

  // Aplica a su orden una orden de Polar ya consultada a la API, nunca datos del navegador ni del aviso.
  // Descarta órdenes de otro checkout, de otra orden nuestra o con otro importe o moneda.
  const applyPolarOrder = (o: PolarOrder, source: string) => {
    const invoice = typeof o.metadata?.invoice === 'string' ? o.metadata.invoice : '';
    const order = getOrder(invoice);
    if (!order || order.provider !== 'polar') {
      if (isOurInvoice(invoice) && mapPolarOrderStatus(o.status) === 'paid') {
        reportPayment(`polar:${o.id}`, 'Polar · cobro sin orden', `La orden de Polar ${o.id} está pagada, pero nuestra orden ${invoice} ya no existe. Da el plan a mano o reembólsala.`);
      } else console.warn(`[Polar] ${source}: orden ${o.id} de una orden desconocida (${invoice || 'sin referencia'}).`);
      return;
    }
    const mismatch =
      (o.checkout_id && order.providerOrderId && o.checkout_id !== order.providerOrderId ? `es del checkout ${o.checkout_id}, no de ${order.providerOrderId}` : null) ??
      polarOrderMismatch(o, order);
    if (mismatch) {
      if (!reportedPolarMismatch.has(o.id)) {
        reportedPolarMismatch.add(o.id);
        void reportError('Polar · orden que no cuadra', new Error(`${order.invoice}: la orden de Polar ${o.id} ${mismatch}. No se toca el Premium.`));
      }
      return;
    }
    if (o.status === 'partially_refunded' && !reportedPolarMismatch.has(`${o.id}:partial`)) {
      reportedPolarMismatch.add(`${o.id}:partial`);
      void reportError('Polar · reembolso parcial', new Error(`La orden ${order.invoice} (Polar ${o.id}) tiene un reembolso parcial: el Premium no se toca, revísalo a mano.`));
    }
    const state = mapPolarOrderStatus(o.status);
    if (!state) return;
    const { changed, duplicate } = membershipCall(() => settleOrder(order.invoice, state, { paymentRef: o.id }));
    if (duplicate) reportPayment(`polar:${o.id}`, 'Polar · pago doble', `La orden ${order.invoice} ya estaba pagada con ${order.paymentRef} y llegó otra, ${o.id}. Reembólsala a mano.`);
    if (changed) console.log(`💳 Polar ${order.invoice} (${order.guildName ?? order.guildId}): ${state} · orden ${o.id}${order.test ? ' [sandbox]' : ''} · vía ${source}.`);
  };

  /** Lleva una orden nuestra al estado de su checkout de Polar: aplica sus órdenes o la marca rechazada si el pago falló. */
  const syncPolarCheckout = async (order: PaymentOrder, source: string) => {
    const polar = polarEnv();
    if (!polar || !order.providerOrderId) return;
    const orders = await listPolarOrdersByCheckout(polar, order.providerOrderId);
    if (orders.length) {
      for (const o of orders) applyPolarOrder(o, source);
      return;
    }
    const checkout = await getPolarCheckout(polar, order.providerOrderId);
    if (checkout?.status === 'failed' && (order.status === 'created' || order.status === 'pending')) {
      membershipCall(() => settleOrder(order.invoice, 'rejected', {}));
      console.warn(`[Polar] ${order.invoice}: el pago del checkout ${checkout.id} falló · vía ${source}.`);
    }
  };

  // Página a la que vuelve el usuario desde Polar tras pagar. El resultado sale de la API, no de la URL.
  app.get('/pago/polar/:invoice', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { invoice } = req.params as { invoice: string };
    const order = /^MU-[0-9A-F]{12}$/.test(invoice) ? getOrder(invoice) : undefined;
    if (!order || order.provider !== 'polar') return reply.redirect('/', 303);
    await syncPolarCheckout(order, 'vuelta del usuario').catch((err) => console.warn('[Polar] No se pudo consultar el pago al volver:', (err as Error).message));
    return reply.redirect(`/?pago=${order.invoice}#/g/${order.guildId}/plan`, 303);
  });

  // Comprobación de la configuración de Polar al arrancar; los problemas van al canal de alertas.
  {
    const polar = polarEnv();
    if (polar && !polar.test && !polar.webhookSecret) {
      void reportError('Polar', new Error('Pagos en producción sin POLAR_WEBHOOK_SECRET: no se reciben los avisos y los pagos se detectan solo al volver o en la revisión periódica.'));
    }
    if (polar) {
      checkPolarSetup(polar)
        .then((warning) => warning && void reportError('Polar · configuración', new Error(warning)))
        .catch((err) => console.warn('[Polar] No se pudo comprobar la cuenta al arrancar:', (err as Error).message));
    }
  }

  // Red de seguridad: cada 20 min se consultan los checkouts de Polar sin pagar recientes, por si el
  // usuario cerró la pestaña sin volver y el aviso no llegó; una vez al día, también los pagados.
  const reconcilePolar = async (deep = false) => {
    if (!polarEnv()) return;
    for (const o of ordersToReview('polar', deep)) {
      try {
        await syncPolarCheckout(o, 'revisión periódica');
      } catch (err) {
        void reportError('Polar · revisión de órdenes pendientes', err);
        return; // Si la API falla, se reintenta en la siguiente vuelta.
      }
    }
  };
  setTimeout(() => void reconcilePolar(), 120_000).unref();
  setInterval(() => void reconcilePolar(), 20 * 60_000).unref();
  setTimeout(() => void reconcilePolar(true), 12 * 60_000).unref();
  setInterval(() => void reconcilePolar(true), 24 * 60 * 60_000).unref();

  // Avisos firmados (Polar). Necesitan el cuerpo tal cual llegó para verificar la firma, así que van en
  // un contexto propio con su propio parser de JSON.
  await app.register(async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
      try {
        (req as FastifyRequest & { rawBody?: string }).rawBody = body as string;
        done(null, JSON.parse(body as string));
      } catch (err) {
        (err as Error & { statusCode?: number }).statusCode = 400;
        done(err as Error, undefined);
      }
    });
    // Avisos de Polar (Standard Webhooks). Sin POLAR_WEBHOOK_SECRET no se aceptan: la firma es la única
    // forma de saber que vienen de Polar. Aun así, del aviso solo se toma el id y se consulta la API.
    scope.post('/webhooks/polar', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
      const polar = polarEnv();
      if (!polar) return reply.status(404).send('pagos desactivados');
      if (!polar.webhookSecret) return reply.status(503).send('webhook sin configurar');
      const raw = (req as FastifyRequest & { rawBody?: string }).rawBody ?? '';
      if (!verifyPolarWebhook(polar.webhookSecret, req.headers, raw)) {
        console.warn(`[Polar] Aviso con firma inválida o caducada rechazado (${String(req.headers['webhook-id'] ?? '?')}).`);
        return reply.status(401).send('firma inválida');
      }
      const event = (req.body && typeof req.body === 'object' ? req.body : {}) as PolarWebhookEvent;
      const target = polarWebhookTarget(event);
      if (!target) return reply.status(202).send('ok'); // Eventos que no se usan.
      try {
        if (target.kind === 'order') {
          const o = await getPolarOrder(polar, target.id);
          if (o) applyPolarOrder(o, `webhook ${event.type}`);
          else console.warn(`[Polar] Aviso ${event.type}: la orden ${target.id} no existe o no es de esta organización.`);
        } else {
          const order = listOrders({ limit: 100000 }).find((o) => o.provider === 'polar' && o.providerOrderId === target.id);
          if (order) await syncPolarCheckout(order, `webhook ${event.type}`);
        }
      } catch (err) {
        void reportError('Polar · procesar el aviso', err);
        return reply.status(500).send('reintentar');
      }
      return reply.status(202).send('ok');
    });
  });

  // ---------- Avisos de Mercado Pago ----------
  app.post('/webhooks/mercadopago', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const pay = mercadoPagoEnv();
    if (!pay) return reply.status(404).send('pagos desactivados');
    const q = req.query as Record<string, unknown>;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { type?: string; data?: { id?: unknown } };
    const type = String(q.type ?? q.topic ?? body.type ?? '');
    if (type !== 'payment') return reply.send('ok'); // merchant_order y demás no se usan.
    const dataId = String(q['data.id'] ?? body.data?.id ?? q.id ?? '');

    // Aviso de otra cuenta (p. ej. del vendedor de prueba): 200 para que no se reintente, sin alerta.
    const noticeUserId = (body as Record<string, unknown>).user_id;
    if (isForeignAccountNotice(noticeUserId)) {
      console.log(`[Mercado Pago] Aviso de otra cuenta ignorado (pago ${dataId || '?'}, user_id ${String(noticeUserId)}).`);
      return reply.send('ignorado');
    }

    // Los avisos IPN (?topic=&id=) no llevan la firma de Webhooks.
    const isIpn = q.topic !== undefined && q['data.id'] === undefined;
    const signature = req.headers['x-signature'];
    const strict = strictSignature(pay);
    if (strict && isIpn) return reply.send('ignorado'); // 200 para que no lo reintente; cuentan los Webhooks firmados.
    if (strict && typeof signature !== 'string') {
      void reportError('Mercado Pago · webhook', new Error(`Aviso sin firma rechazado (pago ${dataId || '?'}).`));
      return reply.status(401).send('firma requerida');
    }
    if (pay.webhookSecret && typeof signature === 'string' && !isIpn) {
      const requestId = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'] : undefined;
      const secret = pay.webhookSecret;
      if (!isValidSignature(secret, signature, requestId, String(q['data.id'] ?? dataId))) {
        // Diagnóstico sin datos secretos: qué variante del manifiesto sí cuadraría.
        const variants: Record<string, boolean> = {
          'body.data.id': isValidSignature(secret, signature, requestId, String(body.data?.id ?? '')),
          'query.id': isValidSignature(secret, signature, requestId, String(q.id ?? '')),
          'sin request-id': isValidSignature(secret, signature, undefined, dataId),
          'sin data.id': isValidSignature(secret, signature, requestId, ''),
        };
        const match = Object.entries(variants).find(([, ok]) => ok)?.[0] ?? 'ninguna (¿clave de otra app o de Modo productivo?)';
        const b = body as Record<string, unknown>;
        const detail =
          `query=${JSON.stringify(q)} request-id=${requestId ? 'sí' : 'no'} ` +
          `ts=${/ts=([^,]+)/.exec(signature)?.[1] ?? '?'} action=${String(b.action ?? '?')} ` +
          `live_mode=${String(b.live_mode ?? '?')} user_id=${String(b.user_id ?? '?')} variante que cuadra: ${match}`;
        if (strict) {
          void reportError(
            'Mercado Pago · webhook',
            new Error(
              `Aviso con firma inválida rechazado (pago ${dataId || '?'}). Revisa que MP_WEBHOOK_SECRET sea la clave de la pestaña ` +
                `«Modo productivo»; mientras tanto puedes poner MP_WEBHOOK_STRICT=false. ${detail}.`
            )
          );
          return reply.status(401).send('firma inválida');
        }
        console.warn(`[Mercado Pago] Aviso con firma inválida (pago ${dataId || '?'}); se consulta igual a la API. ${detail}.`);
      }
    }
    try {
      await syncMercadoPagoPayment(dataId, 'webhook');
    } catch (err) {
      void reportError('Mercado Pago · procesar el aviso', err);
      return reply.status(500).send('reintentar');
    }
    return reply.send('ok');
  });
}
