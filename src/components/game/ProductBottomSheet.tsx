'use client';
import { recordProductReserve } from '@/lib/tasteEngine';
import { storeAcceptsCashea } from '@/lib/currency';
import { getAuthHeaders } from '@/lib/clientAuth';
import { createPortal } from 'react-dom';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Product, Store, Reservation, ReservationStatus } from '@/types';
import { useGameSound } from '@/hooks/useGameSound';
import { useReservations, recordCompletedPurchase } from '@/store/useReservations';
import { supabase } from '@/lib/supabase';
import { X } from 'lucide-react';
import {
  DEFAULT_EFFECTIVE_PRICING,
  computeSplitBreakdownWithConfig,
  type EffectivePricing,
} from '@/lib/pricingConfig';
import { motion, AnimatePresence } from 'framer-motion';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import './sheet/ProductBottomSheet.css';
import StepSelection from './sheet/StepSelection';
import StepWaiting from './sheet/StepWaiting';
import StepStockConfirmed from './sheet/StepStockConfirmed';
import StepLayawayPayment, { type LayawayPhaseSession } from './sheet/StepLayawayPayment';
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
  initialVariant?: string;
}

function computeRemainingHMS(expiresAt?: string | null): {
  hours: number;
  minutes: number;
  seconds: number;
} {
  if (!expiresAt) return { hours: 3, minutes: 0, seconds: 0 };
  const diffSec = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  const hours = Math.floor(diffSec / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  return { hours, minutes, seconds };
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

type SplitMode = 'deposit_35' | 'full_100';

const SESSION_TTL_MS = 20 * 60 * 1000;
const splitSessionKey = (pin: string, mode: SplitMode) => `aura_spidi_split_${pin}_${mode}`;

function writeSplitSession(pin: string, mode: SplitMode, session: LayawayPhaseSession | null) {
  try {
    if (session) localStorage.setItem(splitSessionKey(pin, mode), JSON.stringify(session));
    else localStorage.removeItem(splitSessionKey(pin, mode));
  } catch {}
}

function readSplitSession(pin: string, mode: SplitMode): LayawayPhaseSession | null {
  try {
    const raw = localStorage.getItem(splitSessionKey(pin, mode));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LayawayPhaseSession;
    if (!parsed?.sessionId || Date.now() - (parsed.createdAt || 0) > SESSION_TTL_MS) {
      localStorage.removeItem(splitSessionKey(pin, mode));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

let cachedClientPricing: EffectivePricing | null = null;
let cachedClientPricingAt = 0;

function computeSplitPreview(
  basePriceUsd: number,
  mode: SplitMode,
  pricing: EffectivePricing
) {
  const b = computeSplitBreakdownWithConfig(basePriceUsd, mode, pricing);
  return {
    payNowUSD: b.totalUsd,
    storeAmountUSD: b.storeAmountUsd,
    auraFeeUSD: b.auraFeeUsd,
    remainingBalanceUSD: b.remainingBalanceUsd,
  };
}

export default function ProductBottomSheet({
  product,
  onClose,
  onSuccessUnlock,
  stores = [],
  tasa = 500,
  initialVariant,
}: Props) {
  const { toast, confirm } = useFeedback();
  const { playTap, playUnlockSuccess, playDustSnap } = useGameSound();
  const { activeReservation, setActiveReservation, clearActiveReservation } = useReservations();

  const [step, setStep] = useState<SheetStep>('SELECTION');
  const [selectedModality, setSelectedModality] = useState<'option_a' | 'option_b'>('option_a');
  const [stockConfirmationType, setStockConfirmationType] = useState<'green' | 'yellow'>('green');
  const [isUserBlocked, setIsUserBlocked] = useState<boolean>(false);
  const [userBlockReason, setUserBlockReason] = useState<string>('');

  const [selectedVariant, setSelectedVariant] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');

  const [activeRes, setActiveRes] = useState<Reservation | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [generatedPin, setGeneratedPin] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Estado único de pago Split SPIDI
  const [splitMode, setSplitMode] = useState<SplitMode>('deposit_35');
  const [spidiLoading, setSpidiLoading] = useState<boolean>(false);
  const [spidiSession, setSpidiSession] = useState<LayawayPhaseSession | null>(null);
  const [spidiPaid, setSpidiPaid] = useState<boolean>(false);
  const [spidiBankRef, setSpidiBankRef] = useState<string>('');
  const [spidiTransactionUrl, setSpidiTransactionUrl] = useState<string>('');
  const [paidAmountOverride, setPaidAmountOverride] = useState<number | null>(null);
  const [remainingBalanceOverride, setRemainingBalanceOverride] = useState<number | null>(null);
  const [userWalletCredit, setUserWalletCredit] = useState<number>(0);
  const [useWallet, setUseWallet] = useState<boolean>(false);

  useEffect(() => {
    const refreshWallet = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data: p } = await supabase
          .from('profiles')
          .select('wallet_credit_usd')
          .eq('id', user.id)
          .maybeSingle();
        if (p && p.wallet_credit_usd !== undefined && p.wallet_credit_usd !== null) {
          const val = Number(p.wallet_credit_usd) || 0;
          setUserWalletCredit(val);
          if (val > 0) setUseWallet(true);
        }
      } catch {}
    };
    window.addEventListener('aura_wallet_updated', refreshWallet);
    return () => window.removeEventListener('aura_wallet_updated', refreshWallet);
  }, []);
  const [effectivePricing, setEffectivePricing] = useState<EffectivePricing>(
    () => cachedClientPricing || DEFAULT_EFFECTIVE_PRICING
  );

  useEffect(() => {
    if (!product) return;
    if (cachedClientPricing && Date.now() - cachedClientPricingAt < 60_000) {
      setEffectivePricing(cachedClientPricing);
      return;
    }
    let mounted = true;
    fetch('/api/settings/pricing', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (mounted && data?.effective) {
          cachedClientPricing = data.effective;
          cachedClientPricingAt = Date.now();
          setEffectivePricing(data.effective);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [product]);

  const pinRef = useRef<string>('');
  const activeResRef = useRef<Reservation | null>(null);
  const syncingRef = useRef<boolean>(false);
  const splitAppliedRef = useRef<boolean>(false);

  const [timeLeft, setTimeLeft] = useState({ hours: 3, minutes: 0, seconds: 0 });

  const resetPaymentStates = useCallback(() => {
    splitAppliedRef.current = false;
    setSplitMode('deposit_35');
    setSpidiLoading(false);
    setSpidiSession(null);
    setSpidiPaid(false);
    setSpidiBankRef('');
    setSpidiTransactionUrl('');
    setPaidAmountOverride(null);
    setRemainingBalanceOverride(null);
  }, []);

  // Cálculos de precio
  const auraPrice = Number(product?.aura_price_usd || product?.price || 10);
  const regularPrice = Number(product?.regular_price_usd || product?.price || auraPrice);
  const effectiveTasa = tasa || 500;
  const totalVES = Math.round(auraPrice * effectiveTasa);

  const depositPreview = computeSplitPreview(auraPrice, 'deposit_35', effectivePricing);
  const fullPreview = computeSplitPreview(auraPrice, 'full_100', effectivePricing);
  const activePreview = computeSplitPreview(auraPrice, splitMode, effectivePricing);

  const maxWalletDiscountCents = Math.max(0, Math.round(activePreview.auraFeeUSD * 100) - 10);
  const walletDiscountUSD =
    useWallet && userWalletCredit > 0
      ? Number(
          (
            Math.min(Math.round(userWalletCredit * 100), maxWalletDiscountCents) / 100
          ).toFixed(2)
        )
      : 0;
  const previewPayNowAfterWallet = Number(
    Math.max(0.5, activePreview.payNowUSD - walletDiscountUSD).toFixed(2)
  );
  const payNowUSD = paidAmountOverride ?? previewPayNowAfterWallet;
  const payNowVES = Math.round(payNowUSD * effectiveTasa);
  const remainingBalanceUSD =
    splitMode === 'full_100'
      ? 0
      : remainingBalanceOverride ?? activePreview.remainingBalanceUSD;
  const remainingBalanceVES = Math.round(remainingBalanceUSD * effectiveTasa);

  // Tienda asociada
  const store = product
    ? stores.find((s) => s.id === product.storeId || s.id === product.store_id)
    : undefined;
  const storeName = store?.name || 'Tienda Oficial Aura';
  const storeZone = store?.zone || 'Cumaná, Sucre';
  const storePhoneRaw = (store?.owner_whatsapp || store?.whatsapp || '')
    .toString()
    .replace(/[^0-9]/g, '');

  // Variantes
  const variantGroup = product?.variants?.[0];
  const variantOptions =
    variantGroup?.options ||
    (product?.sizes && product.sizes.length > 0 ? product.sizes : []);

  // Inicializar al abrir un producto nuevo o restaurar reserva existente (sin re-disparar al avanzar pasos)
  const initializedProductIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!product) {
      initializedProductIdRef.current = null;
      setStep('SELECTION');
      setActiveRes(null);
      setGeneratedPin('');
      setIsUserBlocked(false);
      setUserBlockReason('');
      resetPaymentStates();
      return;
    }

    const productKey = `${product.id}:${initialVariant || ''}`;
    if (initializedProductIdRef.current === productKey) {
      return;
    }
    initializedProductIdRef.current = productKey;

    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('payment_status')) {
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('payment_status');
        cleanUrl.searchParams.delete('phase');
        cleanUrl.searchParams.delete('pin');
        cleanUrl.searchParams.delete('session_id');
        cleanUrl.searchParams.delete('reservationId');
        window.history.replaceState({}, '', cleanUrl.pathname + (cleanUrl.search || ''));
      } catch {}
    }

    const firstGroup = product.variants?.[0];
    const availableOptions = firstGroup?.options || product.sizes || [];
    if (initialVariant && availableOptions.includes(initialVariant)) {
      setSelectedVariant(initialVariant);
    } else {
      setSelectedVariant(availableOptions.length > 0 ? availableOptions[0] : 'Estándar');
    }

    if (typeof window !== 'undefined') {
      const savedName = localStorage.getItem('aura_customer_name') || '';
      const savedPhone = localStorage.getItem('aura_customer_phone') || '';
      if (savedName) setCustomerName(savedName);
      if (savedPhone) setCustomerPhone(savedPhone);
    }

    const state = useReservations.getState();
    const candidates = [
      ...(Array.isArray(state.activeReservations) ? state.activeReservations : []),
      ...(state.activeReservation ? [state.activeReservation] : []),
    ];
    const currentStoreRes =
      candidates.find(
        (r) =>
          r &&
          (r.product_id === product.id || r.product_name === product.name) &&
          (!store?.id || !r.store_id || r.store_id === store.id)
      ) || null;
    if (currentStoreRes) {
      setActiveRes(currentStoreRes);
      const resPin = currentStoreRes.pin_code || currentStoreRes.pin || '';
      if (resPin) setGeneratedPin(resPin);
      if (currentStoreRes.selected_size) setSelectedVariant(currentStoreRes.selected_size);

      const curSt = String(currentStoreRes.status || '');
      const isPendingSemaphore =
        curSt === 'pending' || curSt === 'pendiente' || curSt === 'PENDING_STOCK_CHECK';

      const isPaidSplitOrApartado =
        currentStoreRes.spidi_split_status === 'paid' ||
        currentStoreRes.spidi_split_status === 'accredited' ||
        currentStoreRes.spidi_store_status === 'paid' ||
        currentStoreRes.spidi_store_status === 'accredited' ||
        Boolean(currentStoreRes.payment_reference) ||
        currentStoreRes.current_step === 'OPTION_B_CONFIRMED';

      const isApartadoFlow =
        currentStoreRes.payment_type === 'apartado_7d' ||
        currentStoreRes.payment_type === 'apartado_15d' ||
        currentStoreRes.current_step === 'OPTION_B_LAYAWAY';

      if (isPendingSemaphore) {
        setStep('WAITING_VERIFICATION');
      } else if (isPaidSplitOrApartado) {
        const paidFull =
          currentStoreRes.store_payment_mode === 'full_100' ||
          currentStoreRes.store_payment_mode === 'full_95' ||
          Number(currentStoreRes.store_pay_balance_usd ?? 1) <= 0.01;
        setSplitMode(paidFull ? 'full_100' : 'deposit_35');
        setSpidiPaid(true);
        setSpidiBankRef(
          currentStoreRes.payment_reference ||
            currentStoreRes.spidi_bank_reference ||
            ''
        );
        setSpidiTransactionUrl(currentStoreRes.spidi_transaction_url || '');
        if (currentStoreRes.initial_deposit) {
          setPaidAmountOverride(Number(currentStoreRes.initial_deposit));
        }
        if (currentStoreRes.store_pay_balance_usd !== undefined && currentStoreRes.store_pay_balance_usd !== null) {
          setRemainingBalanceOverride(Number(currentStoreRes.store_pay_balance_usd));
        }
        setStep('OPTION_B_CONFIRMED');
      } else if (isApartadoFlow) {
        const restoredMode: SplitMode =
          currentStoreRes.store_payment_mode === 'full_100' ||
          currentStoreRes.store_payment_mode === 'full_95'
            ? 'full_100'
            : 'deposit_35';
        setSplitMode(restoredMode);
        setStep('OPTION_B_LAYAWAY');
      } else if (
        curSt === 'confirmed' ||
        curSt === 'confirmada' ||
        curSt === 'QR_ACTIVE' ||
        currentStoreRes.current_step === 'OPTION_A_TICKET'
      ) {
        setTimeLeft(computeRemainingHMS(currentStoreRes.expires_at));
        setStep('OPTION_A_TICKET');
      } else if (curSt === 'STOCK_VERIFIED' || curSt === 'ultimo_par') {
        setStockConfirmationType(curSt === 'ultimo_par' ? 'yellow' : 'green');
        setStep('STOCK_CONFIRMED');
      } else {
        setStep('STOCK_CONFIRMED');
      }
    } else {
      setStep('SELECTION');
      setActiveRes(null);
      resetPaymentStates();
    }

    const loadAuthUser = async () => {
      try {
        setAuthLoading(true);
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          setCurrentUserId(user.id);
          const { data: prof, error: profErr } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', user.id)
            .maybeSingle();

          if (profErr) {
            console.warn('[ProductBottomSheet] Error cargando perfil/billetera:', profErr.message);
          }

          const name =
            prof?.full_name ||
            user.user_metadata?.full_name ||
            user.user_metadata?.name ||
            user.email?.split('@')[0] ||
            'Cliente Aura';
          setCustomerName(name);
          setCustomerPhone(prof?.phone || user.phone || user.user_metadata?.phone || '');

          const creditVal = Number(prof?.wallet_credit_usd || 0);
          setUserWalletCredit(creditVal);
          setUseWallet(creditVal > 0);

          if (prof?.is_blocked) {
            setIsUserBlocked(true);
            setUserBlockReason(
              prof.block_reason ||
                'Cuenta suspendida preventivamente. Contacta a soporte.'
            );
          } else {
            setIsUserBlocked(false);
            setUserBlockReason('');
          }
        } else {
          setCurrentUserId(null);
          setIsUserBlocked(false);
          setUserBlockReason('');
        }
      } catch {
        setCurrentUserId(null);
      } finally {
        setAuthLoading(false);
      }
    };
    loadAuthUser();
  }, [product, initialVariant, resetPaymentStates]);

  const handleClose = () => {
    playDustSnap('fast');
    resetPaymentStates();
    onClose();
  };

  // Temporizador regresivo real para Retiro 3h calculado desde expires_at
  useEffect(() => {
    if (step !== 'OPTION_A_TICKET') return;
    const syncClock = () => {
      setTimeLeft(computeRemainingHMS(activeRes?.expires_at));
    };
    syncClock();
    const timer = setInterval(syncClock, 1000);
    return () => clearInterval(timer);
  }, [step, activeRes?.expires_at]);

  // Al cambiar entre 35% y 100%, limpiar la sesión previa para regenerar con el monto exacto
  const handleChangeSplitMode = (nextMode: SplitMode) => {
    if (nextMode === splitMode) return;
    setSplitMode(nextMode);
    setSpidiSession(null);
    setPaidAmountOverride(null);
    setRemainingBalanceOverride(null);
  };

  const handleToggleWallet = (nextUse: boolean) => {
    setUseWallet(nextUse);
    setSpidiSession(null);
    setPaidAmountOverride(null);
  };

  // Helper servidor para crear solicitud de Semáforo (check_stock, 10m) o reserva directa
  const createServerReservation = async (
    mode: 'check_stock' | 'reserva_3h' | 'apartado_7d'
  ): Promise<Reservation | null> => {
    if (!product) return null;
    const isValidUUID = (id?: string | null): id is string =>
      Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));

    const effectiveStoreId = isValidUUID(store?.id)
      ? store.id
      : isValidUUID(product.store_id)
      ? product.store_id
      : isValidUUID(product.storeId)
      ? product.storeId
      : null;

    if (!effectiveStoreId || !isValidUUID(product.id)) {
      toast.error('No se pudo identificar el producto o la tienda.');
      return null;
    }

    const res = await fetch('/api/reservations/create', {
      method: 'POST',
      headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        storeId: effectiveStoreId,
        productId: product.id,
        selectedVariant: selectedVariant || 'Estándar',
        mode,
        bcvRate: effectiveTasa,
        customerName: (customerName || 'Cliente Aura').trim(),
        customerPhone: customerPhone.trim(),
      }),
    });

    const data = await res.json();
    if (!res.ok || !data?.success || !data?.reservation) {
      if (data?.code === 'OUT_OF_STOCK') {
        setStep('OUT_OF_STOCK');
      }
      toast.error(data?.error || 'No se pudo crear la reserva.');
      return null;
    }

    const r = data.reservation;
    const mapped: Reservation = {
      ...r,
      id: r.id,
      user_id: r.user_id || currentUserId || undefined,
      pin: r.pin_code || r.pin,
      pin_code: r.pin_code || r.pin,
      store_id: r.store_id || effectiveStoreId,
      store_name: r.store_name || storeName,
      store_whatsapp: r.store_whatsapp || storePhoneRaw,
      store_address: r.store_address || store?.address || storeZone,
      product_id: r.product_id || product.id,
      product_name: r.product_name || product.name,
      product_image: r.product_image || r.image_url || product.imageUrl || product.image_url,
      selected_size: r.selected_size || selectedVariant || 'Estándar',
      price_usd: Number(r.price_usd || r.total_price || auraPrice),
      total_price: Number(r.total_price || r.price_usd || auraPrice),
      unlock_fee_usd: Number(r.unlock_fee_usd || 0),
      store_pay_balance_usd: Number(r.store_pay_balance_usd ?? r.total_price ?? auraPrice),
      price_ves: Math.round(Number(r.total_price || auraPrice) * effectiveTasa),
      tasa: effectiveTasa,
      status: r.status as ReservationStatus,
      expires_at: r.expires_at,
      created_at: r.created_at,
    };

    setActiveRes(mapped);
    setActiveReservation(mapped);
    setGeneratedPin(mapped.pin_code || mapped.pin);
    pinRef.current = mapped.pin_code || mapped.pin;
    activeResRef.current = mapped;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura_reservation_updated'));
    }
    return mapped;
  };

  // PASO 1 -> Enviar alerta al Semáforo de Mostrador (expira sola en 10 min si nadie responde)
  const handleRequestAvailability = async () => {
    if (product) recordProductReserve(product);
    if (!product || isSubmitting) return;
    if (!currentUserId) {
      toast.info('Inicia sesión para apartar este producto.');
      return;
    }
    if (isUserBlocked) {
      toast.error(userBlockReason || 'Cuenta suspendida temporalmente.');
      return;
    }
    if (typeof product.stock === 'number' && product.stock <= 0) {
      setStep('OUT_OF_STOCK');
      return;
    }

    playTap();
    setIsSubmitting(true);
    try {
      const created = await createServerReservation('check_stock');
      if (!created) return;

      const st = String(created.status || '');
      if (st === 'STOCK_VERIFIED' || st === 'ultimo_par') {
        setStockConfirmationType(st === 'ultimo_par' ? 'yellow' : 'green');
        setStep('STOCK_CONFIRMED');
      } else if (st === 'confirmed' || st === 'confirmada' || st === 'QR_ACTIVE') {
        if (
          created.spidi_split_status === 'paid' ||
          created.spidi_split_status === 'accredited' ||
          created.current_step === 'OPTION_B_CONFIRMED'
        ) {
          setSpidiPaid(true);
          setStep('OPTION_B_CONFIRMED');
        } else {
          setTimeLeft(computeRemainingHMS(created.expires_at));
          setStep('OPTION_A_TICKET');
        }
      } else {
        setStep('WAITING_VERIFICATION');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Escucha en vivo de cambios desde mostrador (semáforo confirmado, entregado o agotado + timeout 10m)
  useEffect(() => {
    const watched =
      step === 'WAITING_VERIFICATION' ||
      step === 'OPTION_A_TICKET' ||
      step === 'OPTION_B_CONFIRMED';
    if (!watched || !activeRes) return;

    const targetPin = activeRes.pin_code || activeRes.pin;
    const resId = activeRes.id;
    const isValidUUID = Boolean(
      resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId)
    );

    const handleStateUpdate = (status: string, dbData?: any) => {
      if (
        (status === 'STOCK_VERIFIED' || status === 'ultimo_par') &&
        step === 'WAITING_VERIFICATION'
      ) {
        playUnlockSuccess();
        const updatedRes: Reservation = dbData
          ? {
              ...activeRes,
              ...dbData,
              pin: dbData.pin_code || activeRes.pin,
              pin_code: dbData.pin_code || activeRes.pin_code,
              status: status as ReservationStatus,
            }
          : { ...activeRes, status: status as ReservationStatus };
        setActiveRes(updatedRes);
        setActiveReservation(updatedRes);
        activeResRef.current = updatedRes;
        setStockConfirmationType(status === 'ultimo_par' ? 'yellow' : 'green');
        setStep('STOCK_CONFIRMED');
        return;
      }

      if (status === 'completed' || status === 'COMPLETED_IN_STORE' || status === 'completada') {
        playUnlockSuccess();
        const completedRes = dbData ? { ...activeRes, ...dbData } : activeRes;
        try {
          recordCompletedPurchase({
            ...completedRes,
            status: 'COMPLETED_IN_STORE',
            completed_at: new Date().toISOString(),
          });
          window.dispatchEvent(new CustomEvent('aura_trust_score_updated'));
          window.dispatchEvent(
            new CustomEvent('aura_ticket_completed', { detail: { reservation: completedRes } })
          );
        } catch {}
        clearActiveReservation(resId || targetPin);
        setStep('PURCHASE_COMPLETED');
      } else if (
        status === 'cancelled' ||
        status === 'cancelada' ||
        status === 'REJECTED_OUT_OF_STOCK'
      ) {
        clearActiveReservation(resId || targetPin);
        setStep('OUT_OF_STOCK');
      }
    };

    const channel = supabase
      .channel(`reservation_status_${resId || targetPin}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'reservations',
          filter: isValidUUID ? `id=eq.${resId}` : undefined,
        },
        (payload: { new?: Partial<Reservation> & Record<string, any> }) => {
          if (payload.new && (payload.new.id === resId || payload.new.pin_code === targetPin)) {
            handleStateUpdate(payload.new.status || '', payload.new);
          }
        }
      )
      .subscribe();

    const pollInterval = setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      // Auto-limpiar si pasaron los 10 minutos sin respuesta del mostrador
      if (
        step === 'WAITING_VERIFICATION' &&
        activeRes.expires_at &&
        new Date(activeRes.expires_at).getTime() <= Date.now()
      ) {
        try {
          await fetch('/api/reservations/cancel', {
            method: 'POST',
            headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ reservationId: resId, pin: targetPin }),
          });
        } catch {}
        clearActiveReservation(resId || targetPin);
        toast.info('La tienda no respondió a tiempo. Tu solicitud fue cerrada sin cargos.');
        setStep('SELECTION');
        setActiveRes(null);
        return;
      }

      try {
        let query = supabase.from('reservations').select('*');
        if (isValidUUID) query = query.eq('id', resId);
        else if (targetPin) query = query.eq('pin_code', targetPin);
        else return;

        const { data } = await query
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data?.status) handleStateUpdate(data.status, data);
      } catch {}
    }, 6000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [step, activeRes, playUnlockSuccess, clearActiveReservation, setActiveReservation, toast]);

  // ==============================================================================
  // SPIDI SPLIT: PAGO ÚNICO EN 1 SOLA SESIÓN
  // ==============================================================================
  const currentPinForSync = generatedPin || activeRes?.pin_code || activeRes?.pin || '';
  useEffect(() => {
    pinRef.current = currentPinForSync;
    activeResRef.current = activeRes;
  }, [currentPinForSync, activeRes]);

  const handleCreateSpidiSplitPayment = async () => {
    if (!product || spidiLoading || spidiPaid) return;

    setSpidiLoading(true);
    playTap();

    try {
      let currentReservation = activeResRef.current || activeRes;
      const hasUuid = Boolean(
        currentReservation?.id &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            currentReservation.id
          )
      );

      if (!currentReservation || !hasUuid) {
        currentReservation = await createServerReservation('apartado_7d');
        if (!currentReservation) return;
      }

      const pin = currentReservation.pin_code || currentReservation.pin || pinRef.current;
      const res = await fetch('/api/spidi/checkout', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          reservationId: currentReservation.id,
          pin,
          phase: 'split_payment',
          storeMode: splitMode,
          productName: product.name,
          useWallet,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudo iniciar la pasarela de pago.');
      }

      const session: LayawayPhaseSession = {
        sessionId: data.sessionId,
        paymentUrl: data.paymentUrl,
        paymentQr: data.paymentQr,
        amountUsd: Number(data.amountUsd),
        createdAt: Date.now(),
      };
      writeSplitSession(pin, splitMode, session);
      setSpidiSession(session);
      if (data.amountUsd) setPaidAmountOverride(Number(data.amountUsd));
      if (data.remainingBalanceUsd !== undefined && data.remainingBalanceUsd !== null) {
        setRemainingBalanceOverride(Number(data.remainingBalanceUsd));
      }
    } catch (err: any) {
      toast.error(err.message || 'Error al conectar con SPIDI.');
    } finally {
      setSpidiLoading(false);
    }
  };

  const syncPaymentState = async () => {
    const pin = pinRef.current;
    const resId = activeResRef.current?.id;
    const hasUuid = Boolean(
      resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId)
    );
    if ((!pin && !hasUuid) || syncingRef.current) return;
    syncingRef.current = true;

    try {
      const qs = new URLSearchParams();
      if (hasUuid && resId) qs.set('reservationId', resId);
      if (pin) qs.set('pin', pin);
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/spidi/status?${qs.toString()}`, {
        cache: 'no-store',
        headers,
      });
      if (!res.ok) return;
      const data = await res.json();
      const splitTx = data?.splitPayment;

      if (splitTx && !splitTx.isPaid && splitTx.status === 'created') {
        const saved = readSplitSession(pin, splitMode);
        if (saved && saved.sessionId === splitTx.sessionId) {
          setSpidiSession((prev) => prev ?? saved);
        }
      }

      if (splitTx?.isPaid && !splitAppliedRef.current) {
        splitAppliedRef.current = true;
        const confirmedRef: string =
          splitTx.bankReferenceId || `SPIDI-${String(splitTx.sessionId).slice(-6).toUpperCase()}`;
        const paidUsd = Number(splitTx.amountUsd || payNowUSD);
        const storePaidUsd = Number(
          splitTx.storeAmountUsd ?? Math.max(0, Number((paidUsd - Number(splitTx.auraFeeUsd || 0)).toFixed(2)))
        );
        const txUrl: string = splitTx.transactionUrl || '';
        const isFullPaid = storePaidUsd >= auraPrice - 0.05;
        const finalMode: SplitMode = isFullPaid ? 'full_100' : 'deposit_35';
        const finalBalance = isFullPaid
          ? 0
          : Math.max(0, Number((auraPrice - storePaidUsd).toFixed(2)));

        setSpidiPaid(true);
        setSpidiBankRef(confirmedRef);
        setSpidiTransactionUrl(txUrl);
        setPaidAmountOverride(paidUsd);
        setRemainingBalanceOverride(finalBalance);
        setSplitMode(finalMode);
        writeSplitSession(pin, 'deposit_35', null);
        writeSplitSession(pin, 'full_100', null);

        const base = activeResRef.current;
        if (base) {
          const confirmedRes: Reservation = {
            ...base,
            pin,
            pin_code: pin,
            status: 'confirmed',
            payment_method: 'pago_movil',
            payment_type: 'apartado_7d',
            payment_reference: confirmedRef,
            unlock_fee_usd: Number(splitTx.auraFeeUsd || 0),
            aura_fee_status: 'paid',
            aura_fee_reference: confirmedRef,
            spidi_status: splitTx.status || 'paid',
            spidi_bank_reference: confirmedRef,
            spidi_split_session_id: splitTx.sessionId || undefined,
            spidi_split_status: splitTx.status || 'paid',
            spidi_transaction_url: txUrl || undefined,
            store_payment_mode: finalMode,
            initial_deposit: paidUsd,
            store_pay_balance_usd: finalBalance,
            expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
            current_step: 'OPTION_B_CONFIRMED',
          };
          setActiveRes(confirmedRes);
          setActiveReservation(confirmedRes);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('aura_reservation_updated'));
            if (useWallet) {
              window.dispatchEvent(new CustomEvent('aura_wallet_updated'));
            }
          }
        }

        setGeneratedPin(pin);
        playUnlockSuccess();
        onSuccessUnlock();
        setStep('OPTION_B_CONFIRMED');
      }
    } catch {
      // Reintento silencioso en el siguiente ciclo
    } finally {
      syncingRef.current = false;
    }
  };

  const syncRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    syncRef.current = syncPaymentState;
  });

  const handleCheckSpidiStatusManual = async () => {
    setSpidiLoading(true);
    await syncPaymentState();
    setSpidiLoading(false);
    if (!splitAppliedRef.current) {
      toast.info('Pago aún no detectado. Espera unos segundos y vuelve a comprobar.');
    }
  };

  useEffect(() => {
    if (step !== 'OPTION_B_LAYAWAY' || !currentPinForSync) return;
    const pin = currentPinForSync;

    syncRef.current();

    const trigger = () => {
      syncRef.current();
    };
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
        { event: '*', schema: 'public', table: 'reservations' },
        (payload: any) => {
          const row = payload?.new;
          if (!row) return;
          if (
            (activeResRef.current?.id && row.id === activeResRef.current.id) ||
            row.pin_code === pin
          ) {
            if (
              row.spidi_split_status === 'paid' ||
              row.spidi_split_status === 'accredited' ||
              row.aura_fee_status === 'paid'
            ) {
              trigger();
            }
          }
        }
      )
      .subscribe();

    const pollInterval = spidiSession && !spidiPaid ? setInterval(trigger, 3000) : null;

    return () => {
      if (broadcastChan) {
        try {
          broadcastChan.close();
        } catch {}
      }
      window.removeEventListener('focus', trigger);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibility);
      supabase.removeChannel(watcher);
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [step, currentPinForSync, spidiSession, spidiPaid]);

  // OPCIÓN A: RETIRO HOY (3 HORAS GRATIS) — confirma en servidor (incluso al volver desde Opción B o tras Semáforo)
  const handleSelectOptionA = async () => {
    if (isSubmitting) return;
    playTap();
    resetPaymentStates();
    setIsSubmitting(true);

    try {
      let current = activeResRef.current || activeRes;
      const hasUuid = Boolean(
        current?.id &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(current.id)
      );

      if (!current || !hasUuid) {
        current = await createServerReservation('reserva_3h');
        if (!current) return;
      } else {
        const res = await fetch('/api/reservations/select-mode', {
          method: 'POST',
          headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            reservationId: current.id,
            mode: 'reserva_3h',
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.success || !data?.reservation) {
          if (data?.code === 'OUT_OF_STOCK') {
            setStep('OUT_OF_STOCK');
          }
          toast.error(data?.error || 'No se pudo activar tu ticket de retiro.');
          return;
        }
        const r = data.reservation;
        const updated: Reservation = {
          ...current,
          ...r,
          pin: r.pin_code || r.pin || current.pin,
          pin_code: r.pin_code || r.pin || current.pin_code,
          status: r.status as ReservationStatus,
        };
        setActiveRes(updated);
        setActiveReservation(updated);
        activeResRef.current = updated;
        current = updated;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('aura_reservation_updated'));
          window.dispatchEvent(new CustomEvent('aura_wallet_updated'));
        }
      }

      setTimeLeft(computeRemainingHMS(current.expires_at));
      setStep('OPTION_A_TICKET');
      playUnlockSuccess();
      onSuccessUnlock();
    } catch (err: any) {
      toast.error(err?.message || 'Error al generar tu ticket de retiro.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // OPCIÓN B: PAGO ÚNICO SPLIT (APARTADO 30% O COMPRA TOTAL 100%)
  const storeSupportsSpidi = Boolean(
    store?.has_spidi_split || store?.spidi_recipient_agreement_id
  );

  const handleSelectOptionB = async () => {
    if (!storeSupportsSpidi) {
      toast.info(
        'Esta tienda aún no tiene habilitado el apartado online de 7 días. Usa Retiro en tienda (3h).'
      );
      return;
    }
    playTap();
    resetPaymentStates();
    setSelectedModality('option_b');
    setStep('OPTION_B_LAYAWAY');
  };

  // CANCELACIÓN LIMPIA POR UUID (sin borrar localStorage si el servidor rechaza con 409)
  const handleCancelOrder = async () => {
    const resId = activeRes?.id;
    const isValidUUID = Boolean(
      resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId)
    );

    if (!activeRes || !isValidUUID) {
      handleClose();
      return;
    }

    if (
      !(await confirm({
        title: 'Cancelar reserva',
        message: '¿Deseas cancelar esta solicitud? El producto volverá a quedar disponible.',
        confirmText: 'Cancelar',
        danger: true,
      }))
    ) {
      return;
    }

    setIsSubmitting(true);
    playTap();

    try {
      const targetPin = activeRes.pin_code || activeRes.pin;
      const response = await fetch('/api/reservations/cancel', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          reservationId: resId,
          pin: targetPin,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        toast.error(data?.error || 'No se pudo cancelar la reserva.');
        return;
      }

      clearActiveReservation(activeRes.id || activeRes.pin_code || activeRes.pin);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('aura_reservation_updated'));
        if (Number(data.refundedUsd || 0) > 0) {
          window.dispatchEvent(new CustomEvent('aura_wallet_updated'));
        }
      }
      toast.info(
        Number(data.refundedUsd || 0) > 0
          ? `Solicitud cancelada. Se abonaron $${Number(data.refundedUsd).toFixed(2)} USD a tu Billetera Aura.`
          : 'Solicitud cancelada. Producto liberado.'
      );
      handleClose();
    } catch (err) {
      console.warn('Error cancelando reserva:', err);
      toast.error('Error de conexión al cancelar la reserva.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return typeof document !== 'undefined'
    ? createPortal(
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
                    acceptsCashea={storeAcceptsCashea(store)}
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
                    splitDepositTotalUSD={depositPreview.payNowUSD}
                    spidiEnabled={storeSupportsSpidi}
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
                    productName={product.name}
                    fullTotalUSD={fullPreview.payNowUSD}
                    splitMode={splitMode}
                    setSplitMode={handleChangeSplitMode}
                    depositTotalUSD={depositPreview.payNowUSD}
                    depositRemainingUSD={depositPreview.remainingBalanceUSD}
                    storeSubtotalUSD={Number(
                      Math.max(0, activePreview.payNowUSD - activePreview.auraFeeUSD).toFixed(2)
                    )}
                    auraFeeUSD={Number(activePreview.auraFeeUSD.toFixed(2))}
                    payNowUSD={payNowUSD}
                    payNowVES={payNowVES}
                    remainingBalanceUSD={remainingBalanceUSD}
                    remainingBalanceVES={remainingBalanceVES}
                    userWalletCredit={userWalletCredit}
                    useWallet={useWallet}
                    setUseWallet={handleToggleWallet}
                    walletDiscountUSD={walletDiscountUSD}
                    spidiLoading={spidiLoading}
                    spidiSession={spidiSession}
                    onCreateSpidiSplitPayment={handleCreateSpidiSplitPayment}
                    onCheckSpidiStatusManual={handleCheckSpidiStatusManual}
                    onBackToOptions={() => setStep('STOCK_CONFIRMED')}
                    onCancelOrder={handleCancelOrder}
                    isSubmitting={isSubmitting}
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
                    splitMode={splitMode}
                    paidTotalUSD={payNowUSD}
                    paidTotalVES={payNowVES}
                    pagoMovilRef={spidiBankRef}
                    spidiTransactionUrl={spidiTransactionUrl || activeRes?.spidi_transaction_url}
                    storeBalanceUSD={remainingBalanceUSD}
                    storeBalanceVES={remainingBalanceVES}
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
        </AnimatePresence>,
        document.body
      )
    : null;
}
