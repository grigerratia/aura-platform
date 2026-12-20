'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import AuraLogo from '@/components/ui/AuraLogo';
import Link from 'next/link';
import { Product, Store } from '@/types';
import GameProductCard from '../GameProductCard';
import './CatalogMode.css';
import GameControlBar from '../GameControlBar';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Compass,
  X,
  ArrowRight,
  MapPin,
  Star,
  Heart,
  Compass as ExplorarIcon,
  Store as StoreIcon,
  MessageSquarePlus as EncargoIcon,
} from 'lucide-react';
import { useGameSound } from '@/hooks/useGameSound';
import { useEncargoStore } from '@/store/useEncargoStore';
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
import { getEffectiveProduct, hasActiveFlashDiscount } from '@/lib/flashDeals';
import { storeAcceptsCashea } from '@/lib/currency';
import {
  TasteProfile,
  loadTasteProfile,
  getSessionSeed,
  selectHeroProducts,
  rankExplorarProducts,
  recordSearchSignal,
  recordCategorySignal,
  recordProductFavorite,
  recordProductUnfavorite,
  recordStoreFollow,
} from '@/lib/tasteEngine';

interface Props {
  products: Product[];
  stores: Store[];
  onSelectProduct: (p: Product) => void;
  tasa?: number;
  selectedCity?: string;
  onShowAllCities?: () => void;
  onOpenRebajas?: () => void;
}

export interface ActiveFiltersState {
  near: boolean;
  rating: boolean;
  favorites: boolean;      // Mis productos favoritos ❤️
  followedStores?: boolean; // Mis vitrinas seguidas 🏪
  cashea?: boolean;
}

