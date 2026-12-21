'use client';
import { recordProductView } from '@/lib/tasteEngine';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { storeMatchesCity } from '@/lib/flashDeals';
import {
  DEFAULT_CITY,
  SELECTED_CITY_STORAGE_KEY,
  VENEZUELA_CITY_NAMES,
  detectUserCityFromBrowser,
} from '@/lib/venezuelaLocations';
import { Product, Store, Reservation } from '@/types';
import TopHUD from './TopHUD';
import BottomDock, { GameMode } from './BottomDock';
import SmokeTransition from './SmokeTransition';
import WelcomePortal from './WelcomePortal';
import ExplorarMode from './modes/ExplorarMode';
import RebajasMode from './modes/RebajasMode';
import CirculosMode from './modes/CirculosMode';
import ReservasMode from './modes/ReservasMode';
import ProductBottomSheet from './ProductBottomSheet';
import PurchaseCelebrationModal from './PurchaseCelebrationModal';
import WalletModal from '../WalletModal';
import { useReservations, recordCompletedPurchase } from '@/store/useReservations';
import { supabase } from '@/lib/supabase';
import { purgeClientUserCache } from '@/lib/clientAuth';
import { useEncargoStore } from '@/store/useEncargoStore';
import { useGameSound } from '@/hooks/useGameSound';
import EncargoGlobalListener from './EncargoGlobalListener';
import EncargoFloatingCapsule from './EncargoFloatingCapsule';
import EncargoPanel from './EncargoPanel';
import WaitlistNotificationListener from './WaitlistNotificationListener';
import CirculoUnlockedListener from './CirculoUnlockedListener';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import LegalFooter from '@/components/ui/LegalFooter';

interface Props {
  initialProducts: Product[];
  initialStores: Store[];
  initialTasa?: number;
}

