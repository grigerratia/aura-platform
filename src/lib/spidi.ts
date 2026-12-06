import crypto from 'crypto';

export interface SpidiConfig {
  apiUrl: string;
  accountId: string;
  apiToken: string;
  webhookSecret: string;
  agreementId: string;
}

export function getSpidiConfig(): SpidiConfig {
  const apiUrl = (process.env.SPIDI_API_URL || '').replace(/\/+$/, '');
  const accountId = process.env.SPIDI_ACCOUNT_ID || '';
  const apiToken = process.env.SPIDI_API_TOKEN || '';
  const webhookSecret = process.env.SPIDI_WEBHOOK_SECRET || '';
  const agreementId = process.env.SPIDI_AGREEMENT_ID || '';

  const missing = Object.entries({
    SPIDI_API_URL: apiUrl,
    SPIDI_ACCOUNT_ID: accountId,
    SPIDI_API_TOKEN: apiToken,
    SPIDI_WEBHOOK_SECRET: webhookSecret,
    SPIDI_AGREEMENT_ID: agreementId,
  })
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new Error(`[SPIDI] Faltan variables de entorno: ${missing.join(', ')}`);
  }

  return { apiUrl, accountId, apiToken, webhookSecret, agreementId };
}

/**
 * Fases de pago soportadas:
 * - split_payment: Pago único con Split nativo (tienda + comisión Aura en 1 transacción)
 * - aura_fee: Pago de tarifa Aura (Manadas 3% o flujo legado)
 * - store_payment: Pago a tienda en flujo legado de 2 pasos
 */
export type SpidiPhase = 'split_payment' | 'aura_fee' | 'store_payment';
export type StorePaymentMode = 'deposit_30' | 'full_95';
export type SplitPaymentMode = 'deposit_35' | 'full_100';

export const AURA_FEE_RATE = 0.04;
export const AURA_FEE_MIN_USD = 0.5;
export const AURA_FEE_MAX_USD = 25.0;
export const STORE_DEPOSIT_RATE = 0.3;
export const STORE_FULL_RATE = 0.95;
export const MANADA_AURA_FEE_RATE = 0.03;

export function computeManadaAuraFeeUsd(subtotalUsd: number): number {
  return Math.max(0.5, Number((subtotalUsd * MANADA_AURA_FEE_RATE).toFixed(2)));
}

export function isSpidiPhase(value: unknown): value is SpidiPhase {
  return value === 'split_payment' || value === 'aura_fee' || value === 'store_payment';
}

export function computePhaseAmountUsd(
  priceUsd: number,
  phase: SpidiPhase,
  storeMode: StorePaymentMode = 'deposit_30'
): number {
  if (phase === 'split_payment') {
    const mode: SplitPaymentMode = storeMode === 'full_95' ? 'full_100' : 'deposit_35';
    return computeSplitBreakdownUsd(priceUsd, mode).totalUsd;
  }
  const rate =
    phase === 'aura_fee'
      ? AURA_FEE_RATE
      : storeMode === 'full_95'
      ? STORE_FULL_RATE
      : STORE_DEPOSIT_RATE;
  return Number((priceUsd * rate).toFixed(2));
}

export interface SplitBreakdownUsd {
  mode: SplitPaymentMode;
  totalUsd: number;
  storeAmountUsd: number;
  auraFeeUsd: number;
  remainingBalanceUsd: number;
}

/**
 * Opción 1 (margen Aura sumado sobre el precio base del comercio):
 * - Tarifa Aura: 4% del precio base (piso $0.50, tope $25.00).
 * - deposit_35 (Apartado 7d): 30% del precio base a tienda + tarifa Aura en SPIDI; 70% al retirar.
 * - full_100   (Pago total): 100% del precio base a tienda + tarifa Aura en SPIDI; $0 al retirar.
 * La tienda siempre recibe el 100% exacto de su precio base y storeAmountUsd < totalUsd.
 */
export function computeSplitBreakdownUsd(
  basePriceUsd: number,
  mode: SplitPaymentMode | StorePaymentMode = 'deposit_35'
): SplitBreakdownUsd {
  const normalizedMode: SplitPaymentMode =
    mode === 'full_100' || mode === 'full_95' ? 'full_100' : 'deposit_35';

  const baseCents = Math.max(100, Math.round(basePriceUsd * 100));
  const minAuraCents = Math.round(AURA_FEE_MIN_USD * 100);
  const maxAuraCents = Math.round(AURA_FEE_MAX_USD * 100);
  const auraCents = Math.min(maxAuraCents, Math.max(minAuraCents, Math.round(baseCents * AURA_FEE_RATE)));

  const storeCents =
    normalizedMode === 'full_100'
      ? baseCents
      : Math.min(baseCents, Math.max(50, Math.round(baseCents * STORE_DEPOSIT_RATE)));

  const totalCents = storeCents + auraCents;
  const remainingCents = normalizedMode === 'full_100' ? 0 : Math.max(0, baseCents - storeCents);

  return {
    mode: normalizedMode,
    totalUsd: Number((totalCents / 100).toFixed(2)),
    storeAmountUsd: Number((storeCents / 100).toFixed(2)),
    auraFeeUsd: Number((auraCents / 100).toFixed(2)),
    remainingBalanceUsd: Number((remainingCents / 100).toFixed(2)),
  };
}

export function buildSpidiIdentifier(pin: string, phase: SpidiPhase): string {
  const nonce = crypto.randomBytes(2).toString('hex');
  const tag =
    phase === 'split_payment' ? 'SPLIT' : phase === 'aura_fee' ? 'AURA' : 'TIENDA';
  return `PIN-${pin}-${tag}-${nonce}`;
}

export interface SpidiSplitDistributionItem {
  split_recipient_agreement_id: string;
  label?: string;
  amount_reference: number;
  observations: string;
}

