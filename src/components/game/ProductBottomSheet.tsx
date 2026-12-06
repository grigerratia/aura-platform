'use client';
import { createPortal } from 'react-dom';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Product, Store, Reservation, ReservationStatus } from '@/types';
import { useGameSound } from '@/hooks/useGameSound';
import { useReservations, recordCompletedPurchase } from '@/store/useReservations';
import { supabase } from '@/lib/supabase';
import { X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import './sheet/ProductBottomSheet.css';
import StepSelection from './sheet/StepSelection';
import StepWaiting from './sheet/StepWaiting';
import StepStockConfirmed from './sheet/StepStockConfirmed';
import StepLayawayPayment from './sheet/StepLayawayPayment';
import {
  StepOptionATicket,
  StepOptionBConfirmed,
  StepPurchaseCompleted,
  StepOutOfStock,
} from './sheet/StepTickets';

interface Props {
  product: Product | null;
  onClose: () => void;
  onSuccessUnlock: () => void;
  stores?: Store[];
  tasa?: number;
}

type SheetStep =
  | 'SELECTION'
  | 'WAITING_VERIFICATION'
  | 'STOCK_CONFIRMED'
  | 'OPTION_A_TICKET'
  | 'OPTION_B_LAYAWAY'
  | 'OPTION_B_CONFIRMED'
  | 'PURCHASE_COMPLETED'
  | 'OUT_OF_STOCK';

type PayPhase = 'aura_fee' | 'store_payment';
type StorePaymentMode = 'deposit_30' | 'full_95';

interface PhaseSession {
  sessionId: string;
  paymentUrl: string;
  paymentQr?: string;
  amountUsd: number;
  createdAt: number;
}

const SESSION_TTL_MS = 20 * 60 * 1000;
const sessionStorageKey = (pin: string, phase: PayPhase) => `aura_spidi_session_${pin}_${phase}`;

// Persiste la sesión pendiente de cada fase para sobrevivir a recargas o a la ida y vuelta a SPIDI
function writeStoredSession(pin: string, phase: PayPhase, session: PhaseSession | null) {
  try {
    if (session) localStorage.setItem(sessionStorageKey(pin, phase), JSON.stringify(session));
    else localStorage.removeItem(sessionStorageKey(pin, phase));
  } catch {}
}

function readStoredSession(pin: string, phase: PayPhase): PhaseSession | null {
  try {
    const raw = localStorage.getItem(sessionStorageKey(pin, phase));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PhaseSession;
    if (!parsed?.sessionId || Date.now() - (parsed.createdAt || 0) > SESSION_TTL_MS) {
      localStorage.removeItem(sessionStorageKey(pin, phase));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export default function ProductBottomSheet({
  product,
  onClose,
  onSuccessUnlock,
  stores = [],
  tasa = 500,
}: Props) {
  const { toast, confirm } = useFeedback();
  const { playTap, playUnlockSuccess, playDustSnap, playRadarPing } = useGameSound();
  const { activeReservation, setActiveReservation, clearActiveReservation } = useReservations();

  // Estados del flujo paso a paso
  const [step, setStep] = useState<SheetStep>('SELECTION');
  const [selectedModality, setSelectedModality] = useState<'option_a' | 'option_b'>('option_a');
  const [stockConfirmationType, setStockConfirmationType] = useState<'green' | 'yellow'>('green');
  const [layawaySubStep, setLayawaySubStep] = useState<1 | 2>(1);
  const [isUserBlocked, setIsUserBlocked] = useState<boolean>(false);
  const [userBlockReason, setUserBlockReason] = useState<string>('');
  
  // Datos del producto y variante
  const [selectedVariant, setSelectedVariant] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerCedula, setCustomerCedula] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  
  // Datos de la reserva activa generada
  const [activeRes, setActiveRes] = useState<Reservation | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [generatedPin, setGeneratedPin] = useState<string>('');
  const [pagoMovilRef, setPagoMovilRef] = useState<string>('');
  const [pagoMovilAuraRef, setPagoMovilAuraRef] = useState<string>('');
  const [copiedBankData, setCopiedBankData] = useState<boolean>(false);
  const [copiedAuraBankData, setCopiedAuraBankData] = useState<boolean>(false);
  const [payAuraWithWallet, setPayAuraWithWallet] = useState<boolean>(false);
  const [userWalletCredit, setUserWalletCredit] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Estados de Pago 1 (comisión Aura) y Pago 2 (tienda): sesiones independientes
  const [spidiLoading, setSpidiLoading] = useState<boolean>(false);
  const [spidiSession, setSpidiSession] = useState<PhaseSession | null>(null);
  const [spidiPaid, setSpidiPaid] = useState<boolean>(false);
  const [spidiBankRef, setSpidiBankRef] = useState<string>('');
  const [showManualAuraPay, setShowManualAuraPay] = useState<boolean>(false);

  const [spidiStoreLoading, setSpidiStoreLoading] = useState<boolean>(false);
  const [spidiStoreSession, setSpidiStoreSession] = useState<PhaseSession | null>(null);
  const [spidiStorePaid, setSpidiStorePaid] = useState<boolean>(false);
  const [spidiStoreBankRef, setSpidiStoreBankRef] = useState<string>('');
  const [showManualStorePay, setShowManualStorePay] = useState<boolean>(false);
  const [storeMode, setStoreMode] = useState<StorePaymentMode>('deposit_30');

  const pinRef = useRef<string>('');
  const activeResRef = useRef<Reservation | null>(null);
  const syncingRef = useRef<boolean>(false);
  const auraAppliedRef = useRef<boolean>(false);
  const storeAppliedRef = useRef<boolean>(false);

  // Contador regresivo para ticket de 3 horas
  const [timeLeft, setTimeLeft] = useState({ hours: 3, minutes: 0, seconds: 0 });

  // REGLA CIRUJANO: Limpieza estricta de estado al cambiar de modalidad o cerrar modal
  const resetPaymentStates = useCallback(() => {
    auraAppliedRef.current = false;
    storeAppliedRef.current = false;
    setStoreMode('deposit_30');
    setSpidiLoading(false);
    setSpidiSession(null);
    setSpidiPaid(false);
    setSpidiBankRef('');
    setShowManualAuraPay(false);

    setSpidiStoreLoading(false);
    setSpidiStoreSession(null);
    setSpidiStorePaid(false);
    setSpidiStoreBankRef('');
    setShowManualStorePay(false);

    setPagoMovilRef('');
    setPagoMovilAuraRef('');
    setPayAuraWithWallet(false);
    setLayawaySubStep(1);
  }, []);

  // Inicializar variantes y precargar datos del cliente
  useEffect(() => {
    if (!product) {
      setStep('SELECTION');
      setActiveRes(null);
      resetPaymentStates();
      return;
    }

    // Al volver de SPIDI solo se limpia la URL: el estado de pago se restaura desde el servidor
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('payment_status')) {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {}
    }

    // Variantes dinámicas universales (Color, Modelo, Capacidad, etc.)
    const firstGroup = product.variants?.[0];
    const availableOptions = firstGroup?.options || product.sizes || [];
    if (availableOptions.length > 0) {
      setSelectedVariant(availableOptions[0]);
    } else {
      setSelectedVariant('Estándar');
    }

    // Precargar datos del usuario desde localStorage o Supabase
    if (typeof window !== 'undefined') {
      const savedName = localStorage.getItem('aura_customer_name') || '';
      const savedCedula = localStorage.getItem('aura_customer_cedula') || '';
      const savedPhone = localStorage.getItem('aura_customer_phone') || '';
      if (savedName) setCustomerName(savedName);
      if (savedCedula) setCustomerCedula(savedCedula);
      if (savedPhone) setCustomerPhone(savedPhone);
    }

    // Reanudar proceso si ya había una reserva activa para este producto
    if (activeReservation && (activeReservation.product_id === product.id || activeReservation.product_name === product.name)) {
      setActiveRes(activeReservation);
      if (activeReservation.pin || activeReservation.pin_code) {
        setGeneratedPin(activeReservation.pin || activeReservation.pin_code || '');
      }
      if (activeReservation.requested_modality) {
        setSelectedModality(activeReservation.requested_modality);
      } else if (activeReservation.payment_type === 'apartado_7d' || activeReservation.payment_type === 'apartado_15d') {
        setSelectedModality('option_b');
      }

      const isApartadoType =
        activeReservation.payment_type === 'apartado_7d' ||
        activeReservation.payment_type === 'apartado_15d' ||
        activeReservation.current_step === 'OPTION_B_LAYAWAY' ||
        activeReservation.current_step === 'OPTION_B_CONFIRMED';

      if (isApartadoType) {
        if (activeReservation.payment_reference) {
          const paidFull = Number(activeReservation.initial_deposit || 0) > Number(product.aura_price_usd || product.price || 0) * 0.5;
          setStoreMode(paidFull ? 'full_95' : 'deposit_30');
          setStep('OPTION_B_CONFIRMED');
        } else {
          setStep('OPTION_B_LAYAWAY');
          // Verificar si el paso 1 ya fue pagado para restaurar exactamente el paso
          const isFeePaid =
            activeReservation.aura_fee_status === 'paid' ||
            activeReservation.spidi_status === 'paid' ||
            Boolean(activeReservation.aura_fee_reference && activeReservation.aura_fee_reference !== 'Pendiente');

          if (isFeePaid) {
            setSpidiPaid(true);
            setSpidiBankRef(activeReservation.spidi_bank_reference || activeReservation.aura_fee_reference || '');
            setLayawaySubStep(2);
          } else {
            setLayawaySubStep(1);
          }
        }
      } else if (activeReservation.payment_type === 'reserva_3h') {
        setStep('OPTION_A_TICKET');
      } else if (
        activeReservation.status === 'confirmed' ||
        activeReservation.status === 'confirmada' ||
        activeReservation.status === 'STOCK_VERIFIED' ||
        activeReservation.status === 'ultimo_par'
      ) {
        const isYellow =
          activeReservation.status === 'ultimo_par' ||
          activeReservation.payment_type === 'ultimo_par';
        setStockConfirmationType(isYellow ? 'yellow' : 'green');
        setStep('STOCK_CONFIRMED');
      } else if (activeReservation.status === 'pending' || activeReservation.status === 'PENDING_STOCK_CHECK') {
        setStep('WAITING_VERIFICATION');
      }
    } else {
      setStep('SELECTION');
      setActiveRes(null);
    }

    const loadAuthUser = async () => {
      try {
        setAuthLoading(true);
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          setCurrentUserId(user.id);
          const { data: prof } = await supabase
            .from('profiles')
            .select('full_name, phone, id_doc, wallet_credit_usd, is_blocked, block_reason')
            .eq('id', user.id)
            .maybeSingle();

          const name = prof?.full_name || user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'Cliente Aura';
          setCustomerName(name);

          const phone = prof?.phone || user.phone || user.user_metadata?.phone || '';
          setCustomerPhone(phone);

          const cedula = prof?.id_doc || user.user_metadata?.id_doc || '';
          setCustomerCedula(cedula);

          if (prof?.is_blocked) {
            setIsUserBlocked(true);
            setUserBlockReason(prof.block_reason || 'Cuenta suspendida preventivamente por impago o retraso en apartados.');
          }

          if (prof?.wallet_credit_usd) {
            const credit = Number(prof.wallet_credit_usd);
            setUserWalletCredit(credit);
            if (credit >= Number((auraPrice * 0.05).toFixed(2))) {
              setPayAuraWithWallet(true);
            }
          }
        } else {
          setCurrentUserId(null);
        }
      } catch {
        setCurrentUserId(null);
      } finally {
        setAuthLoading(false);
      }
    };
    loadAuthUser();
  }, [product, activeReservation]);

  // Manejar cierre con sonido Thanos suave y limpieza estricta de estado
  const handleClose = () => {
    playDustSnap('fast');
    resetPaymentStates();
    onClose();
  };

  // Temporizador regresivo para el ticket generado
  useEffect(() => {
    if (step !== 'OPTION_A_TICKET' && step !== 'OPTION_B_LAYAWAY') return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev.seconds > 0) return { ...prev, seconds: prev.seconds - 1 };
        if (prev.minutes > 0) return { ...prev, minutes: 59, seconds: 59 };
        if (prev.hours > 0) return { hours: prev.hours - 1, minutes: 59, seconds: 59 };
        return { hours: 0, minutes: 0, seconds: 0 };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [step]);

  // Cálculos seguros con fallbacks para evitar cualquier error de tipo o runtime
  const auraPrice = Number(product?.aura_price_usd || product?.price || 10);
  const regularPrice = Number(product?.regular_price_usd || product?.price || auraPrice);
  
  // 5% de tarifa de desbloqueo oficial Aura (NO se descuenta del precio que recibe la tienda)
  const auraUnlockFeeUSD = Number((auraPrice * 0.05).toFixed(2));
  const auraUnlockFeeVES = Math.round(auraUnlockFeeUSD * (tasa || 883));
  
  // Pago inicial directo para el comercio
  const deposit30USD = Number((auraPrice * 0.30).toFixed(2));
  const totalVES = Math.round(auraPrice * (tasa || 883));

  // Tienda asociada
  const store = product ? stores.find((s) => s.id === product.storeId || s.id === product.store_id) : undefined;
  const storeName = store?.name || 'Tienda Oficial Aura';
  const storeZone = store?.zone || store?.address || 'Cumaná, Sucre';
  const storePhoneRaw = (store?.owner_whatsapp || store?.whatsapp || '04141234567').toString().replace(/[^0-9]/g, '');
  const storePhoneClean = storePhoneRaw.startsWith('58') ? '0' + storePhoneRaw.slice(2) : storePhoneRaw;

  // Variantes disponibles
  const variantGroup = product?.variants?.[0];
  const variantOptions = variantGroup?.options || (product?.sizes && product.sizes.length > 0 ? product.sizes : []);

  // ==============================================================================
  // PASO 2: SOLICITUD DE DISPONIBILIDAD (Sin pagar nada todavía)
  // ==============================================================================
  const handleRequestAvailability = async () => {
    if (!product) return;
    if (!currentUserId) {
      toast.info('Inicia sesión para apartar este producto.');
      return;
    }
    if (isUserBlocked) {
      toast.error(userBlockReason || 'Cuenta suspendida temporalmente. Contacta a soporte.');
      return;
    }

    playTap();
    setIsSubmitting(true);
    setStep('WAITING_VERIFICATION');

    // PIN interno de trazabilidad para cumplir con restricción NOT NULL en BD y permitir seguimiento en mostrador
    const trackingPin = Math.floor(1000 + Math.random() * 9000).toString();
    setGeneratedPin(trackingPin);

    const expiresAt = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

    // Verificador de sintaxis UUID para PostgreSQL
    const isValidUUID = (id?: string | null): id is string =>
      Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));

    // Determinar store_id válido (debe ser UUID válido para la BD)
    const effectiveStoreId = isValidUUID(store?.id)
      ? store.id
      : isValidUUID(product.store_id)
        ? product.store_id
        : isValidUUID(product.storeId)
          ? product.storeId
          : (stores.find(s => isValidUUID(s.id))?.id || null);

    const effectiveProductId = isValidUUID(product.id) ? product.id : null;

    const resolvedName = (customerName || 'Cliente Aura').trim();
    const resolvedCedula = (customerCedula || 'Registrado').trim();
    const fullCustomerName = `${resolvedName} [CI: ${resolvedCedula}]`;

    let resolvedUserId: string | null = currentUserId;
    if (!resolvedUserId) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        resolvedUserId = session?.user?.id || null;
        if (resolvedUserId) setCurrentUserId(resolvedUserId);
      } catch {}
    }

    const newReservation: Reservation = {
      id: `res-${Date.now()}`,
      user_id: resolvedUserId || undefined,
      pin: trackingPin,
      pin_code: trackingPin,
      store_id: effectiveStoreId || 'store-cumana',
      store_name: storeName,
      store_whatsapp: storePhoneRaw,
      store_address: storeZone,
      product_id: product.id,
      product_name: product.name,
      product_image: product.imageUrl || product.image_url,
      selected_size: selectedVariant || 'Estándar',
      price_usd: auraPrice,
      total_price: auraPrice,
      unlock_fee_usd: 0, // Sin pagar nada todavía
      store_pay_balance_usd: auraPrice,
      price_ves: totalVES,
      tasa: tasa,
      customer_name: fullCustomerName,
      customer_phone: customerPhone.trim(),
      status: 'pending',
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
      requested_modality: selectedModality,
    };

    setActiveRes(newReservation);
    setActiveReservation(newReservation);

    // 1. Guardar la solicitud en Supabase con user_id para que aparezca en Mis Pases y Mostrador
    try {
      const baseInsert: Record<string, any> = {
        pin_code: trackingPin,
        store_id: effectiveStoreId,
        product_id: effectiveProductId,
        customer_name: fullCustomerName,
        customer_phone: customerPhone.trim(),
        selected_size: selectedVariant || 'Estándar',
        total_price: auraPrice,
        bcv_rate: tasa,
        status: 'pending',
        expires_at: expiresAt,
      };
      if (resolvedUserId) baseInsert.user_id = resolvedUserId;

      const extendedInsert: Record<string, any> = {
        ...baseInsert,
        product_name: product.name,
        store_name: storeName,
        image_url: product.imageUrl || product.image_url || null,
      };

      let dbRes: any = null;
      const firstTry = await supabase
        .from('reservations')
        .insert([extendedInsert])
        .select()
        .single();

      if (!firstTry.error && firstTry.data) {
        dbRes = firstTry.data;
      } else {
        const fallbackTry = await supabase
          .from('reservations')
          .insert([baseInsert])
          .select()
          .single();
        if (fallbackTry.error) {
          console.error('Error insertando reserva en Supabase:', fallbackTry.error);
        } else {
          dbRes = fallbackTry.data;
        }
      }

      if (dbRes) {
        const finalReservation: Reservation = {
          ...newReservation,
          id: dbRes.id,
          user_id: dbRes.user_id || resolvedUserId || undefined,
          pin: dbRes.pin_code || trackingPin,
          pin_code: dbRes.pin_code || trackingPin,
          status: dbRes.status || 'pending',
          requested_modality: selectedModality,
        };
        setActiveRes(finalReservation);
        setActiveReservation(finalReservation);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('aura_reservation_updated'));
        }
      }
    } catch (err) {
      console.warn('Registro local de reserva activo:', err);
    } finally {
      setIsSubmitting(false);
    }

    // Sonido suave de sonar de radar mientras el comercio revisa el estante
    playRadarPing();
  };

  // ==============================================================================
  // PASO 3: ESCUCHA EN TIEMPO REAL DEL SEMÁFORO Y VALIDACIÓN EN CAJA
  // ==============================================================================
  useEffect(() => {
    if (!activeRes) return;
    if (
      step !== 'WAITING_VERIFICATION' &&
      step !== 'OPTION_A_TICKET' &&
      step !== 'OPTION_B_LAYAWAY' &&
      step !== 'OPTION_B_CONFIRMED'
    ) {
      return;
    }

    const resId = activeRes.id;
    const targetPin = activeRes.pin_code || activeRes.pin;
    const isValidUUID = Boolean(resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId));

    const handleStateUpdate = (status: string, dbData?: any) => {
      // 1. SI LA CAJA O MOSTRADOR COBRÓ Y ENTREGÓ EL PRODUCTO
      if (status === 'completed' || status === 'COMPLETED_IN_STORE' || status === 'completada') {
        playUnlockSuccess();
        const completedRes = dbData ? { ...activeRes, ...dbData } : activeRes;
        
        // Guardar en historial de compras completadas (con deduplicación estricta por PIN)
        try {
          recordCompletedPurchase({
            ...completedRes,
            status: 'COMPLETED_IN_STORE',
            completed_at: new Date().toISOString(),
          });

          // Notificar actualización para leer el puntaje real de Supabase sin duplicar suma
          window.dispatchEvent(new CustomEvent('aura_trust_score_updated'));
          window.dispatchEvent(new CustomEvent('aura_ticket_completed', { detail: { reservation: completedRes } }));
        } catch {}

        clearActiveReservation(resId || targetPin);
        handleClose();
        return;
      }

      // 2. SI ESTÁBAMOS ESPERANDO EL SEMÁFORO DE DISPONIBILIDAD
      else if (step === 'WAITING_VERIFICATION') {
        const isYellow =
          status === 'ultimo_par' ||
          dbData?.payment_type === 'ultimo_par' ||
          activeRes?.payment_type === 'ultimo_par';

        if (
          status === 'confirmed' ||
          status === 'confirmada' ||
          status === 'STOCK_VERIFIED' ||
          status === 'ultimo_par'
        ) {
          playUnlockSuccess();
          setStockConfirmationType(isYellow ? 'yellow' : 'green');
          setStep('STOCK_CONFIRMED');
          setActiveRes((prev) => {
            if (!prev) return null;
            const updated: Reservation = {
              ...prev,
              status: (isYellow ? 'ultimo_par' : 'confirmed') as ReservationStatus,
              payment_type: isYellow ? 'ultimo_par' : prev.payment_type,
            };
            setActiveReservation(updated);
            return updated;
          });
        } else if (status === 'cancelled' || status === 'cancelada' || status === 'REJECTED_OUT_OF_STOCK') {
          setStep('OUT_OF_STOCK');
        }
      }
    };

    // A. Suscripción Postgres Changes
    const channel = supabase
      .channel(`res_sheet_${targetPin || resId}`)
      .on(
        'postgres_changes',
        { 
          event: 'UPDATE', 
          schema: 'public', 
          table: 'reservations', 
          filter: isValidUUID ? `id=eq.${resId}` : undefined 
        },
        (payload: { new?: Partial<Reservation> & Record<string, any> }) => {
          if (payload.new) {
            if (payload.new.pin_code === targetPin || payload.new.id === resId) {
              handleStateUpdate(payload.new.status || '', payload.new);
            }
          }
        }
      )
      .subscribe();

    // B. Sondeo de respaldo cada 2.5s
    const pollInterval = setInterval(async () => {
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
        if (data && data.status) {
          handleStateUpdate(data.status, data);
        }
      } catch {}
    }, 2500);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [step, activeRes?.id, activeRes?.pin, activeRes?.pin_code, playUnlockSuccess, setActiveReservation, clearActiveReservation]);

  // ==============================================================================
  // SPIDI: PAGOS INDEPENDIENTES POR FASE
  //   Pago 1 (aura_fee)      -> comisión Aura
  //   Pago 2 (store_payment) -> inicial o total para la tienda
  // Cada fase tiene su propia sesión. El estado SIEMPRE se lee del servidor.
  // ==============================================================================
  const currentPinForSync = generatedPin || activeRes?.pin_code || activeRes?.pin || '';
  useEffect(() => {
    pinRef.current = currentPinForSync;
    activeResRef.current = activeRes;
  }, [currentPinForSync, activeRes]);
  const storeFullUSD = Number((auraPrice * 0.95).toFixed(2));
  const storeAmountUSD = storeMode === 'full_95' ? storeFullUSD : deposit30USD;
  const storeAmountVES = Math.round(storeAmountUSD * (tasa || 883));
  // El 5% de Aura ya viene incluido en el precio: el comercio recibe el 95% restante
  const storeBalanceUSD = Number(Math.max(0, storeFullUSD - storeAmountUSD).toFixed(2));
  const storeBalanceVES = Math.round(storeBalanceUSD * (tasa || 883));

  const createPhasePayment = async (phase: PayPhase) => {
    const isAura = phase === 'aura_fee';
    const pin = pinRef.current;
    if (!product || !pin) return;
    if (isAura ? spidiLoading || spidiPaid : spidiStoreLoading || spidiStorePaid) return;

    const setLoading = isAura ? setSpidiLoading : setSpidiStoreLoading;
    setLoading(true);
    playTap();

    try {
      const res = await fetch('/api/spidi/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reservationId: activeRes?.id,
          pin,
          phase,
          storeMode,
          productName: product.name,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudo iniciar la pasarela de pago.');
      }

      const session: PhaseSession = {
        sessionId: data.sessionId,
        paymentUrl: data.paymentUrl,
        paymentQr: data.paymentQr,
        amountUsd: data.amountUsd,
        createdAt: Date.now(),
      };
      writeStoredSession(pin, phase, session);
      if (isAura) setSpidiSession(session);
      else setSpidiStoreSession(session);
    } catch (err: any) {
      toast.error(err.message || 'Error al conectar con la pasarela de pagos.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateSpidiPayment = () => createPhasePayment('aura_fee');
  const handleCreateSpidiStorePayment = () => createPhasePayment('store_payment');

  // Sincroniza el estado de AMBAS fases desde el servidor (webhook firmado / API SPIDI).
  // Cualquier señal externa (otra pestaña, foco, realtime) solo dispara esta verificación.
  const syncPaymentState = async () => {
    const pin = pinRef.current;
    if (!pin || syncingRef.current) return;
    syncingRef.current = true;

    try {
      const res = await fetch(`/api/spidi/status?pin=${encodeURIComponent(pin)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const { aura, store } = await res.json();

      // Restaurar enlace/QR de sesiones aún pendientes tras recargar la app
      if (aura && !aura.isPaid && aura.status === 'created') {
        const saved = readStoredSession(pin, 'aura_fee');
        if (saved && saved.sessionId === aura.sessionId) setSpidiSession((prev) => prev ?? saved);
      }
      if (store && !store.isPaid && store.status === 'created') {
        const saved = readStoredSession(pin, 'store_payment');
        if (saved && saved.sessionId === store.sessionId) setSpidiStoreSession((prev) => prev ?? saved);
      }

      // Pago 1: solo depende de la sesión aura_fee
      let auraRef: string = aura?.bankReferenceId || '';
      if (aura?.isPaid) {
        auraRef = auraRef || `SPIDI-${String(aura.sessionId).slice(-6).toUpperCase()}`;
        if (!auraAppliedRef.current) {
          auraAppliedRef.current = true;
          setSpidiPaid(true);
          setSpidiBankRef(auraRef);
          setPagoMovilAuraRef(auraRef);
          writeStoredSession(pin, 'aura_fee', null);
          playUnlockSuccess();
          setLayawaySubStep((prev) => (prev === 1 ? 2 : prev));
        }
      }

      // Pago 2: solo cuenta si su propia sesión está pagada Y el Pago 1 está verificado
      if (aura?.isPaid && store?.isPaid && !storeAppliedRef.current) {
        storeAppliedRef.current = true;
        const storeRef: string =
          store.bankReferenceId || `SPIDI-${String(store.sessionId).slice(-6).toUpperCase()}`;
        const mode: StorePaymentMode =
          store.amountUsd && Math.abs(Number(store.amountUsd) - storeFullUSD) < 0.02 ? 'full_95' : 'deposit_30';

        setSpidiStorePaid(true);
        setSpidiStoreBankRef(storeRef);
        setPagoMovilRef(storeRef);
        setStoreMode(mode);
        setLayawaySubStep(2);
        writeStoredSession(pin, 'store_payment', null);

        const base = activeResRef.current;
        if (base) {
          const confirmedRes: Reservation = {
            ...base,
            pin,
            pin_code: pin,
            status: 'confirmed',
            payment_method: 'pago_movil',
            payment_type: 'apartado_7d',
            payment_reference: storeRef,
            unlock_fee_usd: auraUnlockFeeUSD,
            aura_fee_status: 'paid',
            aura_fee_reference: auraRef,
            spidi_status: 'paid',
            spidi_bank_reference: auraRef,
            initial_deposit: Number(store.amountUsd) || undefined,
            store_pay_balance_usd:
              mode === 'full_95'
                ? 0
                : Math.max(0, Number((auraPrice - auraUnlockFeeUSD - (Number(store.amountUsd) || 0)).toFixed(2))),
            expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
            current_step: 'OPTION_B_CONFIRMED',
          };
          setActiveRes(confirmedRes);
          setActiveReservation(confirmedRes);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('aura_reservation_updated'));
          }
        }
        setGeneratedPin(pin);
        playUnlockSuccess();
        setStep('OPTION_B_CONFIRMED');
      }
    } catch {
      // Error de red transitorio: el próximo ciclo de sondeo reintenta
    } finally {
      syncingRef.current = false;
    }
  };

  // Los listeners externos siempre invocan la versión más reciente
  const syncRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    syncRef.current = syncPaymentState;
  });

  const handleCheckSpidiStatusManual = async () => {
    setSpidiLoading(true);
    await syncPaymentState();
    setSpidiLoading(false);
    if (!auraAppliedRef.current) {
      toast.info('Pago aún no detectado. Espera unos segundos y comprueba de nuevo.');
    }
  };

  const handleCheckSpidiStoreStatusManual = async () => {
    setSpidiStoreLoading(true);
    await syncPaymentState();
    setSpidiStoreLoading(false);
    if (!storeAppliedRef.current) {
      toast.info('Pago a la tienda aún no detectado. Espera unos segundos y comprueba de nuevo.');
    }
  };

  // Auto-avanzar al Pago 2 cuando el Pago 1 es aprobado
  useEffect(() => {
    if (spidiPaid && layawaySubStep === 1) {
      const timer = setTimeout(() => setLayawaySubStep(2), 1500);
      return () => clearTimeout(timer);
    }
  }, [spidiPaid, layawaySubStep]);

  // Restauración y escucha: al abrir el apartado y al volver de la pestaña de SPIDI
  // (foco, visibilidad, storage, broadcast), por Realtime y con sondeo de respaldo.
  useEffect(() => {
    if ((step !== 'OPTION_B_LAYAWAY' && step !== 'WAITING_VERIFICATION') || !currentPinForSync) return;
    const pin = currentPinForSync;

    syncRef.current();

    const trigger = () => { syncRef.current(); };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') trigger();
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'aura_last_paid_session' && e.newValue) trigger();
    };

    let broadcastChan: BroadcastChannel | null = null;
    try {
      broadcastChan = new BroadcastChannel('aura_payment_channel');
      broadcastChan.onmessage = (event) => {
        if (event?.data?.type === 'PAYMENT_COMPLETED') trigger();
      };
    } catch {}

    window.addEventListener('focus', trigger);
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibility);

    const watcher = supabase
      .channel(`spidi_sync_${pin}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'spidi_transactions' },
        (payload: any) => {
          if (payload?.new?.reservation_pin === pin) trigger();
        }
      )
      .subscribe();

    const waiting = Boolean((spidiSession && !spidiPaid) || (spidiStoreSession && !spidiStorePaid));
    const pollInterval = waiting ? setInterval(trigger, 3000) : null;

    return () => {
      if (broadcastChan) {
        try { broadcastChan.close(); } catch {}
      }
      window.removeEventListener('focus', trigger);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibility);
      supabase.removeChannel(watcher);
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [step, currentPinForSync, spidiSession, spidiStoreSession, spidiPaid, spidiStorePaid]);

  // ==============================================================================
  // PASO 4A: ELECCIÓN CLIENTE -> OPCIÓN A (IR HOY MISMO - TICKET QR GRATIS 3 HORAS)
  // ==============================================================================
  const handleSelectOptionA = async () => {
    playTap();
    resetPaymentStates();
    if (!activeRes) return;

    // Generar PIN oficial de retiro en este momento (no antes)
    const officialPin = activeRes.pin_code && activeRes.pin_code.length === 4
      ? activeRes.pin_code
      : Math.floor(1000 + Math.random() * 9000).toString();

    setGeneratedPin(officialPin);

    const updatedRes: Reservation = {
      ...activeRes,
      pin: officialPin,
      pin_code: officialPin,
      status: 'confirmed',
      payment_method: 'en_tienda',
      payment_type: 'reserva_3h',
      unlock_fee_usd: 0,
      store_pay_balance_usd: auraPrice,
      current_step: 'OPTION_A_TICKET',
    };

    setActiveRes(updatedRes);
    setActiveReservation(updatedRes);
    setStep('OPTION_A_TICKET');
    playUnlockSuccess();
    onSuccessUnlock();

    // Actualizar en Supabase de forma segura con columnas nativas garantizadas
    const resId = activeRes.id;
    const isValidUUID = Boolean(resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId));

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura_reservation_updated'));
    }

    try {
      const uid = currentUserId || activeRes.user_id || undefined;
      const fullUpdate: Record<string, any> = {
        status: 'confirmed',
        pin_code: officialPin,
        unlock_fee_usd: 0,
        store_pay_balance_usd: auraPrice,
        payment_method: 'en_tienda',
        payment_type: 'reserva_3h',
        current_step: 'OPTION_A_TICKET',
      };
      if (uid) fullUpdate.user_id = uid;

      const query = isValidUUID
        ? supabase.from('reservations').update(fullUpdate).eq('id', resId)
        : supabase.from('reservations').update(fullUpdate).eq('pin_code', officialPin);

      const { error: gErr } = await query;

      if (gErr) {
        console.warn('Fallback a actualizacion core de status confirmed:', gErr.message);
        const coreUpdate: Record<string, any> = {
          status: 'confirmed',
          pin_code: officialPin,
          unlock_fee_usd: 0,
          store_pay_balance_usd: auraPrice,
        };
        if (uid) coreUpdate.user_id = uid;
        if (isValidUUID) {
          await supabase.from('reservations').update(coreUpdate).eq('id', resId);
        } else {
          await supabase.from('reservations').update(coreUpdate).eq('pin_code', officialPin);
        }
      }
    } catch (err) {
      console.error('Error actualizando Supabase en handleSelectOptionA:', err);
      try {
        const coreUpdate = { status: 'confirmed', pin_code: officialPin };
        if (isValidUUID) await supabase.from('reservations').update(coreUpdate).eq('id', resId);
      } catch {}
    }
  };

  // Cancelar orden o apartado en cualquier punto del flujo
  const handleCancelOrder = async () => {
    if (!activeRes) {
      handleClose();
      return;
    }

    const isStep1Paid =
      spidiPaid ||
      activeRes.aura_fee_status === 'paid' ||
      activeRes.spidi_status === 'paid' ||
      Boolean(activeRes.aura_fee_reference && activeRes.aura_fee_reference !== 'Pendiente');

    const promptMessage = isStep1Paid
      ? `¿Deseas cancelar este apartado? La tarifa de desbloqueo pagada ($${auraUnlockFeeUSD.toFixed(2)} USD) se acreditará de inmediato a tu Billetera Aura.`
      : '¿Deseas cancelar esta solicitud? El producto será liberado para la tienda.';

    if (!(await confirm({ title: 'Cancelar apartado', message: promptMessage, confirmText: 'Cancelar apartado', danger: true }))) return;

    setIsSubmitting(true);
    playTap();

    try {
      const resId = activeRes.id;
      const targetPin = activeRes.pin_code || activeRes.pin;
      const isValidUUID = Boolean(resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId));

      if (isStep1Paid) {
        const feeToRefund = activeRes.unlock_fee_usd || auraUnlockFeeUSD || Number((auraPrice * 0.05).toFixed(2));
        let userId = currentUserId || activeRes.user_id;
        if (!userId) {
          const { data: { user } } = await supabase.auth.getUser();
          userId = user?.id;
        }

        if (userId) {
          const { data: prof } = await supabase.from('profiles').select('wallet_credit_usd').eq('id', userId).maybeSingle();
          const currentCredit = Number(prof?.wallet_credit_usd || 0);
          const newCredit = Number((currentCredit + feeToRefund).toFixed(2));

          await supabase.from('profiles').update({ wallet_credit_usd: newCredit }).eq('id', userId);
          setUserWalletCredit(newCredit);
        }

        const fullUpdate = {
          status: 'cancelled',
          aura_fee_status: 'refunded_to_wallet',
        };

        const query = isValidUUID
          ? supabase.from('reservations').update(fullUpdate).eq('id', resId)
          : supabase.from('reservations').update(fullUpdate).eq('pin_code', targetPin);

        const { error: cancelErr } = await query;
        if (cancelErr) {
          const coreUpdate = {
            status: 'cancelled',
          };
          if (isValidUUID) await supabase.from('reservations').update(coreUpdate).eq('id', resId);
          if (targetPin) await supabase.from('reservations').update(coreUpdate).eq('pin_code', targetPin);
        } else if (isValidUUID && targetPin) {
          await supabase.from('reservations').update({ status: 'cancelled' }).eq('pin_code', targetPin);
        }

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('aura_wallet_updated'));
          window.dispatchEvent(new CustomEvent('aura_trust_score_updated'));
        }

        toast.success(`Apartado cancelado. ${feeToRefund.toFixed(2)} acreditados a tu Billetera.`);
      } else {
        const fullUpdate = {
          status: 'cancelled',
        };

        const query = isValidUUID
          ? supabase.from('reservations').update(fullUpdate).eq('id', resId)
          : supabase.from('reservations').update(fullUpdate).eq('pin_code', targetPin);

        const { error: cancelErr } = await query;
        if (cancelErr) {
          const coreUpdate = { status: 'cancelled' };
          if (isValidUUID) await supabase.from('reservations').update(coreUpdate).eq('id', resId);
          if (targetPin) await supabase.from('reservations').update(coreUpdate).eq('pin_code', targetPin);
        } else if (isValidUUID && targetPin) {
          await supabase.from('reservations').update(fullUpdate).eq('pin_code', targetPin);
        }

        toast.info('Solicitud cancelada. Producto liberado.');
      }
    } catch (err: any) {
      console.warn('Error cancelando reserva:', err);
    } finally {
      setIsSubmitting(false);
      clearActiveReservation(activeRes.id || activeRes.pin_code || activeRes.pin);
      handleClose();
    }
  };

  // ==============================================================================
  // PASO 4B: ELECCIÓN CLIENTE -> OPCIÓN B (APARTADO DIGITAL 7 DÍAS - PASO 1 Y 2)
  // ==============================================================================
  const handleSelectOptionB = async () => {
    playTap();
    resetPaymentStates();
    if (activeRes) {
      const updatedRes: Reservation = {
        ...activeRes,
        payment_type: 'apartado_7d',
        current_step: 'OPTION_B_LAYAWAY',
        payment_reference: undefined,
        aura_fee_reference: undefined,
        aura_fee_status: 'pending',
        spidi_status: undefined,
      };
      setActiveRes(updatedRes);
      setActiveReservation(updatedRes);
    }
    setLayawaySubStep(1);
    setStep('OPTION_B_LAYAWAY');
  };

  const handleConfirmApartadoPagoMovil = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product || !activeRes) return;
    if (!pagoMovilRef.trim() && !spidiStorePaid) {
      toast.info('Completa el pago con SPIDI o ingresa la referencia.');
      return;
    }
    if (!spidiPaid && !payAuraWithWallet && !pagoMovilAuraRef.trim()) {
      toast.info('Completa el arancel de desbloqueo.');
      return;
    }

    playTap();

    const finalStoreRef = pagoMovilRef.trim() || spidiStoreBankRef || 'SPIDI-CONFIRMADO';

    // Generar PIN oficial de retiro en este momento (no antes)
    const officialPin = activeRes.pin_code && activeRes.pin_code.length === 4
      ? activeRes.pin_code
      : Math.floor(1000 + Math.random() * 9000).toString();

    setGeneratedPin(officialPin);

    const updatedRes: Reservation = {
      ...activeRes,
      pin: officialPin,
      pin_code: officialPin,
      status: 'confirmed',
      payment_method: 'pago_movil',
      payment_type: 'apartado_7d',
      payment_reference: finalStoreRef,
      unlock_fee_usd: auraUnlockFeeUSD,
      aura_fee_reference: pagoMovilAuraRef.trim() || (payAuraWithWallet ? 'BILLETERA' : ''),
      aura_fee_status: spidiPaid || payAuraWithWallet ? 'paid' : 'pending',
      spidi_session_id: spidiSession?.sessionId || undefined,
      spidi_status: spidiPaid ? 'paid' : undefined,
      spidi_bank_reference: spidiBankRef || undefined,
      initial_deposit: storeAmountUSD,
      store_pay_balance_usd: storeBalanceUSD,
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      current_step: 'OPTION_B_CONFIRMED',
    };

    setActiveRes(updatedRes);
    setActiveReservation(updatedRes);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura_reservation_updated'));
    }
    playUnlockSuccess();
    setStep('OPTION_B_CONFIRMED');

    // Descontar saldo de billetera si aplica
    if (payAuraWithWallet && currentUserId && userWalletCredit >= auraUnlockFeeUSD) {
      try {
        const newCredit = Number((userWalletCredit - auraUnlockFeeUSD).toFixed(2));
        await supabase.from('profiles').update({ wallet_credit_usd: newCredit }).eq('id', currentUserId);
        setUserWalletCredit(newCredit);
      } catch {}
    }

    // Actualizar en Supabase de forma segura con columnas nativas garantizadas
    try {
      const resId = activeRes.id;
      const targetPin = activeRes.pin_code || activeRes.pin || officialPin;
      const isValidUUID = Boolean(resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId));

      const expiresAt7d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const uid = currentUserId || activeRes.user_id || undefined;
      const extendedUpdate: Record<string, any> = {
        status: 'confirmed',
        pin_code: officialPin,
        customer_phone: `${customerPhone.trim()} [REF: #${finalStoreRef}]`,
        unlock_fee_usd: auraUnlockFeeUSD,
        store_pay_balance_usd: storeBalanceUSD,
        payment_method: 'pago_movil',
        payment_type: 'apartado_7d',
        payment_reference: finalStoreRef,
        initial_deposit: storeAmountUSD,
        aura_fee_reference: pagoMovilAuraRef.trim() || (payAuraWithWallet ? 'BILLETERA' : null),
        aura_fee_status: spidiPaid || payAuraWithWallet ? 'paid' : 'pending',
        current_step: 'OPTION_B_CONFIRMED',
        expires_at: expiresAt7d,
      };
      if (uid) extendedUpdate.user_id = uid;

      const guaranteedUpdate: Record<string, any> = {
        status: 'confirmed',
        pin_code: officialPin,
        customer_phone: `${customerPhone.trim()} [REF: #${finalStoreRef}]`,
        unlock_fee_usd: auraUnlockFeeUSD,
        store_pay_balance_usd: storeBalanceUSD,
        expires_at: expiresAt7d,
      };
      if (uid) guaranteedUpdate.user_id = uid;

      if (isValidUUID) {
        const { error: eErr } = await supabase.from('reservations').update(extendedUpdate).eq('id', resId);
        if (eErr) {
          const { error: gErr } = await supabase.from('reservations').update(guaranteedUpdate).eq('id', resId);
          if (gErr) {
            console.warn('Fallback a actualizacion minima por id en handleConfirmApartadoPagoMovil:', gErr.message);
            await supabase.from('reservations').update({ status: 'confirmed', pin_code: officialPin }).eq('id', resId);
          }
        }
      }

      const pinsToTry = Array.from(new Set([targetPin, officialPin, activeRes.pin_code, activeRes.pin].filter(Boolean).map(String)));
      for (const p of pinsToTry) {
        try {
          const { error: pErr } = await supabase.from('reservations').update(guaranteedUpdate).eq('pin_code', p);
          if (pErr) {
            await supabase.from('reservations').update({ status: 'confirmed', pin_code: officialPin }).eq('pin_code', p);
          }
        } catch {}
      }
    } catch (err) {
      console.warn('Error actualizando reserva en Supabase:', err);
    }

    // Enviar mensaje directo por WhatsApp a la tienda (Solo información de la tienda, privacidad estricta Aura)
    try {
      const waText = encodeURIComponent(
        `Hola ${storeName}, acabo de realizar el apartado digital para "${product.name}" (${selectedVariant}).\n` +
        `Código de Boleto: #${officialPin}\n` +
        `Referencia de pago: ${finalStoreRef} (Bs. ${storeAmountVES.toLocaleString('es-VE')} / $${storeAmountUSD} USD).\n` +
        `Saldo restante a pagar al retirar en depósito: $${storeBalanceUSD} USD (Válido por 7 días).`
      );
      window.open(`https://wa.me/${storePhoneRaw.startsWith('58') ? storePhoneRaw : `58${storePhoneRaw}`}?text=${waText}`, '_blank');
    } catch {}
  };

  // Copiar datos de Pago Móvil de Aura (5% Desbloqueo)
  const handleCopyAuraBankData = () => {
    playTap();
    const text = `Pago Móvil Desbloqueo Aura:\nBanco: 0102 Banco de Venezuela\nTeléfono: 04140857379\nRIF: J-50348291-0\nMonto Desbloqueo (5%): Bs. ${auraUnlockFeeVES.toLocaleString('es-VE')} ($${auraUnlockFeeUSD} USD)`;
    navigator.clipboard.writeText(text);
    setCopiedAuraBankData(true);
    setTimeout(() => setCopiedAuraBankData(false), 2500);
  };

  // Copiar datos de Pago Móvil de la tienda
  const handleCopyBankData = () => {
    playTap();
    const text = `Pago Móvil ${storeName}:\nBanco: 0102 Banco de Venezuela\nTeléfono: ${storePhoneClean}\nRIF: J-40812345-0\nMonto: Bs. ${storeAmountVES.toLocaleString('es-VE')} ($${storeAmountUSD} USD)`;
    navigator.clipboard.writeText(text);
    setCopiedBankData(true);
    setTimeout(() => setCopiedBankData(false), 2500);
  };

  return typeof document !== 'undefined' ? createPortal((
    <AnimatePresence>
      {product && (
        <div className="aura-sheet-wrap">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="aura-sheet-backdrop"
          />

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="aura-sheet"
          >
            <button
              type="button"
              aria-label="Cerrar"
              onClick={handleClose}
              className="aura-sheet__close"
            >
              <X size={16} />
            </button>

            {step === 'SELECTION' && (
              <StepSelection
                product={product}
                storeName={storeName}
                storeZone={storeZone}
                variantOptions={variantOptions}
                variantLabel={variantGroup?.label}
                selectedVariant={selectedVariant}
                onSelectVariant={setSelectedVariant}
                regularPrice={regularPrice}
                auraPrice={auraPrice}
                totalVES={totalVES}
                isUserBlocked={isUserBlocked}
                userBlockReason={userBlockReason}
                currentUserId={currentUserId}
                authLoading={authLoading}
                isSubmitting={isSubmitting}
                onClose={handleClose}
                onRequestAvailability={handleRequestAvailability}
                playTap={playTap}
              />
            )}

            {step === 'WAITING_VERIFICATION' && (
              <StepWaiting
                storeName={storeName}
                isSubmitting={isSubmitting}
                onCancelOrder={handleCancelOrder}
              />
            )}

            {step === 'STOCK_CONFIRMED' && (
              <StepStockConfirmed
                storeName={storeName}
                stockConfirmationType={stockConfirmationType}
                selectedModality={selectedModality}
                auraPrice={auraPrice}
                auraUnlockFeeUSD={auraUnlockFeeUSD}
                deposit30USD={deposit30USD}
                isSubmitting={isSubmitting}
                onSelectOptionA={handleSelectOptionA}
                onSelectOptionB={handleSelectOptionB}
                onCancelOrder={handleCancelOrder}
              />
            )}

            {step === 'OPTION_A_TICKET' && (
              <StepOptionATicket
                storeName={storeName}
                generatedPin={generatedPin}
                timeLeft={timeLeft}
                auraPrice={auraPrice}
                totalVES={totalVES}
                onClose={handleClose}
              />
            )}

            {step === 'OPTION_B_LAYAWAY' && (
              <StepLayawayPayment
                storeName={storeName}
                storePhoneClean={storePhoneClean}
                layawaySubStep={layawaySubStep}
                setLayawaySubStep={setLayawaySubStep}
                onBackToOptions={() => setStep('STOCK_CONFIRMED')}
                auraUnlockFeeUSD={auraUnlockFeeUSD}
                auraUnlockFeeVES={auraUnlockFeeVES}
                deposit30USD={deposit30USD}
                storeFullUSD={storeFullUSD}
                storeAmountUSD={storeAmountUSD}
                storeAmountVES={storeAmountVES}
                storeMode={storeMode}
                setStoreMode={setStoreMode}
                spidiLoading={spidiLoading}
                spidiSession={spidiSession}
                spidiPaid={spidiPaid}
                spidiBankRef={spidiBankRef}
                showManualAuraPay={showManualAuraPay}
                setShowManualAuraPay={setShowManualAuraPay}
                pagoMovilAuraRef={pagoMovilAuraRef}
                setPagoMovilAuraRef={setPagoMovilAuraRef}
                copiedAuraBankData={copiedAuraBankData}
                onCopyAuraBankData={handleCopyAuraBankData}
                payAuraWithWallet={payAuraWithWallet}
                setPayAuraWithWallet={setPayAuraWithWallet}
                userWalletCredit={userWalletCredit}
                onCreateSpidiPayment={handleCreateSpidiPayment}
                onCheckSpidiStatusManual={handleCheckSpidiStatusManual}
                spidiStoreLoading={spidiStoreLoading}
                spidiStoreSession={spidiStoreSession}
                spidiStorePaid={spidiStorePaid}
                spidiStoreBankRef={spidiStoreBankRef}
                showManualStorePay={showManualStorePay}
                setShowManualStorePay={setShowManualStorePay}
                pagoMovilRef={pagoMovilRef}
                setPagoMovilRef={setPagoMovilRef}
                copiedBankData={copiedBankData}
                onCopyBankData={handleCopyBankData}
                onCreateSpidiStorePayment={handleCreateSpidiStorePayment}
                onCheckSpidiStoreStatusManual={handleCheckSpidiStoreStatusManual}
                onConfirmApartado={handleConfirmApartadoPagoMovil}
                onCancelOrder={handleCancelOrder}
                isSubmitting={isSubmitting}
                isAuraFeePaidInRes={activeRes?.aura_fee_status === 'paid'}
                playTap={playTap}
              />
            )}

            {step === 'PURCHASE_COMPLETED' && (
              <StepPurchaseCompleted
                product={product}
                storeName={storeName}
                generatedPin={generatedPin}
                activeRes={activeRes}
                onClose={handleClose}
              />
            )}

            {step === 'OPTION_B_CONFIRMED' && (
              <StepOptionBConfirmed
                product={product}
                storeName={storeName}
                generatedPin={generatedPin}
                auraUnlockFeeUSD={auraUnlockFeeUSD}
                storeMode={storeMode}
                storeAmountUSD={storeAmountUSD}
                storeAmountVES={storeAmountVES}
                pagoMovilRef={pagoMovilRef}
                storeBalanceUSD={storeBalanceUSD}
                storeBalanceVES={storeBalanceVES}
                selectedVariant={selectedVariant}
                storePhoneRaw={storePhoneRaw}
                onSuccessUnlock={onSuccessUnlock}
                onClose={handleClose}
                playTap={playTap}
              />
            )}

            {step === 'OUT_OF_STOCK' && (
              <StepOutOfStock
                product={product}
                store={store}
                storeName={storeName}
                currentUserId={currentUserId}
                customerName={customerName}
                customerPhone={customerPhone}
                selectedVariant={selectedVariant}
                auraPrice={auraPrice}
                isSubmitting={isSubmitting}
                setIsSubmitting={setIsSubmitting}
                onClose={handleClose}
                playTap={playTap}
              />
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  ), document.body) : null;
}
