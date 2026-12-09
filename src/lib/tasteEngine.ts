import { Product, Store } from '@/types';
import { AURA_OFFICIAL_CATEGORIES, matchProductCategory } from '@/lib/categories';
import { hasActiveFlashDiscount } from '@/lib/flashDeals';

const STORAGE_KEY = 'aura_taste_profile_v1';
const SESSION_SEED_KEY = 'aura_taste_session_seed_v1';
export const TASTE_UPDATED_EVENT = 'aura:taste-updated';

const STOP_WORDS = new Set([
  'para', 'con', 'sin', 'del', 'las', 'los', 'una', 'uno', 'por', 'que',
  'todo', 'toda', 'mas', 'muy', 'nuevo', 'nueva', 'original', 'oferta',
  'precio', 'tienda', 'aura', 'cumana', 'hoy', 'envio', 'gratis',
]);

export interface TasteProfile {
  categories: Record<string, number>;
  tokens: Record<string, number>;
  stores: Record<string, number>;
  avgPrice: number | null;
  priceSamples: number;
  interactions: number;
  updatedAt: number;
}

function emptyProfile(): TasteProfile {
  return {
    categories: {},
    tokens: {},
    stores: {},
    avgPrice: null,
    priceSamples: 0,
    interactions: 0,
    updatedAt: Date.now(),
  };
}

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTokens(text: string): string[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  const words = norm.split(' ').filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return Array.from(new Set(words)).slice(0, 8);
}

function inferCategoryId(product: Product): string | null {
  for (const cat of AURA_OFFICIAL_CATEGORIES) {
    if (matchProductCategory(product.category, cat.id, product.subcategory, product.name)) {
      return cat.id;
    }
  }
  const raw = normalizeText(product.category || '');
  return raw || null;
}

function decayMap(map: Record<string, number>, factor: number): Record<string, number> {
  const next: Record<string, number> = {};
  for (const [k, v] of Object.entries(map)) {
    const decayed = Number((v * factor).toFixed(3));
    if (decayed >= 0.25) next[k] = decayed;
  }
  return next;
}

function trimTopEntries(map: Record<string, number>, maxEntries: number): Record<string, number> {
  const entries = Object.entries(map);
  if (entries.length <= maxEntries) return map;
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, maxEntries));
}

function addWeight(map: Record<string, number>, key: string | null | undefined, delta: number, cap = 60) {
  if (!key) return;
  const clean = key.trim().toLowerCase();
  if (!clean) return;
  const next = Math.min(cap, Number(((map[clean] || 0) + delta).toFixed(2)));
  if (next <= 0.25) {
    delete map[clean];
  } else {
    map[clean] = next;
  }
}

export function getSessionSeed(): number {
  if (typeof window === 'undefined') return 17;
  try {
    const existing = sessionStorage.getItem(SESSION_SEED_KEY);
    if (existing) {
      const parsed = Number(existing);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    const fresh = Math.floor(Math.random() * 100000) + 1;
    sessionStorage.setItem(SESSION_SEED_KEY, String(fresh));
    return fresh;
  } catch {
    return 17;
  }
}

export function loadTasteProfile(): TasteProfile {
  if (typeof window === 'undefined') return emptyProfile();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyProfile();
    const parsed = JSON.parse(raw) as Partial<TasteProfile>;
    const profile: TasteProfile = {
      categories: parsed.categories && typeof parsed.categories === 'object' ? { ...parsed.categories } : {},
      tokens: parsed.tokens && typeof parsed.tokens === 'object' ? { ...parsed.tokens } : {},
      stores: parsed.stores && typeof parsed.stores === 'object' ? { ...parsed.stores } : {},
      avgPrice: typeof parsed.avgPrice === 'number' && Number.isFinite(parsed.avgPrice) ? parsed.avgPrice : null,
      priceSamples: typeof parsed.priceSamples === 'number' ? parsed.priceSamples : 0,
      interactions: typeof parsed.interactions === 'number' ? parsed.interactions : 0,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };

    // Decaimiento temporal: -15% por semana transcurrida sin interacciones
    const elapsedDays = (Date.now() - profile.updatedAt) / (1000 * 60 * 60 * 24);
    if (elapsedDays >= 1) {
      const weeks = elapsedDays / 7;
      const factor = Math.pow(0.85, weeks);
      profile.categories = decayMap(profile.categories, factor);
      profile.tokens = decayMap(profile.tokens, factor);
      profile.stores = decayMap(profile.stores, factor);
      profile.updatedAt = Date.now();
    }

    return profile;
  } catch {
    return emptyProfile();
  }
}

