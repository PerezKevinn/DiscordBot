/** Pasarelas de pago activas del panel. */
import { mercadoPagoEnv } from '../payments/mercadopago';
import { polarEnv } from '../payments/polar';

/** Pasarela de pago activa, tal como la ve el panel. */
export interface PaymentMethod {
  id: 'mercadopago' | 'polar';
  currency: 'COP' | 'USD';
  test: boolean;
}

/** Pasarelas configuradas en el .env: Mercado Pago (Colombia, COP) y Polar (internacional, USD). */
export function paymentMethods(): PaymentMethod[] {
  const methods: PaymentMethod[] = [];
  const mp = mercadoPagoEnv();
  if (mp) methods.push({ id: 'mercadopago', currency: 'COP', test: mp.test });
  const polar = polarEnv();
  if (polar) methods.push({ id: 'polar', currency: 'USD', test: polar.test });
  return methods;
}
