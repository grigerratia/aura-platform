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

  // Inicializar al abrir producto o restaurar reserva existente
  useEffect(() => {
    if (!product) {
      setStep('SELECTION');
      setActiveRes(null);
      resetPaymentStates();
      return;
    }

    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('payment_status')) {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {}
    }

    const firstGroup = product.variants?.[0];
    const availableOptions = firstGroup?.options || product.sizes || [];
    setSelectedVariant(availableOptions.length > 0 ? availableOptions[0] : 'Estándar');

    if (typeof window !== 'undefined') {
      const savedName = localStorage.getItem('aura_customer_name') || '';
      const savedPhone = localStorage.getItem('aura_customer_phone') || '';
      if (savedName) setCustomerName(savedName);
      if (savedPhone) setCustomerPhone(savedPhone);
    }

    if (
      activeReservation &&
      (activeReservation.product_id === product.id ||
        activeReservation.product_name === product.name)
    ) {
      setActiveRes(activeReservation);
      const resPin = activeReservation.pin_code || activeReservation.pin || '';
      if (resPin) setGeneratedPin(resPin);

      const isPaidSplitOrApartado =
        activeReservation.spidi_split_status === 'paid' ||
        activeReservation.spidi_split_status === 'accredited' ||
        activeReservation.spidi_store_status === 'paid' ||
        activeReservation.spidi_store_status === 'accredited' ||
        Boolean(activeReservation.payment_reference) ||
        activeReservation.current_step === 'OPTION_B_CONFIRMED';

      const isApartadoFlow =
        activeReservation.payment_type === 'apartado_7d' ||
        activeReservation.payment_type === 'apartado_15d' ||
        activeReservation.current_step === 'OPTION_B_LAYAWAY' ||
        activeReservation.current_step === 'OPTION_B_CONFIRMED';

      if (isPaidSplitOrApartado) {
        const paidFull =
          activeReservation.store_payment_mode === 'full_100' ||
          activeReservation.store_payment_mode === 'full_95' ||
          Number(activeReservation.store_pay_balance_usd ?? 1) <= 0.01;
        setSplitMode(paidFull ? 'full_100' : 'deposit_35');
        setSpidiPaid(true);
        setSpidiBankRef(
          activeReservation.payment_reference ||
            activeReservation.spidi_bank_reference ||
            ''
        );
        setSpidiTransactionUrl(activeReservation.spidi_transaction_url || '');
        if (activeReservation.initial_deposit) {
          setPaidAmountOverride(Number(activeReservation.initial_deposit));
        }
        if (activeReservation.store_pay_balance_usd !== undefined && activeReservation.store_pay_balance_usd !== null) {
          setRemainingBalanceOverride(Number(activeReservation.store_pay_balance_usd));
        }
        setStep('OPTION_B_CONFIRMED');
      } else if (isApartadoFlow) {
        const restoredMode: SplitMode =
          activeReservation.store_payment_mode === 'full_100' ||
          activeReservation.store_payment_mode === 'full_95'
            ? 'full_100'
            : 'deposit_35';
        setSplitMode(restoredMode);
        setStep('OPTION_B_LAYAWAY');
      } else if (
        activeReservation.payment_type === 'reserva_3h' ||
        activeReservation.current_step === 'OPTION_A_TICKET'
      ) {
        setStep('OPTION_A_TICKET');
      } else if (
        activeReservation.status === 'confirmed' ||
        activeReservation.status === 'confirmada' ||
        activeReservation.status === 'STOCK_VERIFIED' ||
        activeReservation.status === 'ultimo_par'
      ) {
        setStockConfirmationType(
          activeReservation.status === 'ultimo_par' ? 'yellow' : 'green'
        );
        setStep('STOCK_CONFIRMED');
      } else if (
        activeReservation.status === 'pending' ||
        activeReservation.status === 'PENDING_STOCK_CHECK'
      ) {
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
  }, [product, activeReservation, resetPaymentStates]);

  const handleClose = () => {
    playDustSnap('fast');
    resetPaymentStates();
    onClose();
  };

  // Temporizador regresivo para Retiro 3h
  useEffect(() => {
    if (step !== 'OPTION_A_TICKET') return;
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

  // PASO 1 -> VERIFICACIÓN AUTOMÁTICA INSTANTÁNEA (sin pantalla de espera)
  const handleRequestAvailability = async () => {
    if (product) recordProductReserve(product);
    if (!product) return;
    if (!currentUserId) {
      toast.info('Inicia sesión para apartar este producto.');
      return;
    }
    if (isUserBlocked) {
      toast.error(userBlockReason || 'Cuenta suspendida temporalmente.');
      return;
    }

    playTap();
    setIsSubmitting(true);

    const trackingPin = Math.floor(1000 + Math.random() * 9000).toString();
    setGeneratedPin(trackingPin);

    const expiresAt = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
    const isValidUUID = (id?: string | null): id is string =>
      Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));

    const effectiveStoreId = isValidUUID(store?.id)
      ? store.id
      : isValidUUID(product.store_id)
      ? product.store_id
      : isValidUUID(product.storeId)
      ? product.storeId
      : stores.find((s) => isValidUUID(s.id))?.id || null;

    const effectiveProductId = isValidUUID(product.id) ? product.id : null;

    let resolvedUserId: string | null = currentUserId;
    if (!resolvedUserId) {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        resolvedUserId = session?.user?.id || null;
        if (resolvedUserId) setCurrentUserId(resolvedUserId);
      } catch {}
    }

    const cleanName = (customerName || 'Cliente Aura').trim();
    const cleanPhone = customerPhone.trim();
    const isLowStock =
      typeof product.stock === 'number' && product.stock > 0 && product.stock <= 2;

    const newReservation: Reservation = {
      id: `res-${Date.now()}`,
      user_id: resolvedUserId || undefined,
      pin: trackingPin,
      pin_code: trackingPin,
      store_id: effectiveStoreId || 'store-cumana',
      store_name: storeName,
      store_whatsapp: storePhoneRaw,
      store_address: store?.address || storeZone,
      product_id: product.id,
      product_name: product.name,
      product_image: product.imageUrl || product.image_url,
      selected_size: selectedVariant || 'Estándar',
      price_usd: auraPrice,
      total_price: auraPrice,
      unlock_fee_usd: 0,
      store_pay_balance_usd: auraPrice,
      price_ves: totalVES,
      tasa: effectiveTasa,
      customer_name: cleanName,
      customer_phone: cleanPhone,
      status: 'confirmed',
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
      requested_modality: selectedModality,
    };

    setStockConfirmationType(isLowStock ? 'yellow' : 'green');
    setActiveRes(newReservation);
    setActiveReservation(newReservation);
    setStep('STOCK_CONFIRMED');

    try {
      const baseInsert: Record<string, any> = {
        pin_code: trackingPin,
        store_id: effectiveStoreId,
        product_id: effectiveProductId,
        customer_name: cleanName,
        customer_phone: cleanPhone,
        selected_size: selectedVariant || 'Estándar',
        total_price: auraPrice,
        bcv_rate: effectiveTasa,
        status: 'confirmed',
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
          status: (dbRes.status || 'confirmed') as ReservationStatus,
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
  };

  // Escucha en vivo de cambios desde mostrador (entregado o cancelado)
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
    }, 3500);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [step, activeRes, playUnlockSuccess, clearActiveReservation]);

  // ==============================================================================
  // SPIDI SPLIT: PAGO ÚNICO EN 1 SOLA SESIÓN
  // ==============================================================================
  const currentPinForSync = generatedPin || activeRes?.pin_code || activeRes?.pin || '';
  useEffect(() => {
    pinRef.current = currentPinForSync;
    activeResRef.current = activeRes;
  }, [currentPinForSync, activeRes]);

  const handleCreateSpidiSplitPayment = async () => {
    const pin = pinRef.current;
    if (!product || !pin || spidiLoading || spidiPaid) return;

    setSpidiLoading(true);
    playTap();

    try {
      const res = await fetch('/api/spidi/checkout', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          reservationId: activeRes?.id,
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
    if (!pin || syncingRef.current) return;
    syncingRef.current = true;

    try {
      const res = await fetch(`/api/spidi/status?pin=${encodeURIComponent(pin)}`, {
        cache: 'no-store',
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
        { event: '*', schema: 'public', table: 'spidi_transactions' },
        (payload: any) => {
          if (payload?.new?.reservation_pin === pin) trigger();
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

  // OPCIÓN A: RETIRO HOY (3 HORAS GRATIS)
  const handleSelectOptionA = async () => {
    playTap();
    resetPaymentStates();
    if (!activeRes) return;

    const officialPin =
      activeRes.pin_code && activeRes.pin_code.length === 4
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

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura_reservation_updated'));
    }

    const resId = activeRes.id;
    const isValidUUID = Boolean(
      resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId)
    );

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
        : uid
        ? supabase.from('reservations').update(fullUpdate).eq('pin_code', officialPin).eq('user_id', uid)
        : null;
      if (!query) return;

      const { error: gErr } = await query;
      if (gErr) {
        const coreUpdate: Record<string, any> = {
          status: 'confirmed',
          pin_code: officialPin,
        };
        if (uid) coreUpdate.user_id = uid;
        if (isValidUUID) await supabase.from('reservations').update(coreUpdate).eq('id', resId);
      }
    } catch (err) {
      console.error('Error actualizando Supabase en handleSelectOptionA:', err);
    }
  };

  // OPCIÓN B: PAGO ÚNICO SPLIT (APARTADO 35% O COMPRA TOTAL 100%)
  const handleSelectOptionB = async () => {
    playTap();
    resetPaymentStates();
    setSelectedModality('option_b');
    if (activeRes) {
      const updatedRes: Reservation = {
        ...activeRes,
        payment_type: 'apartado_7d',
        current_step: 'OPTION_B_LAYAWAY',
      };
      setActiveRes(updatedRes);
      setActiveReservation(updatedRes);
    }
    setStep('OPTION_B_LAYAWAY');
  };

  // CANCELACIÓN LIMPIA POR UUID
  const handleCancelOrder = async () => {
    if (!activeRes) {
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
      const resId = activeRes.id;
      const targetPin = activeRes.pin_code || activeRes.pin;
      const isValidUUID = Boolean(
        resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId)
      );

      const response = await fetch('/api/reservations/cancel', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          reservationId: isValidUUID ? resId : undefined,
          pin: targetPin,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        toast.error(data?.error || 'No se pudo cancelar la reserva.');
        setIsSubmitting(false);
        return;
      }
      toast.info('Solicitud cancelada. Producto liberado.');
    } catch (err) {
      console.warn('Error cancelando reserva:', err);
    } finally {
      setIsSubmitting(false);
      clearActiveReservation(activeRes.id || activeRes.pin_code || activeRes.pin);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('aura_reservation_updated'));
      }
      handleClose();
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
