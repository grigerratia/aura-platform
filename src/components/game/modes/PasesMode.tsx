'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  useReservations,
  getCleanCompletedTickets,
  recordCompletedPurchase,
  getCleanTicketKey,
} from '@/store/useReservations';
import { useGameSound } from '@/hooks/useGameSound';
import { supabase } from '@/lib/supabase';
import {
  Ticket,
  Clock,
  Wallet,
  MapPin,
  Store,
  ArrowRight,
  Award,
  RefreshCw,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import QRCodeView from '@/components/QRCodeView';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import './PasesMode.css';

interface Props {
  onOpenWallet: () => void;
  onExploreRadar: () => void;
  tasa?: number;
}

export default function PasesMode({ onOpenWallet, onExploreRadar, tasa = 0 }: Props) {
  const { toast, confirm } = useFeedback();
  const { removeActiveReservation, activeReservations: storeActiveReservations } = useReservations();
  const { playTap } = useGameSound();

  const [activeList, setActiveList] = useState<any[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [trustScore, setTrustScore] = useState(100);
  const [completedTickets, setCompletedTickets] = useState<any[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const activeListRef = useRef<any[]>([]);
  useEffect(() => {
    activeListRef.current = activeList;
  }, [activeList]);

  const loadUserData = useCallback(async () => {
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      setCurrentUserId(user?.id || null);

      // Si cambió de cuenta en este navegador, purgar caché local del usuario anterior
      if (typeof window !== 'undefined' && user?.id) {
        const lastUserId = localStorage.getItem('aura_last_user_id');
        if (lastUserId && lastUserId !== user.id) {
          localStorage.removeItem('aura_active_reservation');
          localStorage.removeItem('aura_active_reservations_list');
          localStorage.removeItem('aura_completed_tickets');
          localStorage.removeItem('aura_customer_phone');
          localStorage.removeItem('aura_trust_score');
          useReservations.getState().clearActiveReservation();
        }
        localStorage.setItem('aura_last_user_id', user.id);
      }

      const localActive = useReservations.getState().activeReservations || [];

      if (user?.id) {
        // Perfil propio
        const { data: profile } = await supabase
          .from('profiles')
          .select('trust_score')
          .eq('id', user.id)
          .maybeSingle();

        if (profile?.trust_score !== undefined && profile?.trust_score !== null) {
          setTrustScore(Number(profile.trust_score));
        } else {
          setTrustScore(100);
        }

        // 1. Historial estrictamente por user_id (nunca por teléfono)
        const { data: dbCompleted } = await supabase
          .from('reservations')
          .select('*')
          .eq('user_id', user.id)
          .in('status', ['completed', 'completada', 'COMPLETED_IN_STORE'])
          .order('created_at', { ascending: false })
          .limit(25);

        const completedKeys = new Set<string>();
        const cleanCompleted: any[] = [];
        const seenCompleted = new Set<string>();

        for (const item of dbCompleted || []) {
          if (!item) continue;
          const key = getCleanTicketKey(item);
          if (!key || seenCompleted.has(key)) continue;
          seenCompleted.add(key);
          completedKeys.add(key);
          if (item.id) completedKeys.add(String(item.id));
          if (item.pin_code) completedKeys.add(String(item.pin_code));

          const rawPin = String(item.pin_code || item.pin || '').replace(/[^0-9]/g, '');
          const cleanPin =
            rawPin.length >= 4 ? rawPin.slice(-4) : item.pin || item.pin_code || '0000';

          cleanCompleted.push({
            ...item,
            pin: cleanPin,
            pin_code: cleanPin,
            product_name: item.product_name || 'Producto Retirado',
          });
        }

        setCompletedTickets(cleanCompleted);
        if (typeof window !== 'undefined') {
          localStorage.setItem('aura_completed_tickets', JSON.stringify(cleanCompleted.slice(0, 25)));
        }

        // 2. Pases activos del usuario (con datos de producto y tienda, más fallback limpio)
        const ACTIVE_STATUSES = [
          'pending',
          'pendiente',
          'confirmed',
          'confirmada',
          'ultimo_par',
          'PENDING_STOCK_CHECK',
          'STOCK_VERIFIED',
          'QR_ACTIVE',
        ];
        const CLOSED_STATUSES = new Set([
          'completed',
          'completada',
          'COMPLETED_IN_STORE',
          'cancelled',
          'cancelada',
          'ATTENDED_NO_SALE',
          'REJECTED_OUT_OF_STOCK',
          'expired',
        ]);

        let dbActive: any[] | null = null;
        let actError: any = null;
        const enrichedRes = await supabase
          .from('reservations')
          .select('*, products(name, image_url), stores(name, address, zone, whatsapp, owner_whatsapp)')
          .eq('user_id', user.id)
          .in('status', ACTIVE_STATUSES)
          .order('created_at', { ascending: false })
          .limit(20);

        if (!enrichedRes.error) {
          dbActive = enrichedRes.data || [];
        } else {
          const plainRes = await supabase
            .from('reservations')
            .select('*')
            .eq('user_id', user.id)
            .in('status', ACTIVE_STATUSES)
            .order('created_at', { ascending: false })
            .limit(20);
          dbActive = plainRes.data || [];
          actError = plainRes.error;
        }

        const dbActiveIds = new Set((dbActive || []).map((r: any) => String(r.id)));
        const dbActivePins = new Set(
          (dbActive || []).map((r: any) => String(r.pin_code || r.pin || '')).filter(Boolean)
        );

        // Verificar en BD las reservas locales cuyo UUID no apareció (p. ej. creadas antes con user_id NULL)
        const localCandidates = localActive.filter((r) => {
          const isOtherUser = Boolean(r.user_id && r.user_id !== user.id);
          if (isOtherUser) return false;
          const pinKey = String(r.pin_code || r.pin || '');
          const inDb = (r.id && dbActiveIds.has(String(r.id))) || (pinKey && dbActivePins.has(pinKey));
          return !inDb && Boolean(r.id && UUID_RE.test(String(r.id)));
        });

        const legacyById = new Map<string, any>();
        if (localCandidates.length > 0) {
          try {
            const { data: legacyRows } = await supabase
              .from('reservations')
              .select('*, products(name, image_url), stores(name, address, zone, whatsapp, owner_whatsapp)')
              .in('id', localCandidates.map((r) => r.id));
            (legacyRows || []).forEach((row: any) => legacyById.set(String(row.id), row));
          } catch {}
        }

        const mergedMap = new Map<string, any>();
        const nowMs = Date.now();

        for (const r of localActive) {
          const pinKey = String(r.pin_code || r.pin || r.id || '');
          const ticketKey = getCleanTicketKey(r);

          const isOtherUser = Boolean(r.user_id && r.user_id !== user.id);
          const isAlreadyCompleted =
            completedKeys.has(ticketKey) ||
            (r.id && completedKeys.has(String(r.id))) ||
            (pinKey && completedKeys.has(pinKey));

          const legacyRow = r.id ? legacyById.get(String(r.id)) : null;
          const isClosedInDb = Boolean(legacyRow && CLOSED_STATUSES.has(String(legacyRow.status)));
          const isExpiredLocal = Boolean(r.expires_at && new Date(r.expires_at).getTime() <= nowMs);

          if (isOtherUser || isAlreadyCompleted || isClosedInDb || isExpiredLocal) {
            if (r.id || r.pin_code || r.pin) {
              useReservations.getState().removeActiveReservation(String(r.id || r.pin_code || r.pin));
            }
            continue;
          }

          if (legacyRow && !legacyRow.user_id) {
            // Reconciliar reserva huérfana reciente con el usuario actual en segundo plano
            supabase.from('reservations').update({ user_id: user.id }).eq('id', legacyRow.id).then(() => {});
          }

          if (pinKey) {
            mergedMap.set(pinKey, {
              ...r,
              ...(legacyRow || {}),
              id: legacyRow?.id || r.id,
              user_id: user.id,
              pin: legacyRow?.pin_code || r.pin_code || r.pin || '0000',
              pin_code: legacyRow?.pin_code || r.pin_code || r.pin || '0000',
              product_name:
                legacyRow?.product_name ||
                legacyRow?.products?.name ||
                r.product_name ||
                'Producto Apartado',
              product_image:
                r.product_image ||
                legacyRow?.image_url ||
                legacyRow?.products?.image_url ||
                undefined,
              store_name:
                r.store_name ||
                legacyRow?.store_name ||
                legacyRow?.stores?.name ||
                'Tienda Aura',
              store_address:
                r.store_address ||
                legacyRow?.stores?.address ||
                legacyRow?.stores?.zone ||
                undefined,
              store_whatsapp:
                r.store_whatsapp ||
                legacyRow?.stores?.whatsapp ||
                legacyRow?.stores?.owner_whatsapp ||
                undefined,
            });
          }
        }

        if (dbActive) {
          dbActive.forEach((r: any) => {
            if (r.aura_fee_mode === 'manadas' && Number(r.unlock_fee_usd || 0) > 0 && r.aura_fee_status !== 'paid') return;
            if (r.expires_at && new Date(r.expires_at).getTime() <= nowMs) return;
            const pinKey = String(r.pin_code || r.pin || r.id || '');
            if (!pinKey) return;
            const existing = mergedMap.get(pinKey);
            const precioUsd = Number(r.total_price || r.price_usd || existing?.price_usd || 0);
            const tasaAplicada = Number(r.bcv_rate || existing?.tasa || tasa || 0);
            mergedMap.set(pinKey, {
              ...existing,
              ...r,
              id: r.id || existing?.id,
              user_id: user.id,
              pin: r.pin_code || r.pin || existing?.pin || '0000',
              pin_code: r.pin_code || r.pin || existing?.pin_code || '0000',
              product_name:
                r.product_name ||
                r.products?.name ||
                existing?.product_name ||
                'Producto Apartado',
              product_image:
                existing?.product_image ||
                r.image_url ||
                r.products?.image_url ||
                undefined,
              store_name:
                r.store_name ||
                r.stores?.name ||
                existing?.store_name ||
                'Tienda Aura',
              store_address:
                existing?.store_address ||
                r.stores?.address ||
                r.stores?.zone ||
                undefined,
              store_whatsapp:
                existing?.store_whatsapp ||
                r.stores?.whatsapp ||
                r.stores?.owner_whatsapp ||
                undefined,
              price_usd: precioUsd,
              price_ves: tasaAplicada > 0 ? Number((precioUsd * tasaAplicada).toFixed(2)) : 0,
            });
          });
        }

        void actError;
        setActiveList(Array.from(mergedMap.values()));
        return;
      }

      // Modo invitado (sin sesión): cargar solo reservas locales sin user_id ajeno
      if (typeof window !== 'undefined') {
        const localScore = localStorage.getItem('aura_trust_score');
        if (localScore) setTrustScore(Number(localScore) || 100);
        setCompletedTickets(getCleanCompletedTickets());
      }

      const guestLocal = localActive.filter((r) => !r.user_id);
      const phoneSaved =
        typeof window !== 'undefined'
          ? (localStorage.getItem('aura_customer_phone') || '').trim()
          : '';

      if (!phoneSaved) {
        setActiveList(guestLocal);
        return;
      }

      const { data: dbGuestActive } = await supabase
        .from('reservations')
        .select('*')
        .is('user_id', null)
        .ilike('customer_phone', `%${phoneSaved}%`)
        .in('status', [
          'pending',
          'pendiente',
          'confirmed',
          'confirmada',
          'ultimo_par',
          'PENDING_STOCK_CHECK',
          'STOCK_VERIFIED',
          'QR_ACTIVE',
        ])
        .order('created_at', { ascending: false })
        .limit(20);

      const guestMap = new Map<string, any>();
      guestLocal.forEach((r) => {
        const pinKey = String(r.pin_code || r.pin || r.id || '');
        if (pinKey) guestMap.set(pinKey, r);
      });
      (dbGuestActive || []).forEach((r: any) => {
        const pinKey = String(r.pin_code || r.pin || r.id || '');
        if (!pinKey) return;
        const precioUsd = Number(r.total_price || r.price_usd || 0);
        const tasaAplicada = Number(r.bcv_rate || tasa || 0);
        guestMap.set(pinKey, {
          ...r,
          pin: r.pin_code || r.pin || '0000',
          product_name: r.product_name || 'Producto Apartado',
          price_usd: precioUsd,
          price_ves: tasaAplicada > 0 ? Number((precioUsd * tasaAplicada).toFixed(2)) : 0,
        });
      });
      setActiveList(Array.from(guestMap.values()));
    } catch {
      setActiveList([]);
    }
  }, [tasa]);

  useEffect(() => {
    loadUserData();

    const handleScoreUpdated = (e: any) => {
      if (e.detail?.score) {
        setTrustScore(e.detail.score);
      } else {
        loadUserData();
      }
    };

    const handleTicketCompleted = () => {
      loadUserData();
    };

    window.addEventListener('aura_trust_score_updated', handleScoreUpdated);
    window.addEventListener('aura_ticket_completed', handleTicketCompleted);
    window.addEventListener('aura_reservation_updated', handleTicketCompleted);

    return () => {
      window.removeEventListener('aura_trust_score_updated', handleScoreUpdated);
      window.removeEventListener('aura_ticket_completed', handleTicketCompleted);
      window.removeEventListener('aura_reservation_updated', handleTicketCompleted);
    };
  }, [loadUserData, storeActiveReservations.length]);

  // Suscripción Realtime filtrada estrictamente al usuario autenticado
  useEffect(() => {
    if (!currentUserId) return;

    const channel = supabase
      .channel(`pases_realtime_user_${currentUserId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'reservations',
          filter: `user_id=eq.${currentUserId}`,
        },
        () => {
          loadUserData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUserId, loadUserData]);

  // Sondeo de respaldo agrupado (1 sola consulta cada 30s solo si la pestaña está visible)
  useEffect(() => {
    if (activeList.length === 0) return;

    const checkBatch = async () => {
      if (document.visibilityState !== 'visible') return;
      const lista = activeListRef.current;
      if (lista.length === 0) return;

      const pins = Array.from(
        new Set(lista.map((p) => p.pin_code || p.pin).filter(Boolean).map(String))
      );
      if (pins.length === 0) return;

      try {
        let query = supabase.from('reservations').select('*').in('pin_code', pins);
        if (currentUserId) {
          query = query.eq('user_id', currentUserId);
        }
        const { data: filas } = await query;
        if (!filas || filas.length === 0) return;

        let requiereRecarga = false;
        for (const row of filas) {
          const pass = lista.find(
            (p) => (p.id && p.id === row.id) || (p.pin_code || p.pin) === row.pin_code
          );
          if (!pass) continue;

          if (
            row.status === 'COMPLETED_IN_STORE' ||
            row.status === 'completed' ||
            row.status === 'completada'
          ) {
            const completedRes = { ...pass, ...row, status: 'COMPLETED_IN_STORE' };
            recordCompletedPurchase(completedRes);
            removeActiveReservation(row.id || row.pin_code);
            requiereRecarga = true;
            window.dispatchEvent(new CustomEvent('aura_trust_score_updated'));
            window.dispatchEvent(
              new CustomEvent('aura_ticket_completed', { detail: { reservation: completedRes } })
            );
          } else if (
            row.status === 'ATTENDED_NO_SALE' ||
            row.status === 'cancelled' ||
            row.status === 'cancelada'
          ) {
            removeActiveReservation(row.id || row.pin_code);
            requiereRecarga = true;
          } else if (row.status !== pass.status) {
            requiereRecarga = true;
          }
        }

        if (requiereRecarga) {
          loadUserData();
        }
      } catch {}
    };

    const interval = setInterval(checkBatch, 30000);
    return () => clearInterval(interval);
  }, [activeList.length, currentUserId, loadUserData, removeActiveReservation]);

  const handleCancelPass = async (res: any) => {
    const targetPin = res.pin_code || res.pin;
    const targetId = res.id;
    const targetStoreId = res.store_id;
    const isValidUUID = Boolean(
      targetId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)
    );

    const isStep1Paid =
      res.aura_fee_status === 'paid' ||
      res.spidi_status === 'paid' ||
      Boolean(res.aura_fee_reference && res.aura_fee_reference !== 'Pendiente');

    const promptMsg = isStep1Paid
      ? `¿Deseas cancelar este apartado? La tarifa del 5% que pagaste se acreditará de inmediato a tu Billetera Aura.`
      : `¿Deseas cancelar esta reserva (#${targetPin})? El producto quedará disponible nuevamente para la tienda.`;

    if (!(await confirm({ title: 'Confirmar', message: promptMsg, danger: true }))) return;

    try {
      const updateData = isStep1Paid
        ? { status: 'cancelled', aura_fee_status: 'refunded_to_wallet' }
        : { status: 'cancelled' };

      if (isStep1Paid) {
        const feeToRefund = Number(
          res.unlock_fee_usd || (Number(res.price_usd || 0) * 0.05).toFixed(2)
        );
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: prof } = await supabase
            .from('profiles')
            .select('wallet_credit_usd')
            .eq('id', user.id)
            .maybeSingle();
          const currentCredit = Number(prof?.wallet_credit_usd || 0);
          await supabase
            .from('profiles')
            .update({ wallet_credit_usd: Number((currentCredit + feeToRefund).toFixed(2)) })
            .eq('id', user.id);
        }
      }

      if (isValidUUID) {
        await supabase.from('reservations').update(updateData).eq('id', targetId);
      } else if (targetPin) {
        let q = supabase.from('reservations').update(updateData).eq('pin_code', targetPin);
        if (targetStoreId) q = q.eq('store_id', targetStoreId);
        await q;
      }

      if (isStep1Paid) {
        window.dispatchEvent(new CustomEvent('aura_wallet_updated'));
        window.dispatchEvent(new CustomEvent('aura_trust_score_updated'));
        const feeToRefund = Number(
          res.unlock_fee_usd || (Number(res.price_usd || 0) * 0.05).toFixed(2)
        );
        toast.info(`✓ Reserva cancelada. Se han acreditado $${feeToRefund.toFixed(2)} USD a tu Billetera Aura.`);
      }
    } catch {}

    removeActiveReservation(targetId || targetPin);
    loadUserData();
  };

  const getRankInfo = (score: number) => {
    if (score >= 95) {
      return {
        name: 'Nivel Oro VIP',
        color: 'text-amber-400',
        border: 'border-slate-800',
        bg: 'bg-amber-950/20',
        bar: 'bg-gradient-to-r from-amber-400 to-yellow-300',
        dot: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]',
      };
    }
    if (score >= 80) {
      return {
        name: 'Nivel Plata',
        color: 'text-slate-200',
        border: 'border-slate-800',
        bg: 'bg-slate-900/40',
        bar: 'bg-gradient-to-r from-slate-400 to-slate-200',
        dot: 'bg-slate-300 shadow-[0_0_8px_rgba(203,213,225,0.9)]',
      };
    }
    return {
      name: 'Nivel Bronce',
      color: 'text-emerald-400',
      border: 'border-slate-800',
      bg: 'bg-slate-900/40',
      bar: 'bg-gradient-to-r from-teal-500 to-[#00ffb2]',
      dot: 'bg-emerald-400 shadow-[0_0_8px_rgba(0,255,178,0.9)]',
    };
  };

  const rank = getRankInfo(trustScore);
  const scorePercent = Math.min(100, Math.round((trustScore / 200) * 100));

  const repTone = trustScore >= 80 ? 'good' : trustScore >= 60 ? 'warn' : 'low';

  const uniqueCompletedTickets = completedTickets.filter((t, idx, arr) => {
    const pin = String(t.pin || t.pin_code || '').replace(/[^0-9]/g, '');
    const cleanPin = pin.length >= 4 ? pin.slice(-4) : pin || String(t.id || '');
    if (cleanPin) {
      return (
        idx ===
        arr.findIndex((other) => {
          const oPin = String(other.pin || other.pin_code || '').replace(/[^0-9]/g, '');
          const otherClean = oPin.length >= 4 ? oPin.slice(-4) : oPin || String(other.id || '');
          return otherClean === cleanPin;
        })
      );
    }
    return (
      idx ===
      arr.findIndex(
        (other) => other.product_name === t.product_name && other.store_name === t.store_name
      )
    );
  });

  return (
    <div className="aura-pases">
      {/* 1. Encabezado */}
      <header className="aura-pases__head">
        <div className="aura-pases__heading">
          <span className="aura-pases__icon-badge" aria-hidden="true">
            <Ticket size={16} />
          </span>
          <h2 className="aura-pases__title">Mis Pases</h2>
          {activeList.length > 0 && (
            <span className="aura-pases__count">{activeList.length}</span>
          )}
        </div>

        <button
          type="button"
          onClick={async () => {
            playTap();
            setIsRefreshing(true);
            await loadUserData();
            setIsRefreshing(false);
          }}
          disabled={isRefreshing}
          className="aura-pases__sync"
        >
          <RefreshCw size={12} className={isRefreshing ? 'aura-pases__spin' : ''} />
          <span>Actualizar</span>
        </button>
      </header>

      {/* 2. Pases activos o estado vacío */}
      {activeList.length > 0 ? (
        <div className="aura-pases-list">
          {activeList.map((pass) => {
            const targetPin = pass.pin_code || pass.pin || '0000';
            const priceUsd = Number(pass.price_usd || pass.total_price || 0);
            const tasaRef = Number(pass.bcv_rate || pass.tasa || tasa || 0);
            const priceVes =
              Number(pass.price_ves) > 0
                ? Number(pass.price_ves)
                : tasaRef > 0
                ? Number((priceUsd * tasaRef).toFixed(2))
                : 0;

            const isManada = pass.aura_fee_mode === 'manadas';
            const isStorePaidViaSpidi =
              pass.spidi_split_status === 'paid' ||
              pass.spidi_split_status === 'accredited' ||
              pass.spidi_store_status === 'paid' ||
              pass.spidi_store_status === 'accredited' ||
              Boolean(pass.payment_reference);
            const isTrueReadyTicket =
              pass.payment_type === 'reserva_3h' ||
              pass.current_step === 'OPTION_A_TICKET' ||
              pass.current_step === 'OPTION_B_CONFIRMED' ||
              isStorePaidViaSpidi;

            const isApartadoPendingPayment =
              (pass.payment_type === 'apartado_7d' ||
                pass.payment_type === 'apartado_15d' ||
                pass.current_step === 'OPTION_B_LAYAWAY') &&
              !pass.payment_reference &&
              pass.current_step !== 'OPTION_B_CONFIRMED';

            const isStockConfirmedWaitingChoice =
              !isTrueReadyTicket &&
              !isApartadoPendingPayment &&
              (pass.status === 'STOCK_VERIFIED' ||
                pass.status === 'confirmed' ||
                pass.status === 'confirmada' ||
                pass.status === 'ultimo_par');

            const isWaitingStock =
              pass.status === 'pending' ||
              pass.status === 'pendiente' ||
              pass.status === 'PENDING_STOCK_CHECK';

            const statusBadge = isTrueReadyTicket
              ? isManada
                ? { cls: 'aura-pass__status--violet', label: 'Manada · 24h' }
                : pass.payment_type === 'apartado_7d'
                ? { cls: 'aura-pass__status--indigo', label: 'Apartado · 7 días' }
                : { cls: 'aura-pass__status--emerald', label: 'Listo · 3h' }
              : isApartadoPendingPayment
              ? { cls: 'aura-pass__status--indigo', label: 'Pago pendiente' }
              : isStockConfirmedWaitingChoice
              ? { cls: 'aura-pass__status--emerald', label: 'Stock confirmado' }
              : isWaitingStock
              ? { cls: 'aura-pass__status--amber', label: 'Verificando stock' }
              : { cls: 'aura-pass__status--neutral', label: 'Activa' };

            const handleResume = () => {
              playTap();
              const productFromPass = {
                id: pass.product_id,
                name: pass.product_name,
                price: priceUsd,
                regular_price_usd: priceUsd,
                aura_price_usd: priceUsd,
                store_id: pass.store_id,
                imageUrl: pass.product_image || '',
                category: 'RETAIL_STANDARD' as const,
              };
              useReservations.getState().setActiveReservation(pass);
              window.dispatchEvent(
                new CustomEvent('aura_open_product', { detail: { product: productFromPass } })
              );
            };

            return (
              <article key={pass.id || targetPin} className="aura-pases-card">
                <div className="aura-pass__top">
                  <span className={`aura-pass__status ${statusBadge.cls}`}>
                    <span className="aura-pass__dot" />
                    {statusBadge.label}
                  </span>
                  <span className="aura-pass__pin-chip">#{targetPin}</span>
                </div>

                <div className="aura-pass__product">
                  <div className="aura-pass__thumb">
                    {pass.product_image ? (
                      <img src={pass.product_image} alt={pass.product_name} />
                    ) : (
                      <span className="aura-pass__thumb-fallback">Aura</span>
                    )}
                  </div>

                  <div className="aura-pass__meta">
                    <h3 className="aura-pass__name">{pass.product_name}</h3>
                    <div className="aura-pass__store">
                      <Store size={12} className="aura-text-emerald" />
                      <span>{pass.store_name}</span>
                    </div>
                    {isTrueReadyTicket && pass.store_address && (
                      <div className="aura-pass__addr">
                        <MapPin size={10} />
                        <span>{pass.store_address}</span>
                      </div>
                    )}
                  </div>

                  <div className="aura-pass__price">
                    <span className="aura-pass__usd">${priceUsd.toFixed(2)}</span>
                    {priceVes > 0 && (
                      <span className="aura-pass__ves">Bs. {priceVes.toLocaleString('es-VE')}</span>
                    )}
                  </div>
                </div>

                {isTrueReadyTicket && pass.spidi_transaction_url && (
                  <a
                    href={pass.spidi_transaction_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="aura-pass__resume"
                    style={{ textDecoration: 'none', marginBottom: 8 }}
                  >
                    <ExternalLink size={13} />
                    <span>Ver comprobante oficial SPIDI</span>
                  </a>
                )}

                {isTrueReadyTicket && (
                  <div className="aura-pass__qr-box">
                    <QRCodeView value={targetPin} size={124} />
                    <div>
                      <span className="aura-pass__pin-label">PIN en mostrador</span>
                      <span className="aura-pass__pin-big">#{targetPin}</span>
                    </div>
                    <div className="aura-pass__expiry">
                      <Clock size={12} className="aura-text-amber" />
                      <span>
                        {isManada
                          ? 'Válido 24h en mostrador'
                          : pass.payment_type === 'apartado_7d'
                          ? 'Guardado 7 días en depósito'
                          : 'Válido 3 horas en tienda'}
                      </span>
                    </div>
                  </div>
                )}

                {isStockConfirmedWaitingChoice && (
                  <div className="aura-pass__action-box aura-pass__action-box--emerald">
                    <div>
                      <h4 className="aura-pass__action-title">Stock confirmado en tienda</h4>
                      <p className="aura-pass__action-desc">
                        Elige retiro hoy gratis (3h) o apartado por 7 días.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleResume}
                      className="aura-pases-btn aura-pases-btn--primary aura-pases-btn--full"
                    >
                      <span>Elegir retiro</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                )}

                {isApartadoPendingPayment && (
                  <div className="aura-pass__action-box aura-pass__action-box--indigo">
                    <div>
                      <h4 className="aura-pass__action-title">Apartado en progreso</h4>
                      <div className="aura-pass__steps-row">
                        <span>
                          Paso 1 (5%):{' '}
                          <strong
                            className={
                              pass.aura_fee_status === 'paid'
                                ? 'aura-text-emerald'
                                : 'aura-text-amber'
                            }
                          >
                            {pass.aura_fee_status === 'paid' ? 'Pagado' : 'Pendiente'}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          Paso 2 (Tienda): <strong className="aura-text-amber">Pendiente</strong>
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleResume}
                      className="aura-pases-btn aura-pases-btn--indigo aura-pases-btn--full"
                    >
                      <span>Completar pago</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                )}

                {isWaitingStock && (
                  <div className="aura-pass__wait">
                    <span className="aura-pass__dot aura-text-amber" />
                    <span>{pass.store_name} está verificando el estante.</span>
                  </div>
                )}

                <div className="aura-pass__footer">
                  {pass.store_whatsapp ? (
                    <a
                      href={`https://wa.me/${String(pass.store_whatsapp).replace(/[^0-9]/g, '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="aura-pass__wa"
                    >
                      <span>WhatsApp tienda</span>
                      <ArrowRight size={12} />
                    </a>
                  ) : (
                    <span />
                  )}

                  <button
                    type="button"
                    onClick={() => handleCancelPass(pass)}
                    className="aura-pass__cancel"
                  >
                    {isApartadoPendingPayment && pass.aura_fee_status === 'paid'
                      ? 'Cancelar y reembolsar'
                      : 'Cancelar'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="aura-pases-card aura-pases-empty">
          <div className="aura-pases-empty__icon">
            <Ticket size={22} />
          </div>
          <h3 className="aura-pases-empty__title">Sin pases activos</h3>
          <p className="aura-pases-empty__desc">
            Aparta cualquier producto en Radar o Manadas sin pagar por adelantado.
          </p>
          <button
            type="button"
            onClick={() => {
              playTap();
              onExploreRadar();
            }}
            className="aura-pases-btn aura-pases-btn--primary"
          >
            Explorar Radar
          </button>
        </div>
      )}

      {/* 3. Reputación */}
      <section className={`aura-pases-card aura-rep--${repTone}`}>
        <div className="aura-rep__top">
          <div className="aura-rep__left">
            <div className="aura-rep__icon">
              <Award size={20} />
            </div>
            <div>
              <h3 className="aura-rep__rank">{rank.name}</h3>
              <span className="aura-rep__sub">Reputación Aura</span>
            </div>
          </div>

          <div className="aura-rep__score">
            <span className="aura-rep__num">{trustScore}</span>
            <span className="aura-rep__pts">PTS</span>
          </div>
        </div>

        <div className="aura-rep__bar">
          <div className="aura-rep__fill" style={{ width: `${scorePercent}%` }} />
        </div>

        <div className="aura-rep__foot">
          <span>Retiros a tiempo</span>
          <span className="aura-rep__bonus">+10 pts por retiro</span>
        </div>
      </section>

      {/* 4. Historial */}
      {uniqueCompletedTickets.length > 0 && (
        <section className="aura-pases-card">
          <div className="aura-history__head">
            <span className="aura-history__title">
              <CheckCircle2 size={14} className="aura-text-emerald" />
              Historial ({uniqueCompletedTickets.length})
            </span>
          </div>

          <div className="aura-history__list">
            {uniqueCompletedTickets.map((t, idx) => (
              <div key={idx} className="aura-history__item">
                <div className="aura-history__left">
                  <span className="aura-history__pin">#{t.pin}</span>
                  <div className="aura-history__info">
                    <h4 className="aura-history__name">{t.product_name}</h4>
                    <p className="aura-history__store">{t.store_name}</p>
                  </div>
                </div>
                <div className="aura-history__right">
                  <span className="aura-history__pts">+10 pts</span>
                  <span className="aura-history__amt">
                    ${(t.store_pay_balance_usd || t.price_usd || 0).toFixed(2)} USD
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Billetera */}
      <section className="aura-pases-card aura-wallet-bar">
        <div className="aura-wallet-bar__left">
          <div className="aura-rep__icon">
            <Wallet size={18} />
          </div>
          <div>
            <div className="aura-wallet-bar__title">Billetera Aura</div>
            <div className="aura-wallet-bar__sub">Saldo a favor y reembolsos</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            playTap();
            onOpenWallet();
          }}
          className="aura-pases-btn aura-pases-btn--secondary"
        >
          Ver saldo
        </button>
      </section>
    </div>
  );
}
