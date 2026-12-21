'use client';

import { useState, useEffect, useMemo } from 'react';
import { Product, Store } from '@/types';
import GameProductCard from '../GameProductCard';
import './CatalogMode.css';
import GameControlBar from '../GameControlBar';
import { Zap, MapPin, Compass } from 'lucide-react';
import { useGameSound } from '@/hooks/useGameSound';
import { matchProductCategory } from '@/lib/categories';
import {
  CUMANA_CENTER,
  GeoPoint,
  calculateDistanceKm,
  formatDistance,
  getStoreCoordinates,
} from '@/lib/geoDistance';
import { useFavoriteStores } from '@/store/useFavoriteStores';
import { useFavoriteProducts } from '@/store/useFavoriteProducts';
import { matchProductFuzzy } from '@/lib/fuzzySearch';
import { hasActiveFlashDiscount } from '@/lib/flashDeals';
import { storeAcceptsCashea } from '@/lib/currency';

interface Props {
  products: Product[];
  stores?: Store[];
  onSelectProduct: (p: Product) => void;
  tasa?: number;
  selectedCity?: string;
}

export interface ActiveFiltersState {
  near: boolean;
  rating: boolean;
  favorites: boolean;
  followedStores?: boolean;
  cashea?: boolean;
}

export default function RebajasMode({
  products,
  stores = [],
  onSelectProduct,
  tasa = 500,
  selectedCity = 'Cumaná',
}: Props) {
  const { playTap } = useGameSound();
  const {
    favorites: favoriteStoreIds,
    toggleFavorite: toggleFavoriteStore,
    isFavorite: isFavoriteStore,
  } = useFavoriteStores();

  const {
    favorites: favoriteProductIds,
    toggleFavorite: toggleFavoriteProduct,
    isFavorite: isFavoriteProduct,
  } = useFavoriteProducts();

  // 1. Tick en vivo únicamente si existen ofertas con fecha de vencimiento real
  const hasTimedOffers = useMemo(
    () => products.some((p) => Boolean(p.discount_ends_at)),
    [products]
  );

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    if (!hasTimedOffers) return;
    // Actualizar cada 15s (y pausar en segundo plano) para no re-renderizar toda la grilla cada 1s en teléfonos
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setNowMs(Date.now());
    }, 15000);
    return () => clearInterval(timer);
  }, [hasTimedOffers]);

  // 2. Ubicación del usuario (por defecto Centro de Cumaná, con detección GPS real y caché local)
  const [userLocation, setUserLocation] = useState<GeoPoint>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('aura_user_location');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (
            parsed &&
            typeof parsed.latitude === 'number' &&
            typeof parsed.longitude === 'number'
          ) {
            return parsed;
          }
        }
      } catch {}
    }
    return CUMANA_CENTER;
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const loc = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          };
          setUserLocation(loc);
          try {
            localStorage.setItem('aura_user_location', JSON.stringify(loc));
          } catch {}
        },
        () => {},
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    }
  }, []);

  // 3. Diccionario de tiendas y cálculo de distancias
  const storesMap = useMemo(() => {
    const map = new Map<string, Store>();
    stores.forEach((s) => map.set(s.id, s));
    return map;
  }, [stores]);

  const storeDistances = useMemo(() => {
    const distMap = new Map<string, { km: number; formatted: string }>();
    stores.forEach((s) => {
      const coords = getStoreCoordinates(s);
      const km = calculateDistanceKm(userLocation, coords);
      distMap.set(s.id, { km, formatted: formatDistance(km) });
    });
    return distMap;
  }, [stores, userLocation]);

  // 4. Estados de búsqueda, categoría y filtros
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchInputValue, setSearchInputValue] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [activeFilters, setActiveFilters] = useState<ActiveFiltersState>({
    near: true,
    rating: false,
    favorites: false,
    followedStores: false,
  });

  const toggleFilter = (key: keyof ActiveFiltersState) => {
    playTap();
    setActiveFilters((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    playTap();
    setActiveQuery(searchInputValue.trim());
  };

  const handleClearSearch = () => {
    playTap();
    setSearchInputValue('');
    setActiveQuery('');
  };

  // 5. Ofertas activas y vigentes en la ciudad seleccionada (deduplicadas)
  const activeCityOffers = useMemo(() => {
    const seen = new Set<string>();
    const result: Product[] = [];
    for (const p of products) {
      const key = p.store_product_id || `${p.id}-${p.store_id || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (hasActiveFlashDiscount(p, nowMs)) {
        result.push(p);
      }
    }
    return result;
  }, [products, nowMs]);

  // 6. Filtrado y ordenamiento multi-criterio
  const filteredFlashProducts = useMemo(() => {
    const q = activeQuery.trim();
    let list = activeCityOffers;

    if (selectedCategory !== 'all') {
      list = list.filter((p) =>
        matchProductCategory(p.category, selectedCategory, p.subcategory, p.name)
      );
    }

    if (q) {
      list = list.filter((p) => {
        const store = p.store_id ? storesMap.get(p.store_id) : undefined;
        return matchProductFuzzy(p, q, store?.name);
      });
    }

    if (activeFilters.favorites && activeFilters.followedStores) {
      list = list.filter(
        (p) =>
          favoriteProductIds.includes(p.id) ||
          Boolean(p.store_id && favoriteStoreIds.includes(p.store_id))
      );
    } else if (activeFilters.favorites) {
      list = list.filter((p) => favoriteProductIds.includes(p.id));
    } else if (activeFilters.followedStores) {
      list = list.filter((p) => Boolean(p.store_id && favoriteStoreIds.includes(p.store_id)));
    }

    if (activeFilters.cashea) {
      list = list.filter((p) => {
        const store = p.store_id ? storesMap.get(p.store_id) : undefined;
        return storeAcceptsCashea(store);
      });
    }

    if (activeFilters.rating) {
      list = list.filter((p) => {
        const store = p.store_id ? storesMap.get(p.store_id) : undefined;
        const r = store?.rating ?? 4.8;
        return r >= 4.5;
      });
    }

    return [...list].sort((a, b) => {
      const distA = a.store_id ? (storeDistances.get(a.store_id)?.km ?? 999) : 999;
      const distB = b.store_id ? (storeDistances.get(b.store_id)?.km ?? 999) : 999;
      const storeA = a.store_id ? storesMap.get(a.store_id) : undefined;
      const storeB = b.store_id ? storesMap.get(b.store_id) : undefined;
      const ratingA = storeA?.rating ?? 4.8;
      const ratingB = storeB?.rating ?? 4.8;

      if (activeFilters.near) {
        if (activeFilters.rating && Math.abs(distA - distB) < 0.3) {
          return ratingB - ratingA;
        }
        return distA - distB;
      }

      if (activeFilters.rating) {
        return ratingB - ratingA;
      }

      return (b.discount_percent || 0) - (a.discount_percent || 0);
    });
  }, [
    activeCityOffers,
    selectedCategory,
    activeQuery,
    activeFilters,
    favoriteProductIds,
    favoriteStoreIds,
    storesMap,
    storeDistances,
  ]);

  const cityOffersCount = activeCityOffers.length;

  return (
    <div className="aura-mode">
      {/* 1. Encabezado minimalista con conteo real por ciudad */}
      <header className="aura-mode__header">
        <div className="aura-mode__heading">
          <span className="aura-mode__icon aura-mode__icon--rose" aria-hidden="true">
            <Zap size={16} />
          </span>
          <h2 className="aura-mode__title">Rebajas</h2>
        </div>

        <div
          className="aura-city-counter"
          title={`Ofertas activas en ${selectedCity}`}
        >
          <MapPin size={13} />
          <span>
            <strong>{cityOffersCount}</strong>{' '}
            {cityOffersCount === 1 ? 'oferta' : 'ofertas'} en {selectedCity}
          </span>
        </div>
      </header>

      {/* 2. Barra de búsqueda y filtros */}
      <GameControlBar
        searchPlaceholder="Buscar ofertas, marcas o tiendas..."
        searchValue={searchInputValue}
        onSearchChange={(val) => {
          setSearchInputValue(val);
          if (!val.trim()) setActiveQuery('');
        }}
        onSearchSubmit={handleSearchSubmit}
        onSearchClear={handleClearSearch}
        selectedCategory={selectedCategory}
        onSelectCategory={(catId) => setSelectedCategory(catId)}
        activeFilters={activeFilters}
        onToggleFilter={toggleFilter}
        favoritesCount={favoriteProductIds.length}
        followedStoresCount={favoriteStoreIds.length}
        accentColor="#f43f5e"
      />

      {/* 3. Cuadrícula de ofertas */}
      <div className="aura-product-grid">
        {filteredFlashProducts.map((product) => {
          const store = product.store_id ? storesMap.get(product.store_id) : undefined;
          const distance = product.store_id ? storeDistances.get(product.store_id)?.formatted : undefined;
          const storeRating =
            store?.rating !== undefined && store?.rating !== null ? Number(store.rating) : 5.0;
          const isFavProduct = isFavoriteProduct(product.id);
          const isFollowing = product.store_id ? isFavoriteStore(product.store_id) : false;

          const calcDiscount =
            product.discount_percent && product.discount_percent > 0
              ? product.discount_percent
              : product.regular_price_usd &&
                product.aura_price_usd &&
                product.regular_price_usd > product.aura_price_usd
              ? Math.round(
                  ((product.regular_price_usd - product.aura_price_usd) /
                    product.regular_price_usd) *
                    100
                )
              : 0;

          return (
            <GameProductCard
              key={product.store_product_id || `${product.id}-${product.store_id || ''}`}
              product={product}
              onSelect={onSelectProduct}
              badgeType="clearance"
              customBadge={calcDiscount > 0 ? `-${calcDiscount}%` : 'Oferta'}
              storeName={store?.name}
              storeRating={storeRating}
              distanceFormatted={distance}
              isFavoriteProduct={isFavProduct}
              onToggleFavoriteProduct={() => toggleFavoriteProduct(product.id)}
              isFollowingStore={isFollowing}
              onToggleFollowStore={
                product.store_id ? () => toggleFavoriteStore(product.store_id!) : undefined
              }
              nowMs={nowMs}
              tasa={tasa}
              acceptsCashea={storeAcceptsCashea(store)}
            />
          );
        })}

        {filteredFlashProducts.length === 0 && (
          <div className="aura-empty">
            <Compass size={30} className="aura-empty__icon" />
            <h4 className="aura-empty__title">Sin ofertas activas en {selectedCity}</h4>
            <p className="aura-empty__desc">
              {activeFilters.favorites
                ? 'Aún no tienes ofertas en favoritos.'
                : activeFilters.followedStores
                ? 'Tus vitrinas seguidas no tienen ofertas ahora.'
                : 'Prueba cambiando de categoría o limpiando los filtros.'}
            </p>
            {(selectedCategory !== 'all' ||
              activeQuery ||
              !activeFilters.near ||
              activeFilters.rating ||
              activeFilters.cashea ||
              activeFilters.favorites ||
              activeFilters.followedStores) && (
              <div className="aura-empty__actions">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('all');
                    handleClearSearch();
                    setActiveFilters({
                      near: true,
                      rating: false,
                      favorites: false,
                      followedStores: false,
                      cashea: false,
                    });
                  }}
                  className="aura-btn aura-btn--secondary"
                >
                  Limpiar filtros
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