function saveTasteProfile(profile: TasteProfile) {
  if (typeof window === 'undefined') return;
  try {
    profile.categories = trimTopEntries(profile.categories, 16);
    profile.tokens = trimTopEntries(profile.tokens, 45);
    profile.stores = trimTopEntries(profile.stores, 30);
    profile.updatedAt = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    window.dispatchEvent(new CustomEvent(TASTE_UPDATED_EVENT));
  } catch {
    // silencioso si localStorage está restringido
  }
}

function bumpPricePreference(profile: TasteProfile, product: Product, weight = 1) {
  const price = Number(product.aura_price_usd || product.price || 0);
  if (!Number.isFinite(price) || price <= 0) return;
  const samples = profile.priceSamples || 0;
  if (profile.avgPrice === null || samples === 0) {
    profile.avgPrice = Number(price.toFixed(2));
    profile.priceSamples = weight;
    return;
  }
  const cappedSamples = Math.min(samples, 25);
  const nextAvg = (profile.avgPrice * cappedSamples + price * weight) / (cappedSamples + weight);
  profile.avgPrice = Number(nextAvg.toFixed(2));
  profile.priceSamples = cappedSamples + weight;
}

function recordProductSignal(
  product: Product,
  weights: { category: number; token: number; store: number; priceWeight: number }
) {
  if (typeof window === 'undefined' || !product) return;
  const profile = loadTasteProfile();
  const catId = inferCategoryId(product);
  addWeight(profile.categories, catId, weights.category);

  const tokens = extractTokens(`${product.name || ''} ${product.subcategory || ''}`);
  for (const tk of tokens) {
    addWeight(profile.tokens, tk, weights.token);
  }

  if (product.store_id) {
    addWeight(profile.stores, product.store_id, weights.store);
  }

  bumpPricePreference(profile, product, weights.priceWeight);
  profile.interactions += 1;
  saveTasteProfile(profile);
}

export function recordProductView(product: Product) {
  recordProductSignal(product, { category: 2, token: 1, store: 1, priceWeight: 1 });
}

export function recordProductFavorite(product: Product) {
  recordProductSignal(product, { category: 5, token: 2.2, store: 3, priceWeight: 2 });
}

export function recordProductUnfavorite(product: Product) {
  if (typeof window === 'undefined' || !product) return;
  const profile = loadTasteProfile();
  const catId = inferCategoryId(product);
  addWeight(profile.categories, catId, -3);

  const tokens = extractTokens(`${product.name || ''} ${product.subcategory || ''}`);
  for (const tk of tokens) {
    addWeight(profile.tokens, tk, -1.5);
  }
  if (product.store_id) {
    addWeight(profile.stores, product.store_id, -1.5);
  }
  saveTasteProfile(profile);
}

export function recordProductReserve(product: Product) {
  recordProductSignal(product, { category: 8, token: 3, store: 5, priceWeight: 3 });
}

export function recordStoreFollow(storeId: string) {
  if (typeof window === 'undefined' || !storeId) return;
  const profile = loadTasteProfile();
  addWeight(profile.stores, storeId, 5);
  profile.interactions += 1;
  saveTasteProfile(profile);
}

export function recordSearchSignal(query: string, categoryId?: string) {
  if (typeof window === 'undefined') return;
  const tokens = extractTokens(query);
  const hasCat = Boolean(categoryId && categoryId !== 'all');
  if (tokens.length === 0 && !hasCat) return;

  const profile = loadTasteProfile();
  for (const tk of tokens) {
    addWeight(profile.tokens, tk, 3);
  }
  if (hasCat && categoryId) {
    addWeight(profile.categories, categoryId, 3);
  }
  profile.interactions += 1;
  saveTasteProfile(profile);
}

export function recordCategorySignal(categoryId: string) {
  if (typeof window === 'undefined' || !categoryId || categoryId === 'all') return;
  const profile = loadTasteProfile();
  addWeight(profile.categories, categoryId, 2);
  profile.interactions += 1;
  saveTasteProfile(profile);
}

