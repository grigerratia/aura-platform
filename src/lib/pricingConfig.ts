export type SplitPaymentMode = 'deposit_35' | 'full_100';
export type StorePaymentMode = 'deposit_30' | 'full_95';

export interface PlatformPricingConfig {
  aura_fee_rate: number;
  aura_fee_min_usd: number;
  aura_fee_max_usd: number;
  store_deposit_rate: number;
  circulo_fee_rate: number;
  campaign_active: boolean;
  campaign_name: string | null;
  campaign_aura_fee_rate: number | null;
  campaign_aura_fee_min_usd: number | null;
  campaign_aura_fee_max_usd: number | null;
  campaign_circulo_fee_rate: number | null;
  campaign_starts_at: string | null;
  campaign_ends_at: string | null;
  updated_at?: string | null;
}

export interface EffectivePricing {
  auraFeeRate: number;
  auraFeeMinUsd: number;
  auraFeeMaxUsd: number;
  storeDepositRate: number;
  circuloFeeRate: number;
  isCampaignActive: boolean;
  activeCampaignName: string | null;
  campaignEndsAt: string | null;
}

export interface SplitBreakdownUsd {
  mode: SplitPaymentMode;
  totalUsd: number;
  storeAmountUsd: number;
  auraFeeUsd: number;
  remainingBalanceUsd: number;
}

export const DEFAULT_PRICING_CONFIG: PlatformPricingConfig = {
  aura_fee_rate: 0.04,
  aura_fee_min_usd: 0.5,
  aura_fee_max_usd: 25.0,
  store_deposit_rate: 0.3,
  circulo_fee_rate: 0.03,
  campaign_active: false,
  campaign_name: null,
  campaign_aura_fee_rate: null,
  campaign_aura_fee_min_usd: null,
  campaign_aura_fee_max_usd: null,
  campaign_circulo_fee_rate: null,
  campaign_starts_at: null,
  campaign_ends_at: null,
  updated_at: null,
};

export function normalizePricingConfig(raw?: Partial<PlatformPricingConfig> | null): PlatformPricingConfig {
  if (!raw) return { ...DEFAULT_PRICING_CONFIG };

  const numOr = (val: unknown, fallback: number) => {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  };
  const optNum = (val: unknown): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  };

  return {
    aura_fee_rate: numOr(raw.aura_fee_rate, DEFAULT_PRICING_CONFIG.aura_fee_rate),
    aura_fee_min_usd: Math.max(0.5, numOr(raw.aura_fee_min_usd, DEFAULT_PRICING_CONFIG.aura_fee_min_usd)),
    aura_fee_max_usd: Math.max(0.5, numOr(raw.aura_fee_max_usd, DEFAULT_PRICING_CONFIG.aura_fee_max_usd)),
    store_deposit_rate: numOr(raw.store_deposit_rate, DEFAULT_PRICING_CONFIG.store_deposit_rate),
    circulo_fee_rate: numOr(raw.circulo_fee_rate, DEFAULT_PRICING_CONFIG.circulo_fee_rate),
    campaign_active: Boolean(raw.campaign_active),
    campaign_name: raw.campaign_name ? String(raw.campaign_name).trim() : null,
    campaign_aura_fee_rate: optNum(raw.campaign_aura_fee_rate),
    campaign_aura_fee_min_usd: optNum(raw.campaign_aura_fee_min_usd),
    campaign_aura_fee_max_usd: optNum(raw.campaign_aura_fee_max_usd),
    campaign_circulo_fee_rate: optNum(raw.campaign_circulo_fee_rate),
    campaign_starts_at: raw.campaign_starts_at ? String(raw.campaign_starts_at) : null,
    campaign_ends_at: raw.campaign_ends_at ? String(raw.campaign_ends_at) : null,
    updated_at: raw.updated_at ? String(raw.updated_at) : null,
  };
}

export function resolveEffectivePricing(
  config: PlatformPricingConfig,
  now: Date = new Date()
): EffectivePricing {
  const c = normalizePricingConfig(config);
  const nowMs = now.getTime();

  let promoLive = Boolean(c.campaign_active);
  if (promoLive && c.campaign_starts_at) {
    const startMs = Date.parse(c.campaign_starts_at);
    if (Number.isFinite(startMs) && nowMs < startMs) promoLive = false;
  }
  if (promoLive && c.campaign_ends_at) {
    const endMs = Date.parse(c.campaign_ends_at);
    if (Number.isFinite(endMs) && nowMs > endMs) promoLive = false;
  }

  const auraFeeRate = promoLive && c.campaign_aura_fee_rate !== null
    ? c.campaign_aura_fee_rate
    : c.aura_fee_rate;
  const auraFeeMinUsd = Math.max(
    0.5,
    promoLive && c.campaign_aura_fee_min_usd !== null
      ? c.campaign_aura_fee_min_usd
      : c.aura_fee_min_usd
  );
  const auraFeeMaxUsd = Math.max(
    auraFeeMinUsd,
    promoLive && c.campaign_aura_fee_max_usd !== null
      ? c.campaign_aura_fee_max_usd
      : c.aura_fee_max_usd
  );
  const circuloFeeRate = promoLive && c.campaign_circulo_fee_rate !== null
    ? c.campaign_circulo_fee_rate
    : c.circulo_fee_rate;

  return {
    auraFeeRate,
    auraFeeMinUsd,
    auraFeeMaxUsd,
    storeDepositRate: c.store_deposit_rate,
    circuloFeeRate,
    isCampaignActive: promoLive,
    activeCampaignName: promoLive ? c.campaign_name || 'Campaña activa' : null,
    campaignEndsAt: promoLive ? c.campaign_ends_at : null,
  };
}

export const DEFAULT_EFFECTIVE_PRICING: EffectivePricing = resolveEffectivePricing(
  DEFAULT_PRICING_CONFIG
);

/**
 * Opción 1 (margen Aura sumado sobre el precio base del comercio):
 * - La tienda siempre recibe el 100% exacto de su precio base.
 * - Apartado 7d: storeDepositRate del precio base a tienda + tarifa Aura en SPIDI; resto en caja.
 * - Pago total: 100% del precio base a tienda + tarifa Aura en SPIDI; $0 en caja.
 */
export function computeSplitBreakdownWithConfig(
  basePriceUsd: number,
  mode: SplitPaymentMode | StorePaymentMode = 'deposit_35',
  pricing: EffectivePricing = DEFAULT_EFFECTIVE_PRICING
): SplitBreakdownUsd {
  const normalizedMode: SplitPaymentMode =
    mode === 'full_100' || mode === 'full_95' ? 'full_100' : 'deposit_35';

  const baseCents = Math.max(100, Math.round(basePriceUsd * 100));
  const minAuraCents = Math.max(50, Math.round(pricing.auraFeeMinUsd * 100));
  const maxAuraCents = Math.max(minAuraCents, Math.round(pricing.auraFeeMaxUsd * 100));
  const auraCents = Math.min(
    maxAuraCents,
    Math.max(minAuraCents, Math.round(baseCents * pricing.auraFeeRate))
  );

  const storeCents =
    normalizedMode === 'full_100'
      ? baseCents
      : Math.min(baseCents, Math.max(50, Math.round(baseCents * pricing.storeDepositRate)));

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

export function computeCirculoFeeWithConfig(
  subtotalUsd: number,
  pricing: EffectivePricing = DEFAULT_EFFECTIVE_PRICING
): number {
  return Math.max(0.5, Number((subtotalUsd * pricing.circuloFeeRate).toFixed(2)));
}
