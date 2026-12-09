'use client';
import { storeAcceptsCashea } from '@/lib/currency';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Product, Store } from '@/types';
import GameControlBar from '../GameControlBar';
import './CirculosMode.css';
import '../GameProductCard.css';
import './CatalogMode.css';
import CirculoJoinModal from '../CirculoJoinModal';
import {
  Users,
  Flame,
  MapPin,
  Star,
  Heart,
  Compass,
  CheckCircle2,
  Sparkles,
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
import { supabase } from '@/lib/supabase';
import {
  GrupoCirculo,
  MiembroCirculo,
  claveProductoCirculo,
  obtenerEstadoCirculos,
  obtenerGrupoCirculoPorId,
  formatearTiempoRestanteCirculo,
} from '@/lib/circulos';

interface Props {
  products: Product[];
  stores?: Store[];
  onSelectProduct: (p: Product) => void;
  tasa?: number;
  initialCirculoGroupId?: string | null;
  onInitialCirculoHandled?: () => void;
}

export interface ActiveFiltersState {
  near: boolean;
  rating: boolean;
  favorites: boolean;
  followedStores?: boolean;
  cashea?: boolean;
}

export default function CirculosMode({
  products,
  stores = [],
  tasa = 500,
  initialCirculoGroupId = null,
  onInitialCirculoHandled,
}: Props) {
  const router = useRouter();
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

  // Estado real de grupos y participaciones en Supabase
  const [gruposPorProducto, setGruposPorProducto] = useState<Record<string, GrupoCirculo>>({});
  const [miembrosPorGrupo, setMiembrosPorGrupo] = useState<Record<string, MiembroCirculo>>({});
  const [productoEnModal, setProductoEnModal] = useState<Product | null>(null);

  const recargarCirculos = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const estado = await obtenerEstadoCirculos(session?.user?.id || null);
      setGruposPorProducto(estado.gruposPorProducto);
      setMiembrosPorGrupo(estado.miembrosPorGrupo);
    } catch {}
  }, []);

  useEffect(() => {
    recargarCirculos();

    // Escuchar actualizaciones en vivo de grupos de círculo
    const canal = supabase
      .channel('circulos_live_groups')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'circulo_groups' },
        () => {
          recargarCirculos();
        }
      )
      .subscribe();

    const onCompleted = () => recargarCirculos();
    window.addEventListener('aura_ticket_completed', onCompleted);
    return () => {
      window.removeEventListener('aura_ticket_completed', onCompleted);
      supabase.removeChannel(canal);
    };
  }, [recargarCirculos]);

  // Abrir automáticamente la sala si el usuario entró por un enlace de WhatsApp (?circulo=<id>)
  useEffect(() => {
    if (!initialCirculoGroupId || products.length === 0) return;
    let cancelado = false;

    const abrirDesdeDeepLink = async () => {
      const grupo = await obtenerGrupoCirculoPorId(initialCirculoGroupId);
      if (cancelado || !grupo) return;

      const prod = products.find(
        (p) => p.id === grupo.product_id && p.store_id === grupo.store_id
      ) || products.find((p) => p.id === grupo.product_id);

      if (prod) {
        await recargarCirculos();
        setGruposPorProducto((prev) => ({
          ...prev,
          [claveProductoCirculo(grupo.store_id, grupo.product_id)]: grupo,
        }));
        setProductoEnModal(prod);
      }
      onInitialCirculoHandled?.();
    };

    abrirDesdeDeepLink();
    return () => {
      cancelado = true;
    };
  }, [initialCirculoGroupId, products, onInitialCirculoHandled]);

  // Ubicación del usuario
  const [userLocation, setUserLocation] = useState<GeoPoint>(CUMANA_CENTER);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserLocation({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
        },
        () => {},
        { timeout: 5000 }
      );
    }
  }, []);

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

  // Filtrar EXCLUSIVAMENTE productos reales con venta al mayor habilitada
  const filteredCirculoProducts = useMemo(() => {
    const q = activeQuery.trim();

    const seen = new Set<string>();
    const dedupeProducts = products.filter((p) => {
      const key = p.store_product_id || `${p.id}-${p.store_id || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    let list = dedupeProducts.filter((p) =>
      Boolean(
        p.is_wholesale ||
        (p.wholesale_min_units && p.wholesale_min_units > 1) ||
        p.specs?.is_wholesale ||
        (p.specs?.wholesale_min_units && p.specs.wholesale_min_units > 1)
      )
    );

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
        const st = stores.find((item) => item.id === p.store_id);
        return storeAcceptsCashea(st);
      });
    }

    if (activeFilters.rating) {
      list = list.filter((p) => {
        const store = p.store_id ? storesMap.get(p.store_id) : undefined;
        const r = store?.rating ?? 4.8;
        return r >= 4.5;
      });
    }

    return list.sort((a, b) => {
      // Priorizar primero los círculos que ya tienen participantes activos
      const grupoA = gruposPorProducto[claveProductoCirculo(a.store_id, a.id)];
      const grupoB = gruposPorProducto[claveProductoCirculo(b.store_id, b.id)];
      const avanceA = grupoA?.current_units || 0;
      const avanceB = grupoB?.current_units || 0;
      if (avanceA !== avanceB) return avanceB - avanceA;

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

      return 0;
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
    gruposPorProducto,
  ]);

  const grupoModal = productoEnModal
    ? gruposPorProducto[claveProductoCirculo(productoEnModal.store_id, productoEnModal.id)]
    : undefined;
  const miembroModal = grupoModal ? miembrosPorGrupo[grupoModal.id] : undefined;

  return (
    <div className="aura-mode">
      {/* 1. Encabezado minimalista */}
      <header className="aura-mode__header">
        <div className="aura-mode__heading">
          <span className="aura-mode__icon aura-mode__icon--violet" aria-hidden="true">
            <Users size={16} />
          </span>
          <h2 className="aura-mode__title">Circulos</h2>
        </div>

        <div className="aura-circulo-live">
          <Flame size={13} className="aura-icon--violet" />
          <span>{Object.keys(gruposPorProducto).length} activas</span>
        </div>
      </header>

      {/* 2. Barra de búsqueda y filtros */}
      <GameControlBar
        searchPlaceholder="Buscar circulos, marcas o tiendas..."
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
        accentColor="#8b5cf6"
      />

      {/* 3. Cuadrícula de circulos */}
      <div className="aura-product-grid">
        {filteredCirculoProducts.map((product) => {
          const store = product.store_id ? storesMap.get(product.store_id) : undefined;
          const distance = product.store_id ? storeDistances.get(product.store_id)?.formatted : undefined;
          const storeRating = store?.rating ?? 4.8;
          const isFavProduct = isFavoriteProduct(product.id);
          const isFollowing = product.store_id ? isFavoriteStore(product.store_id) : false;

          const grupo = gruposPorProducto[claveProductoCirculo(product.store_id, product.id)];
          const miParticipacion = grupo ? miembrosPorGrupo[grupo.id] : undefined;

          const targetCount = Math.max(
            2,
            Number(grupo?.target_units || product.wholesale_min_units || 6)
          );
          const joinedCount = Number(grupo?.current_units || 0);
          const remaining = Math.max(0, targetCount - joinedCount);
          const progressPercent = Math.min(100, Math.round((joinedCount / targetCount) * 100));
          const desbloqueadaParaMi = grupo?.status === 'UNLOCKED' && Boolean(miParticipacion?.pin_code);
          const pendientePagoAura =
            desbloqueadaParaMi &&
            Number(miParticipacion?.unlock_fee_usd ?? 0) > 0 &&
            miParticipacion?.aura_fee_status !== 'paid';

          const regularPrice = product.regular_price_usd || product.price;
          const wholesalePrice = product.wholesale_price_usd || product.aura_price_usd || product.price;

          const estadoTexto = pendientePagoAura
            ? 'Meta lista'
            : desbloqueadaParaMi
            ? 'Lista'
            : joinedCount === 0
            ? 'Nueva'
            : remaining === 1
            ? 'Falta 1'
            : grupo?.expires_at
            ? formatearTiempoRestanteCirculo(grupo.expires_at)
            : `Faltan ${remaining}`;

          const ctaClass = desbloqueadaParaMi
            ? 'aura-card__cta aura-card__cta--unlocked'
            : miParticipacion
            ? 'aura-card__cta aura-card__cta--joined'
            : 'aura-card__cta aura-card__cta--violet';

          const ctaTexto = pendientePagoAura
            ? 'Liberar PIN'
            : desbloqueadaParaMi
            ? 'Ver PIN'
            : miParticipacion
            ? `Mi cupo (${miParticipacion.units_requested})`
            : joinedCount === 0
            ? 'Abrir círculo'
            : 'Unirme';

          return (
            <article
              key={product.store_product_id || `${product.id}-${product.store_id || ''}`}
              onClick={() => {
                playTap();
                router.push(`/producto/${product.id}${product.store_id ? `?store=${product.store_id}&modo=círculo` : '?modo=círculo'}`);
              }}
              className="aura-card"
            >
              <div className="aura-card__media">
                <span
                  className={`aura-card__badge ${
                    desbloqueadaParaMi ? 'aura-card__badge--emerald' : 'aura-card__badge--violet'
                  }`}
                >
                  {desbloqueadaParaMi ? (
                    <>
                      <Sparkles size={10} />
                      {pendientePagoAura ? 'Meta lista' : `PIN #${miParticipacion?.pin_code}`}
                    </>
                  ) : (
                    <>
                      <Users size={10} />
                      Meta {targetCount}
                    </>
                  )}
                </span>

                <button
                  type="button"
                  aria-label={isFavProduct ? 'Quitar de favoritos' : 'Guardar en favoritos'}
                  onClick={(e) => {
                    e.stopPropagation();
                    playTap();
                    toggleFavoriteProduct(product.id);
                  }}
                  className="aura-card__fav"
                >
                  <Heart size={14} className={isFavProduct ? 'aura-card__heart--active' : ''} />
                </button>

                {product.imageUrl || product.image_url ? (
                  <img
                    src={product.imageUrl || product.image_url || ''}
                    alt={product.name}
                    loading="lazy"
                    className="aura-card__img"
                  />
                ) : (
                  <div className="aura-card__placeholder aura-card__placeholder--violet">Aura</div>
                )}
              </div>

              <div className="aura-card__body">
                {(store?.name || distance || storeRating > 0) && (
                  <div className="aura-card__meta">
                    {store?.name && (
                      <div className="aura-card__store-wrap">
                        <span className="aura-card__store">{store.name}</span>
                        {product.store_id && (
                          <button
                            type="button"
                            aria-label={isFollowing ? `Dejar de seguir a ${store.name}` : `Seguir a ${store.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              playTap();
                              toggleFavoriteStore(product.store_id!);
                            }}
                            className={`aura-card__follow ${
                              isFollowing ? 'aura-card__follow--violet-active' : ''
                            }`}
                          >
                            <span className="aura-card__follow-short">{isFollowing ? '✓' : '+'}</span>
                            <span className="aura-card__follow-full">
                              {isFollowing ? 'Siguiendo' : '+ Seguir'}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    <div className="aura-card__stats">
                      {distance && (
                        <span className="aura-card__stat">
                          <MapPin size={10} className="aura-card__icon-emerald" />
                          {distance}
                        </span>
                      )}
                      {storeRating > 0 && (
                        <span className="aura-card__stat aura-card__stat--rating">
                          <Star size={10} className="aura-card__icon-star" />
                          {storeRating.toFixed(1)}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <h3 className="aura-card__title">{product.name}</h3>

                <div className="aura-card__price-row">
                  {regularPrice > wholesalePrice && (
                    <span className="aura-card__price-old">${regularPrice.toFixed(2)}</span>
                  )}
                  <span className="aura-card__price">${wholesalePrice.toFixed(2)}</span>
                  <span className="aura-card__currency aura-card__currency--violet">/ud</span>
                </div>

                <div className="aura-circulo-progress">
                  <div className="aura-circulo-progress__row">
                    <span className="aura-circulo-progress__left">
                      <span>{joinedCount}/{targetCount}</span>
                      {grupo?.participantes && grupo.participantes.length > 0 && (
                        <span className="aura-circulo-avatars">
                          {grupo.participantes.slice(0, 3).map((part) => (
                            <span key={part.id} className="aura-circulo-avatar">
                              {part.iniciales}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                    <span
                      className={`aura-circulo-progress__time ${
                        desbloqueadaParaMi ? 'aura-circulo-progress__time--done' : ''
                      }`}
                    >
                      {estadoTexto}
                    </span>
                  </div>

                  <div className="aura-circulo-bar">
                    <div
                      className={`aura-circulo-bar__fill ${
                        desbloqueadaParaMi ? 'aura-circulo-bar__fill--done' : ''
                      }`}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  playTap();
                  setProductoEnModal(product);
                }}
                className={ctaClass}
              >
                {desbloqueadaParaMi || miParticipacion ? (
                  <CheckCircle2 size={13} />
                ) : (
                  <Users size={13} className="aura-icon--violet" />
                )}
                <span className="aura-card__cta-text">{ctaTexto}</span>
              </button>
            </article>
          );
        })}

        {filteredCirculoProducts.length === 0 && (
          <div className="aura-empty">
            <Compass size={30} className="aura-empty__icon" />
            <h4 className="aura-empty__title">Sin círculos activos</h4>
            <p className="aura-empty__desc">
              {activeFilters.favorites
                ? 'Aún no tienes productos mayoristas en favoritos.'
                : activeFilters.followedStores
                ? 'Tus vitrinas seguidas no tienen círculos activos.'
                : 'Los productos al mayor de las tiendas aparecerán aquí.'}
            </p>
            {(selectedCategory !== 'all' ||
              activeQuery ||
              !activeFilters.near ||
              activeFilters.rating ||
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

      {/* Modal de Compra en Círculo */}
      <CirculoJoinModal
        producto={productoEnModal}
        tienda={productoEnModal?.store_id ? storesMap.get(productoEnModal.store_id) : undefined}
        grupo={grupoModal}
        miembro={miembroModal}
        tasa={tasa}
        onClose={() => setProductoEnModal(null)}
        onActualizado={recargarCirculos}
      />
    </div>
  );
}
