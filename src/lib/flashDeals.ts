import type { Product, Store } from '@/types';

export type FlashDurationKey = 'none' | 'keep' | '12h' | '24h' | '48h' | '72h' | '168h';

export const FLASH_DURATION_OPTIONS: Array<{ value: Exclude<FlashDurationKey, 'keep'>; label: string; hours: number | null }> = [
  { value: 'none', label: 'Hasta agotar stock (sin reloj)', hours: null },
  { value: '12h', label: '12 horas', hours: 12 },
  { value: '24h', label: '24 horas (1 día)', hours: 24 },
  { value: '48h', label: '48 horas (2 días)', hours: 48 },
  { value: '72h', label: '3 días', hours: 72 },
  { value: '168h', label: '7 días', hours: 168 },
];

export function computeDiscountEndsAt(
  duration: FlashDurationKey,
  existingEndsAt?: string | null
): string | null {
  if (duration === 'keep') {
    if (existingEndsAt && !isFlashOfferExpired(existingEndsAt)) {
      return existingEndsAt;
    }
    return null;
  }
  const match = FLASH_DURATION_OPTIONS.find((opt) => opt.value === duration);
  if (!match || !match.hours) return null;
  return new Date(Date.now() + match.hours * 3600 * 1000).toISOString();
}

export function normalizeCity(value?: string | null): string {
  const clean = (value || 'Cumaná')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return clean || 'cumana';
}

export function storeMatchesCity(store: Store | undefined, selectedCity: string): boolean {
  if (!selectedCity || normalizeCity(selectedCity) === 'todas') return true;
  const storeCity = normalizeCity(store?.city || 'Cumaná');
  return storeCity === normalizeCity(selectedCity);
}

export function isFlashOfferExpired(
  endsAt?: string | null,
  nowMs: number = Date.now()
): boolean {
  if (!endsAt) return false;
  const parsed = Date.parse(endsAt);
  if (Number.isNaN(parsed)) return false;
  return parsed <= nowMs;
}

export function hasActiveFlashDiscount(
  product: Product,
  nowMs: number = Date.now()
): boolean {
  if (isFlashOfferExpired(product.discount_ends_at, nowMs)) {
    return false;
  }

  return Boolean(
    product.has_discount ||
      (product.discount_percent && product.discount_percent > 0) ||
      (product.discount_percentage && product.discount_percentage > 0) ||
      product.is_clearance ||
      product.isOffer ||
      (product.regular_price_usd &&
        product.aura_price_usd &&
        product.aura_price_usd < product.regular_price_usd) ||
      (product.regular_price_usd &&
        product.price &&
        product.price < product.regular_price_usd) ||
      (product.sale_price &&
        product.regular_price_usd &&
        product.sale_price < product.regular_price_usd)
  );
}

export function getEffectiveProduct(
  product: Product,
  nowMs: number = Date.now()
): Product {
  if (!isFlashOfferExpired(product.discount_ends_at, nowMs)) {
    return product;
  }
  const regular = Number(product.regular_price_usd || product.price || 0);
  return {
    ...product,
    price: regular,
    aura_price_usd: regular,
    sale_price: null,
    discount_percent: 0,
    discount_percentage: 0,
    has_discount: false,
    isOffer: false,
    is_clearance: Boolean(product.stock && product.stock <= 2),
    clearance_badge: undefined,
    discount_ends_at: null,
  };
}

export function formatFlashCountdown(
  endsAt?: string | null,
  nowMs: number = Date.now()
): { text: string; urgent: boolean } | null {
  if (!endsAt) return null;
  const targetMs = Date.parse(endsAt);
  if (Number.isNaN(targetMs)) return null;

  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return null;

  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  if (days >= 1) {
    return {
      text: `${days}d ${String(hours).padStart(2, '0')}h`,
      urgent: false,
    };
  }

  return {
    text: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`,
    urgent: diffMs < 3 * 3600 * 1000,
  };
}