export interface SpidiSplitConfig {
  document?: {
    name?: string;
    type?: string;
    date?: string;
    url?: string;
    observations?: string;
  };
  distribution: SpidiSplitDistributionItem[];
}

export interface CreateButtonSessionParams {
  amountUsd: number;
  identifier: string;
  description: string;
  phase: SpidiPhase;
  durationMinutes?: number;
  successUrl?: string;
  failureUrl?: string;
  webhookUrl?: string;
  agreementId?: string;
  split?: SpidiSplitConfig;
}

export interface SpidiButtonSessionResponse {
  success: boolean;
  message?: string;
  data: {
    session_id: string;
    session_origin: string;
    payment_url: string;
    currency_reference: string;
    amount_reference: number;
    identifier_label: string;
    identifier: string;
    description: string;
    success_url?: string;
    failure_url?: string;
    webhook_url?: string;
    created_at: string;
    payment_qr?: string;
    agreement_id?: string;
    split?: SpidiSplitConfig | null;
  };
}

export async function createSpidiButtonSession(
  params: CreateButtonSessionParams
): Promise<SpidiButtonSessionResponse> {
  const config = getSpidiConfig();
  const endpoint = `${config.apiUrl}/v1/ext/payment-sessions/buttons`;

  const safeAmountUsd = Math.max(0.5, Number(params.amountUsd.toFixed(2)));
  const duration = Math.min(20, Math.max(5, params.durationMinutes || 20));
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || 'https://aura-platform.vercel.app'
  ).replace(/\/+$/, '');

  const identifierLabel =
    params.phase === 'split_payment'
      ? 'Compra Aura'
      : params.phase === 'aura_fee'
      ? 'Desbloqueo Aura'
      : 'Apartado Tienda';

  const payload: Record<string, unknown> = {
    amount_reference: safeAmountUsd,
    currency_reference: 'USD',
    identifier_label: identifierLabel,
    identifier: params.identifier,
    description: params.description.slice(0, 500),
    duration_minutes: duration,
    success_url: params.successUrl || `${baseUrl}/pago-exitoso`,
    failure_url: params.failureUrl || `${baseUrl}/pago-fallido`,
    webhook_url: params.webhookUrl || `${baseUrl}/api/spidi/webhook`,
    agreement_id: params.agreementId || config.agreementId,
  };

  if (params.split && params.split.distribution.length > 0) {
    const sumDist = params.split.distribution.reduce(
      (acc, item) => acc + Number(item.amount_reference),
      0
    );
    if (sumDist <= 0 || sumDist >= safeAmountUsd) {
      throw new Error(
        `[SPIDI Split] Distribución inválida (${sumDist}) para monto total (${safeAmountUsd}).`
      );
    }
    payload.split = params.split;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json();

  if (!res.ok || !data.success) {
    const errorMsg = data?.message || data?.error || res.statusText;
    throw new Error(`[SPIDI API Error ${res.status}] ${errorMsg}`);
  }

  return data as SpidiButtonSessionResponse;
}

export interface CreateSpidiPartnerParams {
  name: string;
  identification: string;
  contact_email: string;
  contact_phone: string;
  bank_code: string;
  payment_phone_or_cnta: string;
  user_type: 'personal' | 'comercial';
}

export interface SpidiPartnerResponse {
  success: boolean;
  message?: string;
  data: {
    partner_id: string;
    short_name: string;
    name: string;
    identification: string;
    email: string;
    phone: string;
    user_type: 'personal' | 'comercial';
    bank_account_id: string;
    split_recipient_agreement_id: string;
  };
}

/**
 * Registra un comercio aliado en SPIDI como receptor de Split (POST /api/v1/ext/partner).
 * Devuelve split_recipient_agreement_id (prefijo rcv_...).
 */
export async function createSpidiPartner(
  params: CreateSpidiPartnerParams
): Promise<SpidiPartnerResponse> {
  const config = getSpidiConfig();
  const endpoint = `${config.apiUrl}/v1/ext/partner`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });

  const data = await res.json();

  if (!res.ok || !data.success) {
    const errorMsg = data?.message || data?.error || res.statusText;
    throw new Error(`[SPIDI Partner Error ${res.status}] ${errorMsg}`);
  }

  return data as SpidiPartnerResponse;
}

export async function getSpidiSessionStatus(sessionId: string) {
  const config = getSpidiConfig();
  const endpoint = `${config.apiUrl}/v1/ext/payment-sessions/status/${encodeURIComponent(sessionId)}`;

  const res = await fetch(endpoint, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${config.apiToken}`,
    },
    cache: 'no-store',
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    const errorMsg = data?.message || data?.error || res.statusText;
    throw new Error(`[SPIDI API Status Error ${res.status}] ${errorMsg}`);
  }

  return data.data;
}

export function verifySpidiWebhookSignature(
  rawBody: string,
  timestamp: string | null | undefined,
  headerSignature: string | null | undefined,
  secretOverride?: string
): boolean {
  if (!timestamp || !headerSignature) {
    return false;
  }

  const secret = secretOverride || getSpidiConfig().webhookSecret;
  if (!secret) {
    console.error('[SPIDI] Falta webhookSecret para verificar firma');
    return false;
  }

  try {
    const firmable = `${timestamp}.${rawBody}`;
    const expected = crypto.createHmac('sha256', secret).update(firmable, 'utf8').digest('hex');

    const expectedBuffer = Buffer.from(expected, 'utf8');
    const headerBuffer = Buffer.from(headerSignature, 'utf8');

    if (expectedBuffer.length !== headerBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuffer, headerBuffer);
  } catch (err) {
    console.error('[SPIDI] Error verificando firma:', err);
    return false;
  }
}
