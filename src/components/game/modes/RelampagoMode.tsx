'use client';

import { useState, useEffect, useMemo } from 'react';
import { Product, Store } from '@/types';
import GameProductCard from '../GameProductCard';
import { QuickViewModal } from '@/components/QuickViewModal';
import ThanosCard from '@/components/vfx/ThanosCard';
import AuroraParticles from '../AuroraParticles';
import GameControlBar from '../GameControlBar';
import { AnimatePresence } from 'framer-motion';
import {
  Zap,
  Clock,
  Compass,
} from 'lucide-react';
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

interface Props {
  products: Product[];
  stores?: Store[];
  onSelectProduct: (p: Product) => void;
  tasa?: number;
}

export interface ActiveFiltersState {
  near: boolean;
  rating: boolean;
  favorites: boolean;      // Mis favoritos ❤️
  followedStores?: boolean; // Vitrinas que sigo 🏪
}

export default function RelampagoMode({
  products,
  stores = [],
  onSelectProduct,
  tasa = 500,
}: Props) {
  const { playTap } = useGameSound();
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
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

  // 1. Reloj real hasta el cierre del día en Venezuela (America/Caracas)
  const [timeLeft, setTimeLeft] = useState({ hours: 0, minutes: 0, seconds: 0 });

  useEffect(() => {
    const calcularRestanteHoy = () => {
      const partes = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'America/Caracas',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).formatToParts(new Date());

      const h = Number(partes.find((p) => p.type === 'hour')?.value || 0);
      const m = Number(partes.find((p) => p.type === 'minute')?.value || 0);
      const s = Number(partes.find((p) => p.type === 'second')?.value || 0);

      const segundosTranscurridos = h * 3600 + m * 60 + s;
      const segundosRestantes = Math.max(0, 86400 - segundosTranscurridos);

      setTimeLeft({
        hours: Math.floor(segundosRestantes / 3600),
        minutes: Math.floor((segundosRestantes % 3600) / 60),
        seconds: segundosRestantes % 60,
      });
    };

    calcularRestanteHoy();
    const timer = setInterval(calcularRestanteHoy, 1000);
    return () => clearInterval(timer);
  }, []);

  // 2. Ubicación del usuario (por defecto Centro de Cumaná, con detección GPS real y caché local)
  const [userLocation, setUserLocation] = useState<GeoPoint>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('aura_user_location');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && typeof parsed.latitude === 'number' && typeof parsed.longitude === 'number') {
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
        () => {
          // Si el usuario no otorga permiso, se mantiene Cumaná Centro sin romper la experiencia
        },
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

  // 4. Estados de Búsqueda, Categoría y Filtros Multi-Selección (Sin píldoras)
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

  // 5. Filtrado y Ordenamiento Multi-Criterio de Productos Flash
  const filteredFlashProducts = useMemo(() => {
    const q = activeQuery.trim();

    // Deduplicación preventiva por ID o Nombre
    const seen = new Set<string>();
    const dedupeProducts = products.filter((p) => {
      const key = p.store_product_id || `${p.id}-${p.store_id || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    let list = dedupeProducts;

    // RELÁMPAGO: EXCLUSIVAMENTE PRODUCTOS CON DESCUENTO U OFERTA FLASH
    // Distinción oficial: Las ofertas y descuentos viven aquí, nunca en Radar.
    list = list.filter((p) => {
      const hasDiscount = Boolean(
        p.has_discount ||
        (p.discount_percent && p.discount_percent > 0) ||
        (p.discount_percentage && p.discount_percentage > 0) ||
        p.is_clearance ||
        p.isOffer ||
        (p.regular_price_usd && p.aura_price_usd && p.aura_price_usd < p.regular_price_usd) ||
        (p.regular_price_usd && p.price && p.price < p.regular_price_usd) ||
        (p.sale_price && p.regular_price_usd && p.sale_price < p.regular_price_usd)
      );
      return hasDiscount;
    });

    // Filtro por categoría oficial
    if (selectedCategory !== 'all') {
      list = list.filter((p) =>
        matchProductCategory(p.category, selectedCategory, p.subcategory, p.name)
      );
    }

    // Filtro por búsqueda inteligente y fonética (nombre, descripción, marca, categoría, tienda)
    if (q) {
      list = list.filter((p) => {
        const store = p.store_id ? storesMap.get(p.store_id) : undefined;
        return matchProductFuzzy(p, q, store?.name);
      });
    }

    // Filtro Personal Multi-Select: "Mis Favoritos" (❤️) y/o "Vitrinas que sigo" (🏪)
    // Cuando ambos están activos, se unen (OR): muestra tanto las ofertas favoritas como las liquidaciones de tiendas seguidas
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

    // Filtro MULTI-SELECT 3: "Mejor Atención" (rating >= 4.5)
    if (activeFilters.rating) {
      list = list.filter((p) => {
        const store = p.store_id ? storesMap.get(p.store_id) : undefined;
        const r = store?.rating ?? 4.8;
        return r >= 4.5;
      });
    }

    // Ordenamiento combinado simultáneo
    return list.sort((a, b) => {
      const distA = a.store_id ? (storeDistances.get(a.store_id)?.km ?? 999) : 999;
      const distB = b.store_id ? (storeDistances.get(b.store_id)?.km ?? 999) : 999;
      const storeA = a.store_id ? storesMap.get(a.store_id) : undefined;
      const storeB = b.store_id ? storesMap.get(b.store_id) : undefined;
      const ratingA = storeA?.rating ?? 4.8;
      const ratingB = storeB?.rating ?? 4.8;

      // Si "Más cerca" está activado:
      if (activeFilters.near) {
        if (activeFilters.rating && Math.abs(distA - distB) < 0.3) {
          return ratingB - ratingA;
        }
        return distA - distB;
      }

      // Si solo "Mejor atención" está activado:
      if (activeFilters.rating) {
        return ratingB - ratingA;
      }

      // Por defecto: mayor descuento
      return (b.discount_percent || 0) - (a.discount_percent || 0);
    });
  }, [
    products,
    selectedCategory,
    activeQuery,
    activeFilters,
    favoriteProductIds,
    favoriteStoreIds,
    storesMap,
    storeDistances,
  ]);

  return (
    <div className="space-y-3.5 sm:space-y-4 pb-24 select-none">
      
      {/* 1. ENCABEZADO COMPACTO CON PARTÍCULAS AURORA Y ESTILO WELCOME PORTAL */}
      <div className="relative mx-4 rounded-2xl sm:rounded-3xl overflow-hidden bg-[#050b16]/85 backdrop-blur-xl py-3 px-4 sm:py-3.5 sm:px-5 shadow-[0_15px_35px_rgba(0,0,0,0.5)]">
        {/* Reflejo especular superior fino de 1px */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-rose-400/40 to-transparent" />

        {/* Halo de luz ambiental interna */}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(220px_circle_at_15%_0%,rgba(244,63,94,0.12),transparent_75%)]" />

        {/* Partículas vivas en el fondo del header */}
        <div className="pointer-events-none absolute inset-0 opacity-85 overflow-hidden">
          <AuroraParticles count={18} colors={['#f43f5e', '#fb7185', '#f59e0b', '#fbbf24', '#fda4af']} />
        </div>

        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-1.5 text-rose-400 text-[10px] sm:text-xs font-semibold tracking-wider uppercase">
              <Zap size={13} className="fill-rose-400 text-rose-400 drop-shadow-[0_0_6px_rgba(244,63,94,0.6)]" />
              <span>Liquidaciones & Oportunidades del Día</span>
            </div>

            <h2 className="text-lg sm:text-xl md:text-2xl font-black tracking-tight bg-gradient-to-r from-rose-300 via-amber-200 to-rose-400 bg-clip-text text-transparent">
              Relámpago Aura
            </h2>

            <p className="text-[11px] sm:text-xs font-light text-slate-400 truncate max-w-sm sm:max-w-md hidden sm:block">
              Últimas unidades a precio de remate físico y cupos gastronómicos antes de cerrar caja.
            </p>
          </div>

          {/* Reloj Digital de Cuenta Regresiva Compacto */}
          <div className="bg-[#030812]/90 backdrop-blur-xl rounded-xl px-3 py-1.5 flex items-center gap-2 shrink-0 shadow-inner">
            <Clock size={15} className="text-rose-400 animate-pulse drop-shadow-[0_0_6px_rgba(244,63,94,0.5)]" />
            <div className="flex flex-col text-right">
              <span className="text-[9px] uppercase font-light text-slate-400">Vence hoy</span>
              <div className="flex items-center gap-0.5 font-mono text-xs sm:text-sm font-bold text-slate-100">
                <span>{String(timeLeft.hours).padStart(2, '0')}</span>
                <span className="text-rose-400">:</span>
                <span>{String(timeLeft.minutes).padStart(2, '0')}</span>
                <span className="text-rose-400">:</span>
                <span className="text-rose-400">{String(timeLeft.seconds).padStart(2, '0')}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. BARRA INTEGRADA: BUSCADOR, CATEGORÍAS Y FILTROS EN UNA SOLA FILA */}
      <GameControlBar
        searchPlaceholder="Buscar en relámpago, marcas o tiendas..."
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

      {/* 3. CUADRÍCULA DIRECTA: 5 COLUMNAS EN PC, 2 EN MÓVIL (SEPARACIÓN DE 4PX EN MÓVILES) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-1 sm:gap-3 lg:gap-4 px-2 sm:px-4">
        <AnimatePresence mode="popLayout">
          {filteredFlashProducts.map((product) => {
            const store = product.store_id ? storesMap.get(product.store_id) : undefined;
            const distance = product.store_id ? storeDistances.get(product.store_id)?.formatted : undefined;
            const storeRating = store?.rating !== undefined && store?.rating !== null ? Number(store.rating) : 5.0;
            const isFavProduct = isFavoriteProduct(product.id);
            const isFollowing = product.store_id ? isFavoriteStore(product.store_id) : false;

            const calcDiscount = product.discount_percent && product.discount_percent > 0
              ? product.discount_percent
              : (product.regular_price_usd && product.aura_price_usd && product.regular_price_usd > product.aura_price_usd)
              ? Math.round(((product.regular_price_usd - product.aura_price_usd) / product.regular_price_usd) * 100)
              : 0;

            return (
              <ThanosCard key={product.store_product_id || `${product.id}-${product.store_id || ''}`} intensity="epic">
                <GameProductCard
                  product={product}
                  onSelect={onSelectProduct}
                  onViewDetails={(p) => setQuickViewProduct(p)}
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
                />
              </ThanosCard>
            );
          })}
        </AnimatePresence>

        {filteredFlashProducts.length === 0 && (
          <div className="col-span-full py-16 text-center space-y-3 bg-[#050b16]/75 backdrop-blur-xl rounded-3xl p-6 shadow-xl">
            <Compass size={36} className="text-rose-400/50 mx-auto" />
            <h4 className="text-sm font-semibold text-slate-200">
              {activeFilters.favorites && activeFilters.followedStores
                ? 'No encontramos ofertas de tus favoritos ni de tus vitrinas seguidas'
                : activeFilters.favorites
                ? 'No tienes productos en tus favoritos'
                : activeFilters.followedStores
                ? 'No hay liquidaciones de tus vitrinas seguidas'
                : 'No encontramos remates activos con estos criterios'}
            </h4>
            <p className="text-xs text-slate-400 max-w-sm mx-auto font-light">
              {activeFilters.favorites && activeFilters.followedStores
                ? 'Guarda ofertas con el corazón o sigue vitrinas para ver sus liquidaciones juntas aquí.'
                : activeFilters.favorites
                ? 'Toca el corazón en cualquier producto para guardarlo en tus favoritos.'
                : activeFilters.followedStores
                ? 'Sigue vitrinas comerciales tocando "+ Seguir" para ver sus remates exclusivos aquí.'
                : 'Prueba cambiando de categoría, borrando la búsqueda o desactivando filtros.'}
            </p>
            {(selectedCategory !== 'all' || activeQuery || !activeFilters.near || activeFilters.rating || activeFilters.favorites || activeFilters.followedStores) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('all');
                  handleClearSearch();
                  setActiveFilters({ near: true, rating: false, favorites: false, followedStores: false });
                }}
                className="mt-2 cursor-pointer bg-gradient-to-r from-emerald-800 to-teal-700 hover:from-[#00ffb2] hover:to-emerald-400 text-slate-100 hover:text-black font-bold px-4 py-2 rounded-xl text-xs transition active:scale-95"
              >
                Restablecer filtros
              </button>
            )}
          </div>
        )}
      </div>

      {/* Modal de Vista Rápida de Detalles del Producto */}
      <QuickViewModal
        product={quickViewProduct}
        isOpen={!!quickViewProduct}
        onClose={() => setQuickViewProduct(null)}
        store={quickViewProduct?.store_id ? storesMap.get(quickViewProduct.store_id) : undefined}
        tasa={tasa}
        onSelectProduct={(p) => {
          setQuickViewProduct(null);
          onSelectProduct(p);
        }}
      />

    </div>
  );
}
