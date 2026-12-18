import crypto from 'crypto';
import {
  DEFAULT_EFFECTIVE_PRICING,
  computeCirculoFeeWithConfig,
  computeSplitBreakdownWithConfig,
  type EffectivePricing,
  type SplitBreakdownUsd,
  type SplitPaymentMode,
  type StorePaymentMode,
} from '@/lib/pricingConfig';
export type { EffectivePricing, SplitBreakdownUsd, SplitPaymentMode, StorePaymentMode };

export interface SpidiConfig {
  apiUrl: string;
  accountId: string;
  apiToken: string;
  shortName: string;
  password: string;
  webhookSecret: string;
  agreementId: string;
}

export function getSpidiConfig(): SpidiConfig {
  const apiUrl = (process.env.SPIDI_API_URL || '').replace(/\/+$/, '');
  const accountId = process.env.SPIDI_ACCOUNT_ID || '';
  const apiToken = process.env.SPIDI_API_TOKEN || '';
  const shortName = process.env.SPIDI_SHORT_NAME || '';
  const password = process.env.SPIDI_PASSWORD || '';
  const webhookSecret = process.env.SPIDI_WEBHOOK_SECRET || '';
  const agreementId = process.env.SPIDI_AGREEMENT_ID || '';

  const missing: string[] = [];
  if (!apiUrl) missing.push('SPIDI_API_URL');
  if (!accountId) missing.push('SPIDI_ACCOUNT_ID');
  if (!webhookSecret) missing.push('SPIDI_WEBHOOK_SECRET');
  if (!agreementId) missing.push('SPIDI_AGREEMENT_ID');
  if (!apiToken && !(shortName && password)) {
    missing.push('SPIDI_API_TOKEN (o SPIDI_SHORT_NAME + SPIDI_PASSWORD)');
  }

  if (missing.length > 0) {
    throw new Error(`[SPIDI] Faltan variables de entorno: ${missing.join(', ')}`);
  }

  return { apiUrl, accountId, apiToken, shortName, password, webhookSecret, agreementId };
}

// Caché en memoria para rotación automática de JWT en entornos reales SPIDI
let cachedJwtToken = '';
let cachedJwtExpiresAtMs = 0;

function decodeJwtExpiryMs(jwt: string): number {
  try {
    const parts = jwt.split('.');
    if (parts.length < 2) return Date.now() + 8 * 60 * 1000;
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadJson) as { exp?: number };
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
  } catch {}
  return Date.now() + 8 * 60 * 1000;
}

async function parseJsonSafe(res: Response): Promise<Record<string, any>> {
  const raw = await res.text();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, any>;
  } catch {
    return { message: raw.slice(0, 200) };
  }
}

async function fetchFreshSpidiToken(config: SpidiConfig): Promise<string> {
  if (!config.shortName || !config.password) {
    return config.apiToken;
  }

  const loginUrl = `${config.apiUrl}/spidipagos/login`;
  const res = await fetch(loginUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      short_name: config.shortName,
      password: config.password,
    }),
    cache: 'no-store',
  });

  const data = await parseJsonSafe(res);
  const token: string | undefined = data?.token || data?.data?.token || data?.access_token;
  if (!res.ok || !token) {
    if (config.apiToken) return config.apiToken;
    throw new Error(`[SPIDI Login Error ${res.status}] ${data?.message || res.statusText}`);
  }

  cachedJwtToken = token;
  cachedJwtExpiresAtMs = decodeJwtExpiryMs(token);
  return token;
}

async function getSpidiBearerToken(config: SpidiConfig, forceRefresh = false): Promise<string> {
  if (!config.shortName || !config.password) {
    return config.apiToken;
  }

  const safetyMarginMs = 60_000;
  if (!forceRefresh && cachedJwtToken && Date.now() + safetyMarginMs < cachedJwtExpiresAtMs) {
    return cachedJwtToken;
  }

  return fetchFreshSpidiToken(config);
}

async function spidiRequest(
  config: SpidiConfig,
  endpoint: string,
  init: RequestInit
): Promise<Response> {
  const token = await getSpidiBearerToken(config, false);
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);

  let res = await fetch(endpoint, { ...init, headers });

  // Si el JWT expiró en vuelo (401/403) y tenemos credenciales de login, rotar token y reintentar 1 vez
  if ((res.status === 401 || res.status === 403) && config.shortName && config.password) {
    const freshToken = await getSpidiBearerToken(config, true);
    headers.set('Authorization', `Bearer ${freshToken}`);
    res = await fetch(endpoint, { ...init, headers });
  }

  return res;
}

export type SpidiPhase = 'split_payment' | 'aura_fee' | 'store_payment';

export const AURA_FEE_RATE = 0.04;
export const AURA_FEE_MIN_USD = 0.5;
export const AURA_FEE_MAX_USD = 25.0;
export const STORE_DEPOSIT_RATE = 0.3;
export const STORE_FULL_RATE = 0.95;
export const CIRCULO_AURA_FEE_RATE = 0.03;

