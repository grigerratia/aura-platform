'use client';

import { useFeedback } from '@/components/ui/FeedbackProvider';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { Reservation, Store } from '@/types';
import { logLostDemand, refundFeeToWallet } from '@/lib/monetization';
import { getOrderTimeDisplay } from '@/lib/reservations';
import { useGameSound } from '@/hooks/useGameSound';
import {
  Lock, CheckCircle2, AlertCircle, Clock, Check, X,
  RefreshCw, LogOut, Search, ChevronRight, QrCode, Megaphone, Camera,
} from 'lucide-react';
import MegaphoneMerchantWidget from '@/components/merchant/MegaphoneMerchantWidget';
import QrScannerModal from '@/components/mostrador/QrScannerModal';
import './mostrador.css';

export default function MostradorPage() {
  const { toast, confirm } = useFeedback();
  const params = useParams();
  const storeId = params?.store_id as string;
  const router = useRouter();
  const { playAlertChime, playUnlockSuccess } = useGameSound();

  // Estados de la tienda y autenticación por PIN
  const [store, setStore] = useState<Store | null>(null);
  const [loadingStore, setLoadingStore] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [pinAttempt, setPinAttempt] = useState('');
  const [pinError, setPinError] = useState(false);

  // Pestañas del Mostrador
  const [activeTab, setActiveTab] = useState<'semaphore' | 'validate' | 'history' | 'megaphone'>('semaphore');
  const [openMegaphoneCount, setOpenMegaphoneCount] = useState(0);

  // Reservas pendientes y en curso
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loadingReservations, setLoadingReservations] = useState(false);
  const prevPendingCount = useRef<number>(0);

  // Validación de Ticket en Caja
  const [ticketSearch, setTicketSearch] = useState('');
  const [foundReservation, setFoundReservation] = useState<Reservation | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [validationSuccessMsg, setValidationSuccessMsg] = useState<string | null>(null);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const searchTicketRef = useRef<(pin: string) => void>(() => {});
  const [dismissedCancelledIds, setDismissedCancelledIds] = useState<string[]>([]);

  // Cargar IDs de alertas canceladas descartadas previamente
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const key = storeId ? `aura_dismissed_cancelled_${storeId}` : 'aura_dismissed_cancelled';
        const saved = localStorage.getItem(key);
        const globalSaved = localStorage.getItem('aura_dismissed_cancelled');
        const list1 = saved ? JSON.parse(saved) : [];
        const list2 = globalSaved ? JSON.parse(globalSaved) : [];
        setDismissedCancelledIds(Array.from(new Set([...list1, ...list2].map(String))));
      } catch {}
    }
  }, [storeId]);

  const handleDismissCancelled = useCallback((id: string, pin?: string, pinCode?: string) => {
    setDismissedCancelledIds((prev) => {
      const itemsToAdd = [id, pin, pinCode].filter(Boolean).map(String);
      const next = Array.from(new Set([...prev, ...itemsToAdd]));
      if (typeof window !== 'undefined') {
        try {
          if (storeId) localStorage.setItem(`aura_dismissed_cancelled_${storeId}`, JSON.stringify(next));
          localStorage.setItem('aura_dismissed_cancelled', JSON.stringify(next));
        } catch {}
      }
      return next;
    });
  }, [storeId]);

  // 1. Cargar datos básicos de la tienda para verificar PIN
  const fetchStore = useCallback(async () => {
    if (!storeId) return;
    try {
      const { data, error } = await supabase
        .from('stores')
        .select('id, name, slug, logo_url, zone, address, badges, owner_whatsapp')
        .eq('id', storeId)
        .maybeSingle();

      if (error) throw error;
      if (data) {
        setStore(data as Store);
        const authRes = await fetch(`/api/mostrador/auth?storeId=${encodeURIComponent(storeId)}`, { cache: 'no-store' });
        if (authRes.ok) {
          const authData = await authRes.json();
          if (authData?.authenticated) setIsAuthenticated(true);
        }
      }
    } catch (err) {
      console.error('Error cargando tienda para mostrador:', err);
    } finally {
      setLoadingStore(false);
    }
  }, [storeId]);

  useEffect(() => {
    fetchStore();
  }, [fetchStore]);

  // 2. Cargar reservas en tiempo real para el mostrador
  const fetchReservations = useCallback(async () => {
    if (!storeId || !isAuthenticated) return;
    setLoadingReservations(true);
    try {
      const { data, error } = await supabase
        .from('reservations')
        .select('*, products(name)')
        .eq('store_id', storeId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && data) {
        const mapped: Reservation[] = data.map((r: any) => {
          const priceUsd = Number(r.total_price || r.price_usd || 0);
          const hasExplicitBalance =
            r.store_pay_balance_usd !== null && r.store_pay_balance_usd !== undefined;
          return {
            ...r,
            product_name: r.products?.name || r.product_name || 'Producto Reservado',
            image_url: r.product_image || r.image_url,
            category_archetype: r.category_archetype || 'RETAIL_STANDARD',
            price_usd: priceUsd,
            aura_price_usd: r.aura_price_usd ? Number(r.aura_price_usd) : priceUsd,
            unlock_fee_usd: r.unlock_fee_usd ? Number(r.unlock_fee_usd) : 0,
            store_pay_balance_usd: hasExplicitBalance
              ? Number(r.store_pay_balance_usd)
              : priceUsd - (Number(r.unlock_fee_usd) || 0),
            pin: r.pin || r.pin_code || (r.id ? r.id.slice(0, 4).toUpperCase() : '0000')
          };
        });

        // Contar pendientes actuales (incluyendo tickets confirmados de megáfono)
        const currentPending = mapped.filter(
          (r) => r.status === 'pending' || r.status === 'pendiente' || r.status === 'PENDING_STOCK_CHECK' || r.status === 'confirmed' || r.status === 'confirmada'
        ).length;

        // Si llegó una nueva solicitud de verificación de estante, sonar alerta
        if (currentPending > prevPendingCount.current) {
          playAlertChime();
        }
        prevPendingCount.current = currentPending;

        setReservations(mapped);
      }
    } catch (err) {
      console.error('Error cargando reservas de mostrador:', err);
    } finally {
      setLoadingReservations(false);
    }
  }, [storeId, isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      fetchReservations();
      // Suscripción en tiempo real
      const channel = supabase
        .channel(`mostrador_${storeId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'reservations', filter: `store_id=eq.${storeId}` },
          () => {
            fetchReservations();
          }
        )
        .subscribe();

      // Sondeo de respaldo cada 3 segundos
      const pollInterval = setInterval(() => {
        fetchReservations();
      }, 3000);

      return () => {
        supabase.removeChannel(channel);
        clearInterval(pollInterval);
      };
    }
  }, [isAuthenticated, storeId]);

  // Solicitudes abiertas del Megáfono en mostrador
  useEffect(() => {
    const fetchCount = async () => {
      try {
        const { count } = await supabase
          .from('megaphone_requests')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'OPEN');
        setOpenMegaphoneCount(count || 0);
      } catch {}
    };

    fetchCount();

    const channel = supabase
      .channel('mostrador_megaphone_count_live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'megaphone_requests' },
        () => {
          fetchCount();
        }
      )
      .subscribe();

    const interval = setInterval(fetchCount, 4000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, []);

  // Manejar entrada de PIN de Mostrador (verificado en servidor con cookie HttpOnly)
  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/mostrador/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ storeId, pin: pinAttempt.trim() }),
      });

      if (res.ok) {
        setIsAuthenticated(true);
        setPinError(false);
        setPinAttempt('');
      } else {
        setPinError(true);
        setPinAttempt('');
      }
    } catch {
      setPinError(true);
    }
  };

  // Bloquear el mostrador
  const handleLock = async () => {
    try {
      await fetch('/api/mostrador/auth', { method: 'DELETE' });
    } catch {}
    setIsAuthenticated(false);
    setFoundReservation(null);
    setTicketSearch('');
  };

  // Semáforo de Acción (Botón Verde, Amarillo, Rojo)
  const handleUpdateStockStatus = async (
    reservation: Reservation,
    newStatus: 'confirmed' | 'ultimo_par' | 'cancelled'
  ) => {
    setActionLoading(true);
    try {
      // En la BD el estado válido en el check constraint es 'STOCK_VERIFIED' tanto para verde como para amarillo
      const targetDbStatus = newStatus === 'cancelled'
        ? 'cancelled'
        : 'STOCK_VERIFIED';

      const updatePayload: any = { status: targetDbStatus };
      if (newStatus === 'ultimo_par') {
        updatePayload.payment_type = 'ultimo_par';
      }

      const isValidUUID = Boolean(reservation.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reservation.id));
      const targetPin = reservation.pin_code || reservation.pin;

      // Actualización optimista inmediata en la UI local para ocultar de inmediato el semáforo de 3 botones
      setReservations((prev) =>
        prev.map((r) =>
          (isValidUUID && r.id === reservation.id) || (targetPin && (r.pin === targetPin || r.pin_code === targetPin))
            ? { ...r, status: targetDbStatus, ...(newStatus === 'ultimo_par' ? { payment_type: 'ultimo_par' } : {}) }
            : r
        )
      );

      if (isValidUUID) {
        await supabase
          .from('reservations')
          .update(updatePayload)
          .eq('id', reservation.id)
          .eq('store_id', storeId);
      } else if (targetPin) {
        await supabase
          .from('reservations')
          .update(updatePayload)
          .eq('pin_code', targetPin)
          .eq('store_id', storeId);
      }

      // Apagar el producto SOLO en el inventario de esta tienda (nunca en el catálogo global)
      if (newStatus === 'ultimo_par' || newStatus === 'cancelled') {
        const tiendaObjetivoId = reservation.store_id || storeId;
        if (newStatus === 'cancelled') {
          await logLostDemand({
            storeId: tiendaObjetivoId,
            productId: reservation.product_id,
            productName: reservation.product_name,
            selectedVariant: reservation.selected_size,
            customerPhone: reservation.customer_phone,
            reason: 'OUT_OF_STOCK'
          });
        }

        const prodId = reservation.product_id || (reservation as any).products?.id;
        if (tiendaObjetivoId && prodId) {
          const { data: desactivado } = await supabase
            .from('store_products')
            .update({ is_active: false, stock: 0 })
            .eq('store_id', tiendaObjetivoId)
            .eq('product_id', prodId)
            .select('id');

          // Fallback si product_id guardaba el id directo de store_products
          if (!desactivado || desactivado.length === 0) {
            await supabase
              .from('store_products')
              .update({ is_active: false, stock: 0 })
              .eq('store_id', tiendaObjetivoId)
              .eq('id', prodId);
          }
        }
      }

      await fetchReservations();
    } catch (err: any) {
      toast.error('Error actualizando stock: ' + err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Cancelar reserva cuando el cliente se quedó en selección de 3h o 7d por inactividad
  const handleCancelWaitingReservation = async (reservation: Reservation) => {
    if (!(await confirm({ title: 'Cancelar solicitud', message: `¿Cancelar "${reservation.product_name}" por inactividad? El stock se liberará.`, confirmText: 'Cancelar solicitud', danger: true }))) {
      return;
    }

    try {
      const isValidUUID = Boolean(reservation.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reservation.id));
      const targetPin = reservation.pin_code || reservation.pin;

      setReservations((prev) =>
        prev.map((r) =>
          (isValidUUID && r.id === reservation.id) || (targetPin && (r.pin === targetPin || r.pin_code === targetPin))
            ? { ...r, status: 'cancelled' }
            : r
        )
      );

      const updatePayload = {
        status: 'cancelled'
      };

      if (isValidUUID) {
        const { error: err1 } = await supabase
          .from('reservations')
          .update(updatePayload)
          .eq('id', reservation.id)
          .eq('store_id', storeId);
        if (err1) console.error('Error al cancelar reserva por ID:', err1);
      } else if (targetPin) {
        const { error: err2 } = await supabase
          .from('reservations')
          .update(updatePayload)
          .eq('pin_code', targetPin)
          .eq('store_id', storeId);
        if (err2) console.error('Error al cancelar reserva por PIN:', err2);
      }

      const tiendaObjetivoId = reservation.store_id || storeId;
      const prodId = reservation.product_id || (reservation as any).products?.id;
      if (prodId && tiendaObjetivoId) {
        await supabase
          .from('store_products')
          .update({ is_active: true, stock: 1 })
          .eq('store_id', tiendaObjetivoId)
          .eq('product_id', prodId);
      }

      await fetchReservations();
    } catch (err: any) {
      console.error('Error cancelando reserva por inactividad:', err);
      toast.error('Error al cancelar la solicitud: ' + err.message);
    }
  };

  // Buscar Ticket para Cobro en Caja (con fallback en vivo a Supabase)
  const handleSearchTicket = async (e?: React.FormEvent, overridePin?: string) => {
    e?.preventDefault();
    if (!(overridePin ?? ticketSearch).trim()) return;

    const clean = (overridePin ?? ticketSearch).trim().replace('#', '').toUpperCase();
    let found = reservations.find(
      (r) => (r.pin && r.pin.toUpperCase() === clean) || (r.pin_code && r.pin_code.toUpperCase() === clean)
    );

    if (!found) {
      try {
        let dbRes: any = null;
        const resWithProd = await supabase
          .from('reservations')
          .select('*, products(name, imageUrl, archetype)')
          .eq('store_id', storeId)
          .or(`pin_code.eq.${clean},pin_code.eq.${(overridePin ?? ticketSearch).trim()}`)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!resWithProd.error && resWithProd.data) {
          dbRes = resWithProd.data;
        } else {
          const fallback = await supabase
            .from('reservations')
            .select('*')
            .eq('store_id', storeId)
            .or(`pin_code.eq.${clean},pin_code.eq.${(overridePin ?? ticketSearch).trim()}`)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (fallback.data) dbRes = fallback.data;
        }

        if (dbRes) {
          const priceUsd = Number(dbRes.total_price || dbRes.price_usd || 0);
          const hasExplicitBalance =
            dbRes.store_pay_balance_usd !== null && dbRes.store_pay_balance_usd !== undefined;
          found = {
            ...dbRes,
            product_name: dbRes.products?.name || dbRes.product_name || 'Producto Reservado',
            image_url: dbRes.image_url,
            category_archetype: dbRes.products?.archetype || 'RETAIL_STANDARD',
            price_usd: priceUsd,
            aura_price_usd: dbRes.aura_price_usd ? Number(dbRes.aura_price_usd) : priceUsd,
            unlock_fee_usd: dbRes.unlock_fee_usd ? Number(dbRes.unlock_fee_usd) : 0,
            store_pay_balance_usd: hasExplicitBalance
              ? Number(dbRes.store_pay_balance_usd)
              : priceUsd - (Number(dbRes.unlock_fee_usd) || 0),
            pin: dbRes.pin || dbRes.pin_code || clean
          };
        }
      } catch (e) {
        console.warn('Error buscando ticket en Supabase:', e);
      }
    }

    if (found) {
      setFoundReservation(found);
      setValidationSuccessMsg(null);
    } else {
      toast.error(`No se encontró reserva activa con el ticket #${clean}.`);
    }
  };

  
  searchTicketRef.current = (pin: string) => {
    handleSearchTicket(undefined, pin);
  };

  const handleQrScanned = useCallback((pin: string) => {
    setShowQrScanner(false);
    setActiveTab('validate');
    setTicketSearch(pin);
    setValidationSuccessMsg(null);
    searchTicketRef.current(pin);
  }, []);

// Cobro y Entrega en Mostrador: Aumenta nivel de confianza (trust_score) en Aura
  const handleCompleteSale = async (reservation: Reservation) => {
    const balanceToCharge = Number(reservation.store_pay_balance_usd ?? reservation.price_usd ?? 0);
    const confirmMsg =
      balanceToCharge <= 0
        ? '¿Confirmar entrega del producto? (Ya fue pagado al 100% online)'
        : `¿Confirmar cobro de $${balanceToCharge.toFixed(2)} y entrega del producto?`;
    if (!(await confirm({ title: 'Confirmar entrega', message: confirmMsg, confirmText: 'Confirmar' }))) return;
    setActionLoading(true);
    try {
      const targetPin = reservation.pin_code || reservation.pin;
      const isValidUUID = Boolean(reservation.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reservation.id));

      if (isValidUUID) {
        await supabase
          .from('reservations')
          .update({ status: 'completed' })
          .eq('id', reservation.id)
          .eq('store_id', storeId);
      } else if (targetPin) {
        await supabase
          .from('reservations')
          .update({ status: 'completed' })
          .eq('pin_code', targetPin)
          .eq('store_id', storeId);
      }

      // Si el cliente tiene cuenta de usuario o teléfono registrado en Aura, incrementar su nivel de confianza (+10 puntos)
      let targetUserId = reservation.user_id;
      if (!targetUserId && reservation.customer_phone) {
        try {
          const rawPhone = reservation.customer_phone.replace(/[^0-9]/g, '');
          const { data: matchedProfile } = await supabase
            .from('profiles')
            .select('id, trust_score')
            .or(`phone.eq.${reservation.customer_phone},phone.eq.${rawPhone}`)
            .limit(1)
            .maybeSingle();
          if (matchedProfile) {
            targetUserId = matchedProfile.id;
          }
        } catch {}
      }

      if (targetUserId) {
        try {
          const { data: profile } = await supabase
            .from('profiles')
            .select('trust_score')
            .eq('id', targetUserId)
            .maybeSingle();
          if (profile) {
            const newScore = Math.min(200, (profile.trust_score || 100) + 10);
            await supabase
              .from('profiles')
              .update({ trust_score: newScore })
              .eq('id', targetUserId);
          }
        } catch {
          // No romper si el perfil no existe
        }
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('aura_ticket_completed', { detail: { reservation: { ...reservation, status: 'completed' } } }));
      }
      playUnlockSuccess();
      setValidationSuccessMsg(`✓ Venta completada con éxito. Producto entregado a ${reservation.customer_name}. ¡Nivel de confianza en Aura actualizado!`);
      setFoundReservation(null);
      setTicketSearch('');
      await fetchReservations();
    } catch (err: any) {
      toast.error('Error completando venta: ' + err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Candado de Confianza: Cliente asistió pero no llevó (Liberar Stock a Billetera)
  const handleAttendedNoSale = async (reservation: Reservation) => {
    if (!(await confirm({ title: 'Liberar stock', message: '¿El cliente asistió sin llevar el producto? Se liberará el stock y su abono pasará a su Billetera.', confirmText: 'Liberar stock', danger: true }))) return;
    setActionLoading(true);
    try {
      await supabase
        .from('reservations')
        .update({
          status: 'ATTENDED_NO_SALE',
          cancellation_reason: 'CLIENT_ATTENDED_DID_NOT_BUY'
        })
        .eq('id', reservation.id);

      // Reembolsar fee a billetera interna si existió
      if (reservation.unlock_fee_usd && reservation.unlock_fee_usd > 0 && reservation.user_id) {
        await refundFeeToWallet({
          userId: reservation.user_id,
          reservationId: reservation.id,
          amountUsd: reservation.unlock_fee_usd,
        });
      }

      setValidationSuccessMsg(`✓ Stock liberado al estante. El saldo fue reintegrado a la Billetera del cliente.`);
      setFoundReservation(null);
      setTicketSearch('');
      await fetchReservations();
    } catch (err: any) {
      toast.error('Error al liberar stock: ' + err.message);
    } finally {
      setActionLoading(false);
    }
  };

  if (loadingStore) {
    return (
      <div className="aura-pos-center">
        <RefreshCw className="aura-pos-spin aura-pos-text-emerald" size={32} />
      </div>
    );
  }

  if (!store) {
    return (
      <div className="aura-pos-center">
        <div className="aura-pos-lock">
          <div className="aura-pos-lock__icon">
            <AlertCircle size={26} className="aura-pos-text-rose" />
          </div>
          <div>
            <h2 className="aura-pos-lock__title">Tienda no encontrada</h2>
            <p className="aura-pos-lock__sub">El enlace de mostrador no es válido.</p>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="aura-pos-center">
        <div className="aura-pos-lock">
          <div className="aura-pos-lock__icon">
            <Lock size={24} />
          </div>
          <div>
            <h1 className="aura-pos-lock__title">{store.name}</h1>
            <p className="aura-pos-lock__sub">Mostrador · Ingresa tu PIN</p>
          </div>
          <form onSubmit={handlePinSubmit} className="aura-pos-lock__form">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              autoFocus
              placeholder="••••"
              value={pinAttempt}
              onChange={(e) => setPinAttempt(e.target.value)}
              className={`aura-pos-pin-input ${pinError ? 'aura-pos-pin-input--error' : ''}`}
            />
            {pinError && <p className="aura-pos-error-text">PIN incorrecto.</p>}
            <button type="submit" className="aura-pos-btn aura-pos-btn--primary">
              Abrir mostrador
            </button>
          </form>
        </div>
      </div>
    );
  }

  const pendingReservations = reservations.filter(
    (r) => r.status === 'pending' || r.status === 'pendiente' || r.status === 'PENDING_STOCK_CHECK'
  );

  const waitingCustomerReservations = reservations.filter(
    (r) => r.status === 'STOCK_VERIFIED' || r.status === 'ultimo_par'
  );

  const activeTickets = reservations.filter((r) => {
    if (['cancelled', 'cancelada', 'completed', 'completada', 'COMPLETED_IN_STORE', 'ATTENDED_NO_SALE', 'EXPIRED_NO_SHOW'].includes(r.status)) return false;
    if (['pending', 'pendiente', 'PENDING_STOCK_CHECK', 'STOCK_VERIFIED', 'ultimo_par'].includes(r.status)) return false;
    return r.status === 'confirmed' || r.status === 'confirmada' || r.status === 'QR_ACTIVE';
  });

  const cancelledAlerts = reservations.filter((r) => {
    if (r.status !== 'cancelled' && r.status !== 'cancelada') return false;
    const pin = r.pin || r.pin_code;
    const isDismissed = dismissedCancelledIds.some(
      (d) =>
        String(d) === String(r.id) ||
        (pin && String(d) === String(pin)) ||
        (r.pin_code && String(d) === String(r.pin_code))
    );
    if (isDismissed) return false;
    const refDate = (r as any).updated_at || r.created_at;
    if (refDate) {
      const diffMs = Date.now() - new Date(refDate).getTime();
      if (!isNaN(diffMs) && diffMs > 2 * 60 * 60 * 1000) return false;
    }
    return true;
  });

  const completedToday = reservations.filter(
    (r) => r.status === 'completed' || r.status === 'completada' || r.status === 'COMPLETED_IN_STORE'
  );

  return (
    <div className="aura-pos">
      <header className="aura-pos-header">
        <div className="aura-pos-header__top">
          <div className="aura-pos-brand">
            <div className="aura-pos-brand__mark">A</div>
            <div className="aura-pos-brand__info">
              <div className="aura-pos-brand__row">
                <h1 className="aura-pos-brand__name">{store.name}</h1>
                <span className="aura-pos-live-dot" title="En línea" />
              </div>
              <p className="aura-pos-brand__zone">{store.zone || 'Cumaná'}</p>
            </div>
          </div>

          <div className="aura-pos-header__actions">
            <button
              type="button"
              onClick={() => setShowQrScanner(true)}
              className="aura-pos-btn aura-pos-btn--primary aura-pos-btn--sm"
              title="Escanear QR del cliente"
            >
              <Camera size={15} />
              <span className="aura-pos-label-desktop">Escanear QR</span>
            </button>

            <button
              type="button"
              onClick={fetchReservations}
              className="aura-pos-btn aura-pos-btn--secondary aura-pos-btn--icon"
              aria-label="Actualizar"
              title="Actualizar"
            >
              <RefreshCw size={15} className={loadingReservations ? 'aura-pos-spin' : ''} />
            </button>

            <button
              type="button"
              onClick={handleLock}
              className="aura-pos-btn aura-pos-btn--secondary aura-pos-btn--sm"
              title="Bloquear mostrador"
            >
              <LogOut size={14} />
              <span className="aura-pos-label-desktop">Bloquear</span>
            </button>
          </div>
        </div>

        <nav className="aura-pos-tabs">
          <button
            type="button"
            onClick={() => { setActiveTab('semaphore'); setValidationSuccessMsg(null); }}
            className={`aura-pos-tab ${activeTab === 'semaphore' ? 'aura-pos-tab--active' : ''}`}
          >
            <Clock size={15} />
            <span>Semáforo</span>
            {pendingReservations.length > 0 && (
              <span className="aura-pos-tab__badge aura-pos-tab__badge--amber">{pendingReservations.length}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => { setActiveTab('validate'); setValidationSuccessMsg(null); }}
            className={`aura-pos-tab ${activeTab === 'validate' ? 'aura-pos-tab--active' : ''}`}
          >
            <QrCode size={15} />
            <span>Caja / QR</span>
            {activeTickets.length > 0 && (
              <span className="aura-pos-tab__badge">{activeTickets.length}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => { setActiveTab('history'); setValidationSuccessMsg(null); }}
            className={`aura-pos-tab ${activeTab === 'history' ? 'aura-pos-tab--active' : ''}`}
          >
            <CheckCircle2 size={15} />
            <span>Historial</span>
            {completedToday.length > 0 && (
              <span className="aura-pos-tab__badge">{completedToday.length}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => { setActiveTab('megaphone'); setValidationSuccessMsg(null); }}
            className={`aura-pos-tab ${activeTab === 'megaphone' ? 'aura-pos-tab--active' : ''}`}
          >
            <Megaphone size={15} />
            <span>Megáfono</span>
            {openMegaphoneCount > 0 && (
              <span className="aura-pos-tab__badge aura-pos-tab__badge--emerald">{openMegaphoneCount}</span>
            )}
          </button>
        </nav>
      </header>

      <main className="aura-pos-main">
        {validationSuccessMsg && (
          <div className="aura-pos-banner aura-pos-banner--success">
            <div className="aura-pos-banner__left">
              <CheckCircle2 size={18} className="aura-pos-text-emerald" />
              <span>{validationSuccessMsg}</span>
            </div>
            <button
              type="button"
              aria-label="Cerrar aviso"
              onClick={() => setValidationSuccessMsg(null)}
              className="aura-pos-btn aura-pos-btn--secondary aura-pos-btn--icon"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {cancelledAlerts.map((res) => (
          <div key={res.id} className="aura-pos-banner aura-pos-banner--danger">
            <div className="aura-pos-banner__left">
              <AlertCircle size={17} className="aura-pos-text-rose" />
              <div className="aura-pos-banner__text">
                <p className="aura-pos-banner__title">
                  Cancelado por {res.customer_name || 'cliente'} · #{res.pin}
                </p>
                <p className="aura-pos-banner__sub">{res.product_name} vuelve a estar disponible.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleDismissCancelled(res.id, res.pin, res.pin_code)}
              className="aura-pos-btn aura-pos-btn--secondary aura-pos-btn--sm"
            >
              Ok
            </button>
          </div>
        ))}

        {activeTab === 'semaphore' && (
          <section className="aura-pos-stack">
            <div className="aura-pos-section-head">
              <h2 className="aura-pos-section-title">Solicitudes entrantes</h2>
              <span className="aura-pos-section-count">{pendingReservations.length} pend.</span>
            </div>

            {pendingReservations.length === 0 ? (
              <div className="aura-pos-card aura-pos-empty">
                <CheckCircle2 size={30} className="aura-pos-empty__icon" />
                <h3 className="aura-pos-empty__title">Al día en mostrador</h3>
                <p className="aura-pos-empty__desc">Las nuevas consultas de stock aparecerán aquí en tiempo real.</p>
              </div>
            ) : (
              <div className="aura-pos-stack">
                {pendingReservations.map((res) => {
                  const orderTime = getOrderTimeDisplay(res.created_at);
                  return (
                    <article key={res.id} className="aura-pos-card aura-pos-card--pending">
                      <div className="aura-pos-row-top">
                        <div className="aura-pos-info">
                          <span className="aura-pos-pill aura-pos-pill--amber">Verificar en estante</span>
                          <h3 className="aura-pos-item-title">{res.product_name}</h3>
                          <p className="aura-pos-item-meta">
                            {res.customer_name} {res.customer_phone ? `· ${res.customer_phone}` : ''}
                          </p>
                          {res.selected_size && <p className="aura-pos-item-sub">Opción: {res.selected_size}</p>}
                          {orderTime && (
                            <p className="aura-pos-item-sub">
                              <Clock size={12} className="aura-pos-text-emerald" />
                              <span>{orderTime.timeFormatted} ({orderTime.relative})</span>
                            </p>
                          )}
                        </div>
                        <div className="aura-pos-price-box">
                          <span className="aura-pos-price-box__val">${Number(res.price_usd ?? 0).toFixed(2)}</span>
                          <span className="aura-pos-price-box__sub">#{res.pin}</span>
                        </div>
                      </div>

                      <div className="aura-pos-semaphore">
                        <button
                          type="button"
                          onClick={() => handleUpdateStockStatus(res, 'confirmed')}
                          disabled={actionLoading}
                          className="aura-pos-btn aura-pos-btn--primary"
                        >
                          <Check size={15} />
                          <span>Hay stock</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateStockStatus(res, 'ultimo_par')}
                          disabled={actionLoading}
                          className="aura-pos-btn aura-pos-btn--amber"
                        >
                          <AlertCircle size={15} />
                          <span>Última ud.</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateStockStatus(res, 'cancelled')}
                          disabled={actionLoading}
                          className="aura-pos-btn aura-pos-btn--danger-solid"
                        >
                          <X size={15} />
                          <span>Agotado</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {waitingCustomerReservations.length > 0 && (
              <div className="aura-pos-stack">
                <div className="aura-pos-divider-head">
                  <h3 className="aura-pos-section-title">Esperando cliente ({waitingCustomerReservations.length})</h3>
                  <span className="aura-pos-pill aura-pos-pill--emerald">Stock listo</span>
                </div>
                <div className="aura-pos-grid-2">
                  {waitingCustomerReservations.map((res) => {
                    const orderTime = getOrderTimeDisplay(res.created_at);
                    return (
                      <article key={res.id} className="aura-pos-card">
                        <div className="aura-pos-row-top">
                          <div className="aura-pos-info">
                            <h4 className="aura-pos-item-title">{res.product_name}</h4>
                            <p className="aura-pos-item-meta">{res.customer_name}</p>
                            {orderTime && (
                              <p className="aura-pos-item-sub">
                                <Clock size={11} />
                                <span>{orderTime.timeFormatted} ({orderTime.relative})</span>
                              </p>
                            )}
                          </div>
                          <span className="aura-pos-pill aura-pos-pill--amber">Sin pase</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCancelWaitingReservation(res)}
                          className="aura-pos-btn aura-pos-btn--danger aura-pos-btn--sm"
                        >
                          <X size={13} />
                          <span>Liberar por inactividad</span>
                        </button>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {activeTab === 'validate' && (
          <section className="aura-pos-stack">
            <div className="aura-pos-card">
              <div className="aura-pos-section-head">
                <h2 className="aura-pos-section-title">Validar en caja</h2>
              </div>
              <div className="aura-pos-search-bar">
                <button
                  type="button"
                  onClick={() => setShowQrScanner(true)}
                  className="aura-pos-btn aura-pos-btn--primary"
                >
                  <Camera size={16} />
                  <span>Escanear QR</span>
                </button>
                <form onSubmit={(e) => handleSearchTicket(e)} className="aura-pos-search-form">
                  <div className="aura-pos-input-wrap">
                    <Search size={16} className="aura-pos-input-icon" />
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      placeholder="PIN de 4 dígitos (ej. 4819)"
                      value={ticketSearch}
                      onChange={(e) => setTicketSearch(e.target.value)}
                      className="aura-pos-input"
                    />
                  </div>
                  <button type="submit" className="aura-pos-btn aura-pos-btn--secondary">
                    Buscar
                  </button>
                </form>
              </div>
            </div>

            {foundReservation && (() => {
              const isTicketConfirmed =
                foundReservation.status === 'confirmed' ||
                foundReservation.status === 'confirmada' ||
                foundReservation.status === 'QR_ACTIVE';
              const isWaitingClient =
                foundReservation.status === 'STOCK_VERIFIED' ||
                foundReservation.status === 'pending' ||
                foundReservation.status === 'pendiente' ||
                foundReservation.status === 'PENDING_STOCK_CHECK';
              const isCancelled =
                foundReservation.status === 'cancelled' ||
                foundReservation.status === 'cancelada';
              const chargeUsd = Number(foundReservation.store_pay_balance_usd ?? foundReservation.price_usd ?? 0);

              return (
                <article className="aura-pos-card aura-pos-card--highlight">
                  <div className="aura-pos-row-top">
                    <div className="aura-pos-info">
                      {isTicketConfirmed ? (
                        <span className="aura-pos-pill aura-pos-pill--emerald">#{foundReservation.pin} · Listo para entrega</span>
                      ) : isWaitingClient ? (
                        <span className="aura-pos-pill aura-pos-pill--amber">Pendiente de confirmación del cliente</span>
                      ) : isCancelled ? (
                        <span className="aura-pos-pill aura-pos-pill--danger">Cancelado</span>
                      ) : (
                        <span className="aura-pos-pill aura-pos-pill--neutral">{foundReservation.status}</span>
                      )}
                      <h3 className="aura-pos-item-title">{foundReservation.product_name}</h3>
                      <p className="aura-pos-item-meta">
                        {foundReservation.customer_name} {foundReservation.customer_phone ? `· ${foundReservation.customer_phone}` : ''}
                      </p>
                      {foundReservation.selected_size && (
                        <p className="aura-pos-item-sub">Opción: {foundReservation.selected_size}</p>
                      )}
                    </div>
                    <div className="aura-pos-price-box">
                      <span className="aura-pos-price-box__label">{chargeUsd <= 0 ? 'Estado' : 'Cobrar en caja'}</span>
                      <span className="aura-pos-price-box__val">${chargeUsd.toFixed(2)}</span>
                      <span className="aura-pos-price-box__sub">{chargeUsd <= 0 ? 'Pagado online' : 'USD'}</span>
                    </div>
                  </div>

                  {isTicketConfirmed ? (
                    <div className="aura-pos-grid-2">
                      <button
                        type="button"
                        onClick={() => handleCompleteSale(foundReservation)}
                        disabled={actionLoading}
                        className="aura-pos-btn aura-pos-btn--primary"
                      >
                        <CheckCircle2 size={16} />
                        <span>{chargeUsd <= 0 ? 'Confirmar entrega' : 'Cobrar y entregar'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAttendedNoSale(foundReservation)}
                        disabled={actionLoading}
                        className="aura-pos-btn aura-pos-btn--amber-outline"
                      >
                        <X size={15} />
                        <span>No llevó · liberar stock</span>
                      </button>
                    </div>
                  ) : (
                    <div className="aura-pos-banner aura-pos-banner--danger">
                      {isWaitingClient
                        ? 'El cliente aún no confirma su modalidad de retiro en la app.'
                        : isCancelled
                        ? 'Pedido cancelado. El producto queda disponible.'
                        : 'Este ticket no está disponible para entrega.'}
                    </div>
                  )}
                </article>
              );
            })()}

            <div className="aura-pos-card">
              <div className="aura-pos-section-head">
                <h3 className="aura-pos-section-title">Boletos activos</h3>
                <span className="aura-pos-section-count">{activeTickets.length}</span>
              </div>
              {activeTickets.length === 0 ? (
                <p className="aura-pos-item-sub">Sin boletos pendientes por retirar.</p>
              ) : (
                <div className="aura-pos-ticket-list">
                  {activeTickets.map((t) => (
                    <div key={t.id} className="aura-pos-ticket-row">
                      <div className="aura-pos-ticket-row__left">
                        <span className="aura-pos-pin-tag">#{t.pin}</span>
                        <div className="aura-pos-ticket-row__text">
                          <span className="aura-pos-ticket-row__prod">{t.product_name}</span>
                          <span className="aura-pos-ticket-row__client">{t.customer_name}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => { setFoundReservation(t); setValidationSuccessMsg(null); }}
                        className="aura-pos-btn aura-pos-btn--secondary aura-pos-btn--sm"
                      >
                        <span>Cobrar</span>
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === 'history' && (
          <section className="aura-pos-stack">
            <div className="aura-pos-section-head">
              <h2 className="aura-pos-section-title">Entregas de hoy</h2>
              <span className="aura-pos-section-count">{completedToday.length}</span>
            </div>
            {completedToday.length === 0 ? (
              <div className="aura-pos-card aura-pos-empty">
                <CheckCircle2 size={30} className="aura-pos-empty__icon--muted" />
                <h3 className="aura-pos-empty__title">Sin entregas hoy</h3>
                <p className="aura-pos-empty__desc">Los boletos validados en caja aparecerán aquí.</p>
              </div>
            ) : (
              <div className="aura-pos-stack">
                {completedToday.map((res) => (
                  <article key={res.id} className="aura-pos-card">
                    <div className="aura-pos-row-top">
                      <div className="aura-pos-info">
                        <div className="aura-pos-brand__row">
                          <span className="aura-pos-pin-tag">#{res.pin}</span>
                          <span className="aura-pos-pill aura-pos-pill--emerald">Entregado</span>
                        </div>
                        <h4 className="aura-pos-item-title">{res.product_name}</h4>
                        <p className="aura-pos-item-meta">
                          {res.customer_name} {res.customer_phone ? `· ${res.customer_phone}` : ''}
                        </p>
                        {res.selected_size && <p className="aura-pos-item-sub">Opción: {res.selected_size}</p>}
                      </div>
                      <div className="aura-pos-price-box">
                        <span className="aura-pos-price-box__label">Cobrado</span>
                        <span className="aura-pos-price-box__val">${Number(res.store_pay_balance_usd ?? res.price_usd ?? 0).toFixed(2)}</span>
                        <span className="aura-pos-price-box__sub">USD</span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'megaphone' && store && <MegaphoneMerchantWidget store={store} />}
      </main>

      <footer className="aura-pos-footer">Mostrador · {store.name}</footer>

      <QrScannerModal
        isOpen={showQrScanner}
        onClose={() => setShowQrScanner(false)}
        onScan={handleQrScanned}
      />
    </div>
  );
}