export default function ExplorarMode({
  products,
  stores = [],
  onSelectProduct,
  tasa = 500,
  selectedCity = 'Cumaná',
  onShowAllCities,
  onOpenRebajas,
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

  // 1. Ubicación del usuario (por defecto Centro de Cumaná, con detección GPS real y caché local)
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
        () => {},
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    }
  }, []);

  // 2. Diccionario de tiendas y cálculo de distancias
  const storesById = useMemo(() => {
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

  // 2.5 Tiendas / Vitrinas registradas reales (tienen owner_id o están verificadas)
  const registeredStores = useMemo(() => {
    const real = stores.filter(
      (s) => Boolean(s.owner_id) || s.verification_status === 'VERIFIED'
    );
    return real.length > 0 ? real : stores;
  }, [stores]);

  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [showStoresModal, setShowStoresModal] = useState(false);
  const { openEncargoWithQuery } = useEncargoStore();

  const selectedStore = useMemo(() => {
    return selectedStoreId ? storesById.get(selectedStoreId) : null;
  }, [selectedStoreId, storesById]);

  // 3. Estados de Búsqueda, Categoría y Filtros Multi-Selección
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [inputValue, setInputValue] = useState('');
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

  // Motor de gustos: lee una sola vez al entrar/recargar (no reordena en vivo para evitar saltos)
  const [tasteProfile, setTasteProfile] = useState<TasteProfile | null>(null);
  const [sessionSeed, setSessionSeed] = useState<number>(17);
  const [rankingFavProductIds, setRankingFavProductIds] = useState<string[]>(favoriteProductIds);
  const [rankingFavStoreIds, setRankingFavStoreIds] = useState<string[]>(favoriteStoreIds);
  const userToggledFavRef = useRef<boolean>(false);
  const heroTouchStartX = useRef<number | null>(null);

  useEffect(() => {
    setSessionSeed(getSessionSeed());
    setTasteProfile(loadTasteProfile());
  }, []);

  // Sincroniza favoritos hidratados solo antes de que el usuario toque un corazón en esta sesión
  useEffect(() => {
    if (!userToggledFavRef.current) {
      setRankingFavProductIds(favoriteProductIds);
    }
  }, [favoriteProductIds]);

  useEffect(() => {
    if (!userToggledFavRef.current) {
      setRankingFavStoreIds(favoriteStoreIds);
    }
  }, [favoriteStoreIds]);

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    playTap();
    const trimmed = inputValue.trim();
    setActiveQuery(trimmed);
    if (trimmed) {
      recordSearchSignal(trimmed, selectedCategory);
    }
  };

  const handleClearSearch = () => {
    playTap();
    setInputValue('');
    setActiveQuery('');
  };

  // 4. Filtrado y ordenamiento de productos en Explorar (con deduplicación para evitar duplicados como "Camisa Cubo")
  const filteredProducts = useMemo(() => {
    const q = activeQuery.trim();

    // Deduplicación preventiva por clave única (evita que el mismo producto aparezca dos veces)
    const seenKeys = new Set<string>();
    const deduplicatedList: Product[] = [];

    for (const p of products) {
      const dedupeKey = p.store_product_id || `${p.id}-${p.store_id || ''}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        deduplicatedList.push(p);
      }
    }

    let list = deduplicatedList;

    // DISTINCIÓN OFICIAL: Explorar muestra productos a precio regular (y ofertas cuya vigencia ya expiró).
    list = list
      .filter((p) => !hasActiveFlashDiscount(p))
      .map((p) => getEffectiveProduct(p));

    // Filtro por tiendas que aceptan Cashea en caja
    if (activeFilters.cashea) {
      list = list.filter((p) => {
        const st = p.store_id ? storesById.get(p.store_id) : undefined;
        return storeAcceptsCashea(st);
      });
    }

    // Filtro por Vitrina Comercial Activa (si el usuario seleccionó una tienda específica)
    if (selectedStoreId) {
      list = list.filter((p) => p.store_id === selectedStoreId);
    }

    // Filtro por categoría oficial (resuelve que no queden prendas en tecnología)
    if (selectedCategory !== 'all') {
      list = list.filter((p) =>
        matchProductCategory(p.category, selectedCategory, p.subcategory, p.name)
      );
    }

    // Filtro por búsqueda inteligente y fonética (nombre, descripción, marca, categoría, tienda, tallas)
    if (q) {
      list = list.filter((p) => {
        const store = p.store_id ? storesById.get(p.store_id) : undefined;
        return matchProductFuzzy(p, q, store?.name);
      });
    }

    // Filtro Personal Multi-Select: "Mis Favoritos" (❤️) y/o "Vitrinas que sigo" (🏪)
    // Cuando ambos están activos, se unen (OR): muestra tanto los productos favoritos como todo el catálogo de las tiendas seguidas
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
        const store = p.store_id ? storesById.get(p.store_id) : undefined;
        const r = store?.rating !== undefined && store?.rating !== null ? Number(store.rating) : 5.0;
        return r >= 4.5;
      });
    }

    // Ordenamiento inteligente congelado a la sesión (evita que tarjetas salten al desmarcar favoritos)
    return rankExplorarProducts(list, tasteProfile, {
      near: activeFilters.near,
      rating: activeFilters.rating,
      hasExplicitQuery: Boolean(q),
      storeDistances,
      storesById,
      favoriteProductIds: rankingFavProductIds,
      favoriteStoreIds: rankingFavStoreIds,
      sessionSeed,
    });
  }, [
    products,
    selectedCategory,
    activeQuery,
    activeFilters,
    favoriteProductIds,
    favoriteStoreIds,
    storesById,
    storeDistances,
    selectedStoreId,
    tasteProfile,
    sessionSeed,
    rankingFavProductIds,
    rankingFavStoreIds,
  ]);

  const [activeHeroIdx, setActiveHeroIdx] = useState(0);

  const { flashOffersCount, heroProducts } = useMemo(
    () =>
      selectHeroProducts(products, tasteProfile, {
        favoriteProductIds: rankingFavProductIds,
        favoriteStoreIds: rankingFavStoreIds,
        sessionSeed,
      }),
    [products, tasteProfile, rankingFavProductIds, rankingFavStoreIds, sessionSeed]
  );

  const safeHeroIdx = activeHeroIdx < heroProducts.length ? activeHeroIdx : 0;
  const activeHeroProduct = heroProducts[safeHeroIdx] || null;
  const activeHeroImg = activeHeroProduct
    ? activeHeroProduct.imageUrl || activeHeroProduct.image_url || ''
    : '';
  const activeHeroPrice = activeHeroProduct
    ? Number(activeHeroProduct.aura_price_usd || activeHeroProduct.price || 0)
    : 0;
  const activeHeroDiscount =
    activeHeroProduct && hasActiveFlashDiscount(activeHeroProduct)
      ? activeHeroProduct.discount_percent && activeHeroProduct.discount_percent > 0
        ? activeHeroProduct.discount_percent
        : activeHeroProduct.regular_price_usd &&
          activeHeroProduct.regular_price_usd > activeHeroPrice
        ? Math.round(
            ((activeHeroProduct.regular_price_usd - activeHeroPrice) /
              activeHeroProduct.regular_price_usd) *
              100
          )
        : 0
      : 0;

  const handleHeroTouchStart = (e: React.TouchEvent) => {
    heroTouchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleHeroTouchEnd = (e: React.TouchEvent) => {
    if (heroTouchStartX.current === null || heroProducts.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? heroTouchStartX.current;
    const delta = endX - heroTouchStartX.current;
    heroTouchStartX.current = null;
    if (Math.abs(delta) < 36) return;

    playTap();
    setActiveHeroIdx((prev) => {
      const cur = prev < heroProducts.length ? prev : 0;
      return delta < 0
        ? (cur + 1) % heroProducts.length
        : (cur - 1 + heroProducts.length) % heroProducts.length;
    });
  };

  const showHero =
    !activeQuery &&
    !selectedStoreId &&
    selectedCategory === 'all' &&
    !activeFilters.rating &&
    !activeFilters.cashea &&
    !activeFilters.favorites &&
    !activeFilters.followedStores;

  return (
    <div className="aura-mode">
      {/* 0. Hero minimalista (PC intacto · Móvil horizontal compacto alineado al catálogo) */}
      {showHero && (
        <section className="aura-hero" aria-label="Destacados de Aura">
          {/* ESCRITORIO (>= 820px): exactamente el diseño editorial de 2 columnas */}
          <div className="aura-hero__desk">
            <div className="aura-hero__left">
              <div className="aura-hero__meta">
                <AuraLogo variant="mark" height={15} />
                <span>{selectedCity}</span>
                {flashOffersCount > 0 && onOpenRebajas && (
                  <>
                    <span className="aura-hero__sep" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => {
                        playTap();
                        onOpenRebajas();
                      }}
                      className="aura-hero__flash"
                    >
                      {flashOffersCount} en Rebajas
                    </button>
                  </>
                )}
              </div>

              <h1 className="aura-hero__title">Ahorro a la vista.</h1>

              {heroProducts.length > 0 && (
                <div className="aura-hero__index" role="list">
                  {heroProducts.map((item, idx) => {
                    const isActive = idx === safeHeroIdx;
                    const itemPrice = Number(item.aura_price_usd || item.price || 0);
                    const isFlash = hasActiveFlashDiscount(item);
                    const discount =
                      isFlash && item.discount_percent && item.discount_percent > 0
                        ? item.discount_percent
                        : isFlash &&
                          item.regular_price_usd &&
                          item.regular_price_usd > itemPrice
                        ? Math.round(
                            ((item.regular_price_usd - itemPrice) / item.regular_price_usd) * 100
                          )
                        : 0;

                    return (
                      <button
                        key={item.store_product_id || `hero-${item.id}-${idx}`}
                        type="button"
                        role="listitem"
                        onMouseEnter={() => setActiveHeroIdx(idx)}
                        onFocus={() => setActiveHeroIdx(idx)}
                        onClick={() => {
                          playTap();
                          if (isActive) {
                            onSelectProduct(item);
                          } else {
                            setActiveHeroIdx(idx);
                          }
                        }}
                        className={`aura-hero__row ${isActive ? 'aura-hero__row--active' : ''}`}
                      >
                        <span className="aura-hero__num">0{idx + 1}</span>
                        <span className="aura-hero__name">{item.name}</span>
                        <span className="aura-hero__price">
                          ${itemPrice.toFixed(0)}
                          {discount > 0 && (
                            <span className="aura-hero__disc">-{discount}%</span>
                          )}
                        </span>
                        <ArrowRight size={13} className="aura-hero__arrow" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {activeHeroProduct && activeHeroImg && (
              <button
                type="button"
                onClick={() => {
                  playTap();
                  onSelectProduct(activeHeroProduct);
                }}
                aria-label={`Ver ${activeHeroProduct.name}`}
                className="aura-hero__stage"
              >
                <img
                  key={activeHeroProduct.store_product_id || activeHeroProduct.id}
                  src={activeHeroImg}
                  alt={activeHeroProduct.name}
                  loading="eager"
                  className="aura-hero__img"
                />
              </button>
            )}
          </div>

          {/* MÓVIL (< 820px): aire lateral real, sin repetir Cumaná, franja horizontal compacta */}
          <div
            className="aura-hero__mob"
            onTouchStart={handleHeroTouchStart}
            onTouchEnd={handleHeroTouchEnd}
          >
            <div className="aura-hero__mhead">
              <h1 className="aura-hero__mtitle">Ahorro a la vista.</h1>
              {heroProducts.length > 1 && (
                <div className="aura-hero__mnums" role="tablist" aria-label="Destacados">
                  {heroProducts.map((item, idx) => (
                    <button
                      key={item.store_product_id || `m-${item.id}-${idx}`}
                      type="button"
                      role="tab"
                      aria-selected={idx === safeHeroIdx}
                      onClick={() => {
                        playTap();
                        setActiveHeroIdx(idx);
                      }}
                      className={`aura-hero__mnum ${idx === safeHeroIdx ? 'aura-hero__mnum--active' : ''}`}
                    >
                      0{idx + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {activeHeroProduct && activeHeroImg && (
              <div className="aura-hero__msplit">
                <div className="aura-hero__mcopy">
                  <button
                    type="button"
                    onClick={() => {
                      playTap();
                      onSelectProduct(activeHeroProduct);
                    }}
                    className="aura-hero__mprod"
                  >
                    <span className="aura-hero__mname">{activeHeroProduct.name}</span>
                    <span className="aura-hero__mprice">
                      ${activeHeroPrice.toFixed(0)}
                      {activeHeroDiscount > 0 && (
                        <span className="aura-hero__disc"> -{activeHeroDiscount}%</span>
                      )}
                    </span>
                  </button>

                  {flashOffersCount > 0 && onOpenRebajas && (
                    <button
                      type="button"
                      onClick={() => {
                        playTap();
                        onOpenRebajas();
                      }}
                      className="aura-hero__mflash"
                    >
                      <span>{flashOffersCount} en Rebajas</span>
                      <ArrowRight size={12} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    onSelectProduct(activeHeroProduct);
                  }}
                  aria-label={`Ver ${activeHeroProduct.name}`}
                  className="aura-hero__mstage"
                >
                  <img
                    key={activeHeroProduct.store_product_id || activeHeroProduct.id}
                    src={activeHeroImg}
                    alt={activeHeroProduct.name}
                    loading="eager"
                    className="aura-hero__img"
                  />
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 1. Encabezado minimalista */}
      <header className="aura-mode__header">
        <div className="aura-mode__heading">
          <span className="aura-mode__icon aura-mode__icon--emerald" aria-hidden="true">
            <ExplorarIcon size={16} />
          </span>
          <h2 className="aura-mode__title">Explorar</h2>
        </div>

        <div className="aura-mode__actions">
          <button
            type="button"
            onClick={() => {
              playTap();
              openEncargoWithQuery(
                activeQuery || inputValue,
                selectedCategory !== 'all' ? selectedCategory : 'moda'
              );
            }}
            className="aura-pill-btn"
            title="Preguntar con El Encargo"
          >
            <EncargoIcon size={14} className="aura-icon--emerald" />
            <span className="aura-pill-btn__label-desktop">Encargo</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playTap();
              setShowStoresModal(true);
            }}
            className={`aura-pill-btn ${selectedStoreId ? 'aura-pill-btn--active' : ''}`}
          >
            <StoreIcon size={14} />
            <span>
              {selectedStore?.name
                ? selectedStore.name.length > 12
                  ? selectedStore.name.slice(0, 11) + '…'
                  : selectedStore.name
                : 'Vitrinas'}
            </span>
            {!selectedStoreId && (
              <span className="aura-pill-btn__count">{registeredStores.length}</span>
            )}
          </button>
        </div>
      </header>

      {/* 2. Barra de búsqueda y filtros */}
      <GameControlBar
        searchPlaceholder="Buscar producto, marca o tienda..."
        searchValue={inputValue}
        onSearchChange={(val) => {
          setInputValue(val);
          if (!val.trim()) setActiveQuery('');
        }}
        onSearchSubmit={handleSearchSubmit}
        onSearchClear={handleClearSearch}
        selectedCategory={selectedCategory}
        onSelectCategory={(cat) => {
          setSelectedCategory(cat);
          recordCategorySignal(cat);
        }}
        activeFilters={activeFilters}
        onToggleFilter={toggleFilter}
        favoritesCount={favoriteProductIds.length}
        followedStoresCount={favoriteStoreIds.length}
        accentColor="#00ffb2"
      />

      {/* 3. Barra compacta cuando hay una tienda filtrada */}
      {selectedStore && (
        <div className="aura-store-bar">
          <div className="aura-store-bar__info">
            <div className="aura-store-bar__avatar">
              {selectedStore.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="aura-store-bar__text">
              <h4 className="aura-store-bar__name">{selectedStore.name}</h4>
              <div className="aura-store-bar__sub">
                {selectedStore.zone && (
                  <span className="aura-store-item__meta-chip">
                    <MapPin size={10} className="aura-icon--emerald" />
                    {selectedStore.zone}
                  </span>
                )}
                <span>• {filteredProducts.length} prod.</span>
              </div>
            </div>
          </div>

          <div className="aura-store-bar__actions">
            <Link
              href={`/${selectedStore.slug}`}
              onClick={() => playTap()}
              className="aura-btn aura-btn--secondary"
            >
              <span>Tienda</span>
              <ArrowRight size={12} />
            </Link>
            <button
              type="button"
              aria-label="Ver todas las vitrinas"
              onClick={() => {
                playTap();
                setSelectedStoreId(null);
              }}
              className="aura-btn aura-btn--secondary aura-btn--icon"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* 4. Cuadrícula de productos */}
      <div className="aura-product-grid">
        {filteredProducts.map((product) => {
          const store = product.store_id ? storesById.get(product.store_id) : undefined;
          const distance = product.store_id ? storeDistances.get(product.store_id)?.formatted : undefined;
          const storeRating =
            store?.rating !== undefined && store?.rating !== null ? Number(store.rating) : 5.0;
          const isFavProduct = isFavoriteProduct(product.id);
          const isFollowing = product.store_id ? isFavoriteStore(product.store_id) : false;

          return (
            <GameProductCard
              key={product.store_product_id || `${product.id}-${product.store_id || ''}`}
              product={product}
              onSelect={onSelectProduct}
              hideDiscounts={true}
              storeName={store?.name}
              storeRating={storeRating}
              distanceFormatted={distance}
              isFavoriteProduct={isFavProduct}
              onToggleFavoriteProduct={() => {
                userToggledFavRef.current = true;
                if (isFavProduct) {
                  recordProductUnfavorite(product);
                } else {
                  recordProductFavorite(product);
                }
                toggleFavoriteProduct(product.id);
              }}
              isFollowingStore={isFollowing}
              onToggleFollowStore={
                product.store_id
                  ? () => {
                      userToggledFavRef.current = true;
                      if (!isFollowing) recordStoreFollow(product.store_id!);
                      toggleFavoriteStore(product.store_id!);
                    }
                  : undefined
              }
              onSelectStore={(storeId) => setSelectedStoreId(storeId)}
              tasa={tasa}
              acceptsCashea={storeAcceptsCashea(store)}
            />
          );
        })}

        {filteredProducts.length === 0 && (
          <div className="aura-empty">
            <Compass size={30} className="aura-empty__icon" />
            <h4 className="aura-empty__title">
              {stores.length === 0 && selectedCity !== 'Todas'
                ? `Aún no hay vitrinas en ${selectedCity}`
                : 'Sin resultados'}
            </h4>
            <p className="aura-empty__desc">
              {activeFilters.favorites
                ? 'Aún no tienes productos guardados.'
                : activeFilters.followedStores
                ? 'No hay productos de tus vitrinas seguidas.'
                : stores.length === 0 && selectedCity !== 'Todas'
                ? 'Explora las vitrinas disponibles en otras ciudades de Venezuela o pregunta con El Encargo.'
                : 'Prueba otro término o pregunta a las tiendas con El Encargo.'}
            </p>
            <div className="aura-empty__actions">
              {stores.length === 0 && selectedCity !== 'Todas' && onShowAllCities && (
                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    onShowAllCities();
                  }}
                  className="aura-btn aura-btn--primary"
                >
                  <MapPin size={14} />
                  <span>Ver vitrinas de Venezuela</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  playTap();
                  openEncargoWithQuery(
                    activeQuery || inputValue,
                    selectedCategory !== 'all' ? selectedCategory : 'moda'
                  );
                }}
                className={
                  stores.length === 0 && selectedCity !== 'Todas' && onShowAllCities
                    ? 'aura-btn aura-btn--secondary'
                    : 'aura-btn aura-btn--primary'
                }
              >
                <EncargoIcon size={14} />
                <span>Usar El Encargo</span>
              </button>

              {(selectedStoreId ||
                activeQuery ||
                selectedCategory !== 'all' ||
                !activeFilters.near ||
                activeFilters.rating ||
                activeFilters.favorites ||
                activeFilters.followedStores) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStoreId(null);
                    setSelectedCategory('all');
                    handleClearSearch();
                    setActiveFilters({
                      near: true,
                      rating: false,
                      favorites: false,
                      followedStores: false,
                    });
                  }}
                  className="aura-btn aura-btn--secondary"
                >
                  Limpiar filtros
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 5. Modal de Vitrinas */}
      <AnimatePresence>
        {showStoresModal && (
          <div
            className="aura-modal-backdrop"
            onClick={() => {
              playTap();
              setShowStoresModal(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="aura-modal"
            >
              <div className="aura-modal__header">
                <div className="aura-modal__title-wrap">
                  <StoreIcon size={16} className="aura-icon--emerald" />
                  <h3 className="aura-modal__title">Vitrinas</h3>
                  <span className="aura-modal__count">{registeredStores.length}</span>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => {
                    playTap();
                    setShowStoresModal(false);
                  }}
                  className="aura-btn aura-btn--secondary aura-btn--icon"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="aura-modal__body">
                {selectedStoreId && (
                  <button
                    type="button"
                    onClick={() => {
                      playTap();
                      setSelectedStoreId(null);
                      setShowStoresModal(false);
                    }}
                    className="aura-btn aura-btn--secondary"
                  >
                    <X size={13} />
                    <span>Ver todas las vitrinas</span>
                  </button>
                )}

                {registeredStores.map((store) => {
                  const isSelected = selectedStoreId === store.id;
                  const isFollowing = isFavoriteStore(store.id);
                  const storeProductsCount = products.filter((p) => p.store_id === store.id).length;
                  const distance = storeDistances.get(store.id)?.formatted;

                  return (
                    <div
                      key={store.id}
                      className={`aura-store-item ${isSelected ? 'aura-store-item--selected' : ''}`}
                    >
                      <div className="aura-store-item__top">
                        <div className="aura-store-item__left">
                          <div className="aura-store-bar__avatar">
                            {store.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="aura-store-bar__text">
                            <h4 className="aura-store-bar__name">{store.name}</h4>
                            <div className="aura-store-item__meta">
                              {store.zone && (
                                <span className="aura-store-item__meta-chip">
                                  <MapPin size={10} className="aura-icon--emerald" />
                                  {store.zone}
                                </span>
                              )}
                              {distance && <span>{distance}</span>}
                              <span>{storeProductsCount} prod.</span>
                              <span className="aura-store-item__meta-chip aura-store-item__meta-chip--rating">
                                <Star size={10} className="aura-icon--star" />
                                {(store.rating || 4.8).toFixed(1)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            playTap();
                            toggleFavoriteStore(store.id);
                          }}
                          className={`aura-follow-btn ${isFollowing ? 'aura-follow-btn--active' : ''}`}
                        >
                          <Heart size={11} className={isFollowing ? 'aura-icon--heart-active' : ''} />
                          <span>{isFollowing ? 'Siguiendo' : 'Seguir'}</span>
                        </button>
                      </div>

                      <div className="aura-store-item__actions">
                        <button
                          type="button"
                          onClick={() => {
                            playTap();
                            setSelectedStoreId(isSelected ? null : store.id);
                            setShowStoresModal(false);
                          }}
                          className={`aura-btn aura-btn--grow ${
                            isSelected ? 'aura-btn--primary' : 'aura-btn--secondary'
                          }`}
                        >
                          <ExplorarIcon size={12} />
                          <span>{isSelected ? 'Activa en Explorar' : 'Filtrar'}</span>
                        </button>

                        <Link
                          href={`/${store.slug}`}
                          onClick={() => playTap()}
                          className="aura-btn aura-btn--secondary"
                        >
                          <span>Tienda</span>
                          <ArrowRight size={12} className="aura-icon--emerald" />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
