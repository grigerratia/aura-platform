import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  DEFAULT_PRICING_CONFIG,
  normalizePricingConfig,
  resolveEffectivePricing,
  type EffectivePricing,
  type PlatformPricingConfig,
} from '@/lib/pricingConfig';

const CACHE_TTL_MS = 30_000;
let cachedConfig: PlatformPricingConfig | null = null;
let cachedAt = 0;

export function invalidatePricingCache() {
  cachedConfig = null;
  cachedAt = 0;
}

export async function getServerPlatformPricingConfig(
  forceRefresh = false
): Promise<PlatformPricingConfig> {
  if (!forceRefresh && cachedConfig && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedConfig;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('aura_platform_settings')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (error || !data) {
      return { ...DEFAULT_PRICING_CONFIG };
    }

    const normalized = normalizePricingConfig(data as Partial<PlatformPricingConfig>);
    cachedConfig = normalized;
    cachedAt = Date.now();
    return normalized;
  } catch {
    return { ...DEFAULT_PRICING_CONFIG };
  }
}

export async function getServerEffectivePricing(forceRefresh = false): Promise<EffectivePricing> {
  const config = await getServerPlatformPricingConfig(forceRefresh);
  return resolveEffectivePricing(config);
}