function deterministicJitter(key: string, seed: number): number {
  let hash = seed * 31;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 33 + key.charCodeAt(i)) % 1000003;
  }
  return (hash % 1000) / 1000; // 0..0.999
}

export function scoreProductAffinity(
  product: Product,
  profile: TasteProfile | null,
  ctx: {
    favoriteProductIds?: string[];
    favoriteStoreIds?: string[];
    sessionSeed?: number;
  } = {}
): number {
  const key = product.store_product_id || `${product.id}-${product.store_id || ''}`;
  const seed = ctx.sessionSeed ?? 17;
  let score = 0;

  if (ctx.favoriteProductIds?.includes(product.id)) {
    score += 4.5;
  }
  if (product.store_id && ctx.favoriteStoreIds?.includes(product.store_id)) {
    score += 3.5;
  }

  if (profile && profile.interactions > 0) {
    const catId = inferCategoryId(product);
    if (catId && profile.categories[catId]) {
      score += Math.min(18, profile.categories[catId] * 0.9);
    }

    if (product.store_id && profile.stores[product.store_id]) {
      score += Math.min(14, profile.stores[product.store_id] * 0.8);
    }

    const tokens = extractTokens(`${product.name || ''} ${product.subcategory || ''}`);
    let tokenScore = 0;
    for (const tk of tokens) {
      if (profile.tokens[tk]) {
        tokenScore += profile.tokens[tk] * 0.85;
      }
    }
    score += Math.min(16, tokenScore);

    // Suave afinidad por rango de precio habitual (nunca excluye, solo suma hasta +2.5)
    if (profile.avgPrice && profile.avgPrice > 0) {
      const p = Number(product.aura_price_usd || product.price || 0);
      if (p > 0) {
        const ratio = Math.max(p, profile.avgPrice) / Math.min(p, profile.avgPrice);
        if (ratio <= 1.6) score += 2.5;
        else if (ratio <= 2.4) score += 1.0;
      }
    }
  }

  // Ligero desempate determinístico por sesión (da vida al cold start sin causar flicker)
  score += deterministicJitter(key, seed) * 1.4;
  return score;
}