export function computeCirculoAuraFeeUsd(
  subtotalUsd: number,
  pricing: EffectivePricing = DEFAULT_EFFECTIVE_PRICING
): number {
  return computeCirculoFeeWithConfig(subtotalUsd, pricing);
}

export function isSpidiPhase(value: unknown): value is SpidiPhase {
  return value === 'split_payment' || value === 'aura_fee' || value === 'store_payment';
}

export function computePhaseAmountUsd(
  priceUsd: number,
  phase: SpidiPhase,
  storeMode: StorePaymentMode = 'deposit_30',
  pricing: EffectivePricing = DEFAULT_EFFECTIVE_PRICING
): number {
  if (phase === 'split_payment') {
    const mode: SplitPaymentMode = storeMode === 'full_95' ? 'full_100' : 'deposit_35';
    return computeSplitBreakdownUsd(priceUsd, mode, pricing).totalUsd;
  }
  if (phase === 'aura_fee') {
    const raw = Number((priceUsd * pricing.auraFeeRate).toFixed(2));
    return Math.min(pricing.auraFeeMaxUsd, Math.max(pricing.auraFeeMinUsd, 0.5, raw));
  }
  const rate = storeMode === 'full_95' ? STORE_FULL_RATE : pricing.storeDepositRate;
  return Math.max(0.5, Number((priceUsd * rate).toFixed(2)));
}

export function computeSplitBreakdownUsd(
  basePriceUsd: number,
  mode: SplitPaymentMode | StorePaymentMode = 'deposit_35',
  pricing: EffectivePricing = DEFAULT_EFFECTIVE_PRICING
): SplitBreakdownUsd {
  return computeSplitBreakdownWithConfig(basePriceUsd, mode, pricing);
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

  const res = await spidiRequest(config, endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await parseJsonSafe(res);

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

export async function createSpidiPartner(
  params: CreateSpidiPartnerParams
): Promise<SpidiPartnerResponse> {
  const config = getSpidiConfig();
  const endpoint = `${config.apiUrl}/v1/ext/partner`;

  const res = await spidiRequest(config, endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = await parseJsonSafe(res);

  if (!res.ok || !data.success) {
    const errorMsg = data?.message || data?.error || res.statusText;
    throw new Error(`[SPIDI Partner Error ${res.status}] ${errorMsg}`);
  }

  return data as SpidiPartnerResponse;
}

export async function getSpidiSessionStatus(sessionId: string) {
  const config = getSpidiConfig();
  const endpoint = `${config.apiUrl}/v1/ext/payment-sessions/status/${encodeURIComponent(sessionId)}`;

  const res = await spidiRequest(config, endpoint, {
    method: 'GET',
    cache: 'no-store',
  });

  const data = await parseJsonSafe(res);
  if (!res.ok || !data.success) {
    const errorMsg = data?.message || data?.error || res.statusText;
    throw new Error(`[SPIDI API Status Error ${res.status}] ${errorMsg}`);
  }

  return data.data;
}

export function parseSpidiTimestampMs(timestamp: string): number | null {
  const trimmed = timestamp.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return null;
    // Si tiene <= 10 dígitos está en segundos Unix; si tiene más está en milisegundos
    return trimmed.length <= 10 ? num * 1000 : num;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function validateSpidiAmountAndCurrency(params: {
  remoteAmount?: unknown;
  remoteCurrency?: unknown;
  expectedAmountUsd?: number | null;
  toleranceUsd?: number;
}): { ok: boolean; reason?: string } {
  const { remoteAmount, remoteCurrency, expectedAmountUsd, toleranceUsd = 0.02 } = params;

  if (remoteCurrency !== undefined && remoteCurrency !== null && String(remoteCurrency).trim() !== '') {
    const cur = String(remoteCurrency).trim().toUpperCase();
    if (cur !== 'USD') {
      return { ok: false, reason: `Moneda inesperada en SPIDI: ${cur} (se esperaba USD)` };
    }
  }

  if (
    expectedAmountUsd !== null &&
    expectedAmountUsd !== undefined &&
    Number(expectedAmountUsd) > 0 &&
    remoteAmount !== undefined &&
    remoteAmount !== null &&
    String(remoteAmount).trim() !== ''
  ) {
    const paid = Number(remoteAmount);
    const expected = Number(expectedAmountUsd);
    if (!Number.isFinite(paid) || paid < expected - toleranceUsd) {
      return {
        ok: false,
        reason: `Monto insuficiente reportado por SPIDI (${paid}) vs esperado (${expected})`,
      };
    }
  }

  return { ok: true };
}

export function verifySpidiWebhookSignature(
  rawBody: string,
  timestamp: string | null | undefined,
  headerSignature: string | null | undefined,
  secretOverride?: string,
  maxSkewSeconds = 300
): boolean {
  if (!timestamp || !headerSignature) {
    return false;
  }

  const tsMs = parseSpidiTimestampMs(timestamp);
  if (tsMs === null) {
    return false;
  }
  if (Math.abs(Date.now() - tsMs) > maxSkewSeconds * 1000) {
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