export default function AuraGameShell({
  initialProducts,
  initialStores,
  initialTasa = 500.0,
}: Props) {
  const { toast } = useFeedback();
  const { activeReservation, clearActiveReservation, setActiveReservation, hydrateFromStorage: hydrateReservations } = useReservations();
  const hydrateEncargo = useEncargoStore((s) => s.hydrateFromStorage);
  const { playUnlockSuccess, playAlertChime } = useGameSound();

  // Hidratar stores de localStorage tras montar en cliente (evita hydration mismatch SSR/CSR)
  useEffect(() => {
    hydrateReservations();
    hydrateEncargo();
  }, [hydrateReservations, hydrateEncargo]);

  // Lista dinámica de productos en vivo (se actualiza si un producto se agota o se surte)
  const [productsList, setProductsList] = useState<Product[]>(initialProducts);
  // Lista dinámica de tiendas en vivo (se actualizan ratings y distancias en tiempo real)
  const [storesList, setStoresList] = useState<Store[]>(initialStores);

  useEffect(() => {
    setProductsList(initialProducts);
  }, [initialProducts]);

  useEffect(() => {
    setStoresList(initialStores);
  }, [initialStores]);

  // Escuchar actualización de rating en vivo tras calificar una compra
  useEffect(() => {
    const handleRatingUpdate = (e: any) => {
      const { storeId, rating, reviewsCount } = e.detail || {};
      if (storeId && rating) {
        setStoresList((prev) =>
          prev.map((s) => (s.id === storeId ? { ...s, rating, reviews_count: reviewsCount } : s))
        );
      }
    };
    window.addEventListener('aura_store_rating_updated', handleRatingUpdate);
    return () => window.removeEventListener('aura_store_rating_updated', handleRatingUpdate);
  }, []);

  // Suscripción en tiempo real a inventario para apagar productos agotados al instante (Botón Rojo o Amarillo)
  useEffect(() => {
    const channel = supabase
      .channel('explorar_live_stock_sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'store_products' },
        (payload: any) => {
          if (payload.new) {
            const updated = payload.new;
            const coincideRegistroTienda = (p: Product) =>
              (Boolean(p.store_product_id) && p.store_product_id === updated.id) ||
              (p.id === updated.product_id && p.store_id === updated.store_id);

            if (updated.is_active === false || (updated.stock !== undefined && updated.stock <= 0)) {
              setProductsList((prev) => prev.filter((p) => !coincideRegistroTienda(p)));
            } else if (updated.is_active === true && updated.stock > 0) {
              setProductsList((prev) =>
                prev.map((p) =>
                  coincideRegistroTienda(p)
                    ? { ...p, stock: updated.stock, price: updated.price || p.price }
                    : p
                )
              );
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Modo de navegación activo: abre directo en Explorar (catálogo) y se sincroniza con ?modo=
  const [activeMode, setActiveMode] = useState<GameMode>('explorar');

  const [circuloDeepLinkId, setCirculoDeepLinkId] = useState<string | null>(null);

  const navigateMode = useCallback((nextMode: GameMode, pushHistory = true) => {
    setActiveMode(nextMode);
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (nextMode === 'explorar') {
        url.searchParams.delete('modo');
      } else {
        url.searchParams.set('modo', nextMode);
      }
      if (nextMode !== 'circulos') {
        url.searchParams.delete('circulo');
      }
      const nextUrl = url.pathname + (url.search ? url.search : '') + url.hash;
      const currentUrl = window.location.pathname + window.location.search + window.location.hash;
      if (nextUrl !== currentUrl) {
        if (pushHistory) {
          window.history.pushState({ auraMode: nextMode }, '', nextUrl);
        } else {
          window.history.replaceState({ auraMode: nextMode }, '', nextUrl);
        }
      }
    } catch {}
  }, []);

  // Sincronizar URL inicial (?modo= / ?circulo=) y botón Atrás del navegador (popstate)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const validModes: GameMode[] = ['portal', 'explorar', 'rebajas', 'circulos', 'reservas'];
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const circuloId = params.get('circulo');
      if (circuloId) {
        setCirculoDeepLinkId(circuloId);
        setActiveMode('circulos');
        return;
      }
      const modoParam = params.get('modo') as GameMode | null;
      if (modoParam && validModes.includes(modoParam)) {
        setActiveMode(modoParam);
      } else {
        setActiveMode('explorar');
      }
    };

    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  // Estado del producto seleccionado para el Bottom Sheet
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  useEffect(() => {
    if (selectedProduct) {
      recordProductView(selectedProduct);
    }
  }, [selectedProduct]);

  // Estado de celebración de compra concretada en mostrador
  const [celebratedReservation, setCelebratedReservation] = useState<Reservation | null>(null);
  const [currentTrustScore, setCurrentTrustScore] = useState<number>(0);

  // Estado del Modal de Billetera
  const [isWalletOpen, setIsWalletOpen] = useState(false);

  // Saldo a favor (USD)
  const [walletCredit, setWalletCredit] = useState(0.0);

  // Ciudad seleccionada (Cumaná por defecto; autodetecta por GPS si no hay preferencia guardada)
  const [selectedCity, setSelectedCity] = useState(DEFAULT_CITY);

  const handleSelectCity = useCallback((city: string) => {
    setSelectedCity(city);
    try {
      localStorage.setItem(SELECTED_CITY_STORAGE_KEY, city);
    } catch {}
  }, []);

  useEffect(() => {
    let active = true;
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(SELECTED_CITY_STORAGE_KEY);
    } catch {}

    const hasStoresInCity = (city: string) =>
      city === 'Todas' || storesList.some((s) => storeMatchesCity(s, city));

    if (saved && (saved === 'Todas' || VENEZUELA_CITY_NAMES.includes(saved))) {
      // Si la ciudad guardada aún tiene tiendas activas, respetarla; si quedó vacía, volver a Cumaná
      if (hasStoresInCity(saved) || storesList.length === 0) {
        setSelectedCity(saved);
        return;
      }
    }

    detectUserCityFromBrowser().then((detected) => {
      if (!active || !detected?.city) return;
      // Solo cambiar automáticamente si la ciudad detectada ya tiene vitrinas publicadas
      // (evita pantallas vacías cuando el ISP ubica la IP de escritorio en Caracas)
      if (hasStoresInCity(detected.city)) {
        setSelectedCity(detected.city);
      }
    });

    return () => {
      active = false;
    };
  }, [storesList]);

  // Filtrado por ciudad/área activa para escalar a múltiples ciudades sin mezclar catálogos
  const cityStores = useMemo(
    () => storesList.filter((s) => storeMatchesCity(s, selectedCity)),
    [storesList, selectedCity]
  );

  const cityProducts = useMemo(() => {
    const allowedStoreIds = new Set(cityStores.map((s) => s.id));
    return productsList.filter((p) => !p.store_id || allowedStoreIds.has(p.store_id));
  }, [productsList, cityStores]);

  // Trigger para ráfaga de partículas de celebración en canvas
  const [burstTrigger, setBurstTrigger] = useState(0);

  const handleSuccessUnlock = () => {
    // Disparar ráfaga de partículas luminosas
    setBurstTrigger((prev) => prev + 1);
  };

  // Limpiar todo rastro de usuario y volver a la pantalla principal al cerrar sesión
  useEffect(() => {
    const resetOnSignOut = () => {
      purgeClientUserCache();
      clearActiveReservation();
      useEncargoStore.getState().clearActiveEncargo();
      setCurrentTrustScore(0);
      setWalletCredit(0);
      setSelectedProduct(null);
      setCelebratedReservation(null);
      setIsWalletOpen(false);
      navigateMode('explorar', false);
    };

    window.addEventListener('aura_user_signed_out', resetOnSignOut);
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        resetOnSignOut();
      }
    });

    return () => {
      window.removeEventListener('aura_user_signed_out', resetOnSignOut);
      subscription.unsubscribe();
    };
  }, [clearActiveReservation]);

  // Cargar puntaje de confianza y saldo real de Billetera desde Supabase
  useEffect(() => {
    const cargarPerfilUsuario = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('trust_score, wallet_credit_usd')
            .eq('id', user.id)
            .maybeSingle();
          if (profile) {
            if (profile.trust_score !== undefined && profile.trust_score !== null) {
              setCurrentTrustScore(Number(profile.trust_score));
            }
            if (profile.wallet_credit_usd !== undefined && profile.wallet_credit_usd !== null) {
              setWalletCredit(Number(profile.wallet_credit_usd));
            }
            return;
          }
        }
      } catch {}

      setCurrentTrustScore(0);
    };

    cargarPerfilUsuario();

    const handleScoreUpdated = (e: any) => {
      if (e.detail?.score) {
        setCurrentTrustScore(e.detail.score);
      } else {
        cargarPerfilUsuario();
      }
    };

    const handleWalletUpdated = () => {
      cargarPerfilUsuario();
    };

    window.addEventListener('aura_trust_score_updated', handleScoreUpdated);
    window.addEventListener('aura_wallet_updated', handleWalletUpdated);
    return () => {
      window.removeEventListener('aura_trust_score_updated', handleScoreUpdated);
      window.removeEventListener('aura_wallet_updated', handleWalletUpdated);
    };
  }, []);

  const lastCelebratedPinRef = useRef<string | null>(null);

  const triggerCelebration = useCallback((res: any) => {
    const pin = res?.pin_code || res?.pin || res?.id;
    if (!pin || lastCelebratedPinRef.current === pin) return;
    lastCelebratedPinRef.current = pin;

    playUnlockSuccess();
    setBurstTrigger((prev) => prev + 1);
    setSelectedProduct(null);
    setCelebratedReservation({
      ...res,
      status: 'COMPLETED_IN_STORE',
    });
  }, [playUnlockSuccess]);

  // Retorno desde la pasarela SPIDI: reabrir el producto o ir a Reservas / Círculos según la fase
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment_status') !== 'success') return;

    const phaseParam = params.get('phase');
    if (phaseParam === 'aura_fee') {
      navigateMode('reservas');
      try {
        window.history.replaceState({}, '', '/?modo=reservas');
      } catch {}
      return;
    }

    if (!activeReservation) return;
    const target = productsList.find(
      (p) => p.id === activeReservation.product_id || p.name === activeReservation.product_name
    );
    if (target) {
      navigateMode('reservas');
      setSelectedProduct(target);
    }
  }, [activeReservation, productsList, navigateMode]);

  // Escuchar evento para abrir detalle de producto / reanudar reserva
  useEffect(() => {
    const handleOpenProduct = (e: any) => {
      if (e.detail?.product) {
        setSelectedProduct(e.detail.product);
      }
    };
    window.addEventListener('aura_open_product', handleOpenProduct);
    return () => window.removeEventListener('aura_open_product', handleOpenProduct);
  }, []);

  // Escuchar evento de ticket completado en mostrador para disparar celebración instantánea
  useEffect(() => {
    const handleTicketCompleted = (e: any) => {
      const res = e.detail?.reservation;
      if (res) {
        triggerCelebration(res);
      }
    };

    window.addEventListener('aura_ticket_completed', handleTicketCompleted);
    return () => window.removeEventListener('aura_ticket_completed', handleTicketCompleted);
  }, [triggerCelebration]);

  // ==============================================================================
  // SINCRONIZACIÓN EN TIEMPO REAL DEL TICKET ACTIVO CON EL MOSTRADOR FÍSICO
  // ==============================================================================
  useEffect(() => {
    if (!activeReservation || (!activeReservation.id && !activeReservation.pin && !activeReservation.pin_code)) return;

    const resId = activeReservation.id;
    let isHandled = false;

    const handleReservationStateChange = async (updated: any) => {
      if (isHandled) return;
      const status = updated.status;

      // 1. COMPRA CONCRETADA EN CAJA (Cajero escaneó el QR / PIN y cobró)
      if (status === 'COMPLETED_IN_STORE' || status === 'completed' || status === 'completada') {
        isHandled = true;

        // Leer puntaje real desde Supabase (actualizado en servidor por Mostrador)
        let puntajeFinal = currentTrustScore || 0;
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            const { data: prof } = await supabase
              .from('profiles')
              .select('trust_score')
              .eq('id', user.id)
              .maybeSingle();
            if (prof?.trust_score !== undefined && prof?.trust_score !== null) {
              puntajeFinal = Math.max(0, Number(prof.trust_score));
            }
          }
        } catch {}

        setCurrentTrustScore(puntajeFinal);
        if (typeof window !== 'undefined') {

          recordCompletedPurchase({
            ...activeReservation,
            status: 'COMPLETED_IN_STORE',
            completed_at: new Date().toISOString(),
          });

          window.dispatchEvent(
            new CustomEvent('aura_trust_score_updated', { detail: { score: puntajeFinal } })
          );
        }

        triggerCelebration(activeReservation);
        clearActiveReservation(resId || targetPin);
      }

      // 2. CLIENTE ASISTIÓ PERO NO LLEVÓ (Candado de confianza -> saldo a favor)
      else if (status === 'ATTENDED_NO_SALE') {
        isHandled = true;
        playAlertChime();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('aura_wallet_updated'));
        }
        toast.info('Visita confirmada. Tu abono se acreditó a tu Billetera Aura.');
        clearActiveReservation(resId || targetPin);
      }

      // 3. AGOTADO / CANCELADO EN MOSTRADOR
      else if (status === 'cancelled' || status === 'cancelada' || status === 'REJECTED_OUT_OF_STOCK') {
        isHandled = true;
        toast.error('El comercio agotó este producto en estante.');
        clearActiveReservation(resId || targetPin);
      }

      // 4. ACTUALIZACIÓN A ÚLTIMO PAR O CONFIRMADO
      else if (status === 'ultimo_par' && activeReservation.status !== 'ultimo_par') {
        setActiveReservation({ ...activeReservation, status: 'ultimo_par' });
      }
    };

    const targetPin = activeReservation.pin_code || activeReservation.pin;
    const isValidUUID = Boolean(resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId));

    // A. Suscripción por Postgres Changes Realtime
    const channel = supabase
      .channel(`active_res_dock_${targetPin || resId}`)
      .on(
        'postgres_changes',
        { 
          event: 'UPDATE', 
          schema: 'public', 
          table: 'reservations', 
          filter: isValidUUID ? `id=eq.${resId}` : undefined 
        },
        (payload: any) => {
          if (payload.new) {
            if (payload.new.pin_code === targetPin || payload.new.id === resId) {
              handleReservationStateChange(payload.new);
            }
          }
        }
      )
      .subscribe();

    // B. Sondeo ligero de respaldo cada 12s (Realtime cubre instantáneo; se pausa si la pestaña no está visible)
    const pollInterval = setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        let query = supabase.from('reservations').select('*');
        if (isValidUUID) {
          query = query.or(`id.eq.${resId},pin_code.eq.${targetPin}`);
        } else if (targetPin) {
          query = query.eq('pin_code', targetPin);
        } else {
          return;
        }

        const { data } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle();

        if (data) {
          handleReservationStateChange(data);
        }
      } catch {}
    }, 12000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [activeReservation?.id, activeReservation?.pin_code, activeReservation?.pin, currentTrustScore, playUnlockSuccess, playAlertChime, clearActiveReservation, setActiveReservation]);

  return (
    <div className="aura-shell aura-light">

      {/* 2. TOP HUD: BARRA DE ESTADO DEL USUARIO FIJA ARRIBA */}
      <TopHUD
        onOpenWallet={() => setIsWalletOpen(true)}
        walletCreditUSD={walletCredit}
        selectedCity={selectedCity}
        onSelectCity={handleSelectCity}
        tasa={initialTasa}
        onGoHome={() => navigateMode('explorar')}
      />

      {/* 3. ÁREA CENTRAL CON TRANSICIÓN DE HUMO / MATERIALIZACIÓN */}
      <main className="aura-shell__main">
        <SmokeTransition modeKey={activeMode}>
          {activeMode === 'portal' ? (
            <WelcomePortal onSelectMode={(mode) => navigateMode(mode)} />
          ) : activeMode === 'explorar' ? (
            <ExplorarMode
              products={cityProducts}
              stores={cityStores}
              onSelectProduct={(p) => setSelectedProduct(p)}
              tasa={initialTasa}
              selectedCity={selectedCity}
              onShowAllCities={() => handleSelectCity('Todas')}
              onOpenRebajas={() => navigateMode('rebajas')}
            />
          ) : activeMode === 'rebajas' ? (
            <RebajasMode
              products={cityProducts}
              stores={cityStores}
              onSelectProduct={(p) => setSelectedProduct(p)}
              tasa={initialTasa}
              selectedCity={selectedCity}
            />
          ) : activeMode === 'circulos' ? (
            <CirculosMode
              products={cityProducts}
              stores={cityStores}
              onSelectProduct={(p) => setSelectedProduct(p)}
              tasa={initialTasa}
              initialCirculoGroupId={circuloDeepLinkId}
              onInitialCirculoHandled={() => {
                setCirculoDeepLinkId(null);
                if (typeof window !== 'undefined') {
                  const url = new URL(window.location.href);
                  url.searchParams.delete('circulo');
                  window.history.replaceState({}, '', url.toString());
                }
              }}
            />
          ) : (
            <ReservasMode
              onOpenWallet={() => setIsWalletOpen(true)}
              onExploreExplorar={() => navigateMode('explorar')}
              tasa={initialTasa}
            />
          )}
        </SmokeTransition>
        <LegalFooter withBottomDock={activeMode !== 'portal'} />
      </main>

      {/* 4. BOTTOM DOCK: BARRA INFERIOR FIJA CON 4 MODOS DE JUEGO (SE MUESTRA DENTRO DE LOS MODOS) */}
      {activeMode !== 'portal' && (
        <BottomDock
          activeMode={activeMode}
          onChangeMode={(mode) => navigateMode(mode)}
          hasActiveTicket={!!activeReservation}
        />
      )}

      {/* 5. BOTTOM SHEET MODAL (AL TOCAR CUALQUIER TARJETA) */}
      <ProductBottomSheet
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onSuccessUnlock={handleSuccessUnlock}
        stores={storesList}
        tasa={initialTasa}
      />

      {/* 6. MODAL DE BILLETERA DE SALDO A FAVOR */}
      <WalletModal
        isOpen={isWalletOpen}
        onClose={() => setIsWalletOpen(false)}
      />

      {/* 7. MODAL DE CELEBRACIÓN DE COMPRA CONCRETADA EN CAJA */}
      <PurchaseCelebrationModal
        reservation={celebratedReservation}
        trustScore={currentTrustScore}
        onClose={() => setCelebratedReservation(null)}
        onViewPases={() => {
          setCelebratedReservation(null);
          setActiveMode('reservas');
        }}
      />

      {/* 8. EL ENCARGO Y NOTIFICACIONES DE LISTA DE ESPERA */}
      <EncargoGlobalListener />
      <EncargoFloatingCapsule hasActiveReservation={!!activeReservation && !selectedProduct} />
      <EncargoPanel bcvRate={initialTasa} />
      <CirculoUnlockedListener
        stores={storesList}
        tasa={initialTasa}
        onGoToPases={() => setActiveMode('reservas')}
        onOpenCirculo={(groupId) => {
          setCirculoDeepLinkId(groupId);
          setActiveMode('circulos');
        }}
      />
      <WaitlistNotificationListener
        onOpenRestockedProduct={(productoRepuesto) => {
          setProductsList((prev) => {
            const yaExiste = prev.some(
              (p) =>
                (productoRepuesto.store_product_id && p.store_product_id === productoRepuesto.store_product_id) ||
                (p.id === productoRepuesto.id && p.store_id === productoRepuesto.store_id)
            );
            return yaExiste ? prev : [productoRepuesto, ...prev];
          });
          setActiveMode('explorar');
          setSelectedProduct(productoRepuesto);
        }}
      />

    </div>
  );
}