export function selectHeroProducts(
  products: Product[],
  profile: TasteProfile | null,
  ctx: {
    favoriteProductIds?: string[];
    favoriteStoreIds?: string[];
    sessionSeed?: number;
  } = {}
): { flashOffersCount: number; heroProducts: Product[] } {
  const seen = new Set<string>();
  const candidates: Array<{
    product: Product;
    score: number;
    isFlash: boolean;
    category: string;
  }> = [];
  let flashOffersCount = 0;

  for (const p of products) {
    const key = p.store_product_id || `${p.id}-${p.store_id || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const isFlash = hasActiveFlashDiscount(p);
    if (isFlash) flashOffersCount++;

    const hasImg = Boolean((p.imageUrl || p.image_url || '').trim());
    if (!hasImg) continue;

    const affinity = scoreProductAffinity(p, profile, ctx);
    const flashBoost = isFlash ? 2.2 : 0;
    candidates.push({
      product: p,
      score: affinity + flashBoost,
      isFlash,
      category: inferCategoryId(p) || 'general',
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  const picked: Product[] = [];
  const usedStores = new Set<string>();
  const usedCategories = new Set<string>();

  const tryPick = (requireNewStore: boolean, requireNewCategory: boolean, preferDiscovery = false) => {
    const pool = preferDiscovery ? [...candidates].reverse() : candidates;
    for (const c of pool) {
      if (picked.includes(c.product)) continue;
      if (requireNewStore && c.product.store_id && usedStores.has(c.product.store_id)) continue;
      if (requireNewCategory && usedCategories.has(c.category)) continue;
      picked.push(c.product);
      if (c.product.store_id) usedStores.add(c.product.store_id);
      usedCategories.add(c.category);
      return true;
    }
    return false;
  };

  // Slot 1 y 2: máxima afinidad cuidando diversidad de tienda y rubro
  for (let slot = 0; slot < 2 && picked.length < Math.min(3, candidates.length); slot++) {
    if (!tryPick(true, true)) {
      if (!tryPick(true, false)) {
        if (!tryPick(false, true)) {
          tryPick(false, false);
        }
      }
    }
  }

  // Slot 3: si el usuario ya tiene historial, reservar 1 espacio de descubrimiento (anti-burbuja)
  if (picked.length < Math.min(3, candidates.length)) {
    const useDiscovery = Boolean(profile && profile.interactions >= 3 && candidates.length >= 4);
    if (!tryPick(true, true, useDiscovery)) {
      if (!tryPick(false, true, useDiscovery)) {
        tryPick(false, false, false);
      }
    }
  }

  return { flashOffersCount, heroProducts: picked };
}

export function rankExplorarProducts(
  list: Product[],
  profile: TasteProfile | null,
  opts: {
    near: boolean;
    rating: boolean;
    hasExplicitQuery: boolean;
    storeDistances: Map<string, { km: number; formatted: string }>;
    storesById: Map<string, Store>;
    favoriteProductIds: string[];
    favoriteStoreIds: string[];
    sessionSeed: number;
  }
): Product[] {
  const {
    near,
    rating,
    hasExplicitQuery,
    storeDistances,
    storesById,
    favoriteProductIds,
    favoriteStoreIds,
    sessionSeed,
  } = opts;

  const hasTaste = Boolean(
    (profile && profile.interactions > 0) ||
      favoriteProductIds.length > 0 ||
      favoriteStoreIds.length > 0
  );

  // Si hay búsqueda explícita o filtro estricto sin historial, priorizamos cercanía/rating clásico
  if (hasExplicitQuery || (!hasTaste && rating && !near)) {
    return [...list].sort((a, b) => {
      const distA = a.store_id ? (storeDistances.get(a.store_id)?.km ?? 999) : 999;
      const distB = b.store_id ? (storeDistances.get(b.store_id)?.km ?? 999) : 999;
      const storeA = a.store_id ? storesById.get(a.store_id) : undefined;
      const storeB = b.store_id ? storesById.get(b.store_id) : undefined;
      const ratingA = storeA?.rating !== undefined && storeA?.rating !== null ? Number(storeA.rating) : 5.0;
      const ratingB = storeB?.rating !== undefined && storeB?.rating !== null ? Number(storeB.rating) : 5.0;

      if (near) {
        if (rating && Math.abs(distA - distB) < 0.3) return ratingB - ratingA;
        return distA - distB;
      }
      if (rating) return ratingB - ratingA;
      return (b.discount_percent || 0) - (a.discount_percent || 0);
    });
  }

  // Ranking combinado: Afinidad de gustos + cercanía local + reputación de tienda
  const scored = list.map((p) => {
    const distKm = p.store_id ? (storeDistances.get(p.store_id)?.km ?? 8) : 8;
    const store = p.store_id ? storesById.get(p.store_id) : undefined;
    const storeRating =
      store?.rating !== undefined && store?.rating !== null ? Number(store.rating) : 5.0;

    const affinity = scoreProductAffinity(p, profile, {
      favoriteProductIds,
      favoriteStoreIds,
      sessionSeed,
    });

    // Cercanía aporta hasta +6 pts cuando 'Más cerca primero' está activo
    const proximityScore = near ? Math.max(0, 6 - distKm * 0.75) : 0;
    const ratingScore = rating ? storeRating * 2.2 : storeRating * 0.4;

    return {
      product: p,
      total: affinity + proximityScore + ratingScore,
      affinity,
      category: inferCategoryId(p) || 'general',
    };
  });

  scored.sort((a, b) => b.total - a.total);

  // Anti-burbuja en Explorar: cada 5to elemento inserta un producto de categoría distinta si hay variedad
  if (!hasTaste || scored.length <= 5) {
    return scored.map((s) => s.product);
  }

  const ordered: typeof scored = [];
  const remaining = [...scored];

  while (remaining.length > 0) {
    const pos = ordered.length;
    if (pos > 0 && pos % 5 === 4 && remaining.length > 1) {
      const dominantCat = ordered[pos - 1].category;
      const diffIdx = remaining.findIndex((item) => item.category !== dominantCat);
      if (diffIdx > 0) {
        ordered.push(remaining.splice(diffIdx, 1)[0]);
        continue;
      }
    }
    ordered.push(remaining.shift()!);
  }

  return ordered.map((s) => s.product);
}
