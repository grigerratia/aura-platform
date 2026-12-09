'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, Ticket, Lock, X, ArrowRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Store, Reservation } from '@/types';
import { useGameSound } from '@/hooks/useGameSound';
import { useReservations } from '@/store/useReservations';

interface AvisoCirculoLista {
  id: string;
  groupId: string;
  pinCode: string;
  productName: string;
  storeName: string;
  units: number;
  totalUsd: number;
  pendingAuraFee?: number;
}

interface Props {
  stores: Store[];
  tasa: number;
  onGoToPases: () => void;
  onOpenCirculo?: (groupId: string) => void;
}

export default function CirculoUnlockedListener({
  stores,
  tasa,
  onGoToPases,
  onOpenCirculo,
}: Props) {
  const { playAlertChime, playTap } = useGameSound();
  const { setActiveReservation } = useReservations();
  const [aviso, setAviso] = useState<AvisoCirculoLista | null>(null);
  const [usuarioId, setUsuarioId] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    supabase.auth.getSession().then(({ data }) => {
      if (activo) setUsuarioId(data?.session?.user?.id || null);
    });
    return () => {
      activo = false;
    };
  }, []);

  useEffect(() => {
    if (!usuarioId) return;

    const canal = supabase
      .channel(`circulo_unlocked_${usuarioId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'circulo_members',
          filter: `user_id=eq.${usuarioId}`,
        },
        async (payload: any) => {
          const nuevo = payload?.new;
          const viejo = payload?.old;
          if (!nuevo || nuevo.status !== 'CONFIRMED' || !nuevo.pin_code) return;
          if (viejo?.status === 'CONFIRMED') return;

          try {
            const { data: grupo } = await supabase
              .from('circulo_groups')
              .select('*')
              .eq('id', nuevo.group_id)
              .maybeSingle();

            if (!grupo) return;

            const tienda = stores.find((s) => s.id === grupo.store_id);
            const nombreTienda = tienda?.name || 'Comercio Mayorista Aura';
            const totalUsd = Number(
              (Number(grupo.wholesale_price_usd || 0) * Number(nuevo.units_requested || 1)).toFixed(2)
            );

            let pendingFee = 0;
            if (nuevo.reservation_id) {
              const { data: resCheck } = await supabase
                .from('reservations')
                .select('unlock_fee_usd, aura_fee_status')
                .eq('id', nuevo.reservation_id)
                .maybeSingle();
              if (
                resCheck &&
                Number(resCheck.unlock_fee_usd || 0) > 0 &&
                resCheck.aura_fee_status !== 'paid'
              ) {
                pendingFee = Number(resCheck.unlock_fee_usd);
              }
            }

            if (pendingFee > 0) {
              playAlertChime();
              setAviso({
                id: nuevo.id,
                groupId: grupo.id,
                pinCode: '',
                productName: grupo.product_name,
                storeName: nombreTienda,
                units: Number(nuevo.units_requested || 1),
                totalUsd,
                pendingAuraFee: pendingFee,
              });
              return;
            }

            const reserva: Reservation = {
              id: nuevo.reservation_id || `circulo-${Date.now()}`,
              user_id: usuarioId,
              pin: nuevo.pin_code,
              pin_code: nuevo.pin_code,
              store_id: grupo.store_id,
              store_name: nombreTienda,
              store_whatsapp: String(tienda?.owner_whatsapp || tienda?.whatsapp || ''),
              store_address: tienda?.zone || tienda?.address || 'Cumaná, Sucre',
              product_id: grupo.product_id,
              product_name: grupo.product_name,
              product_image: grupo.product_image || undefined,
              selected_size: `${nuevo.units_requested} uds al mayor`,
              price_usd: totalUsd,
              total_price: totalUsd,
              unlock_fee_usd: 0,
              store_pay_balance_usd: totalUsd,
              price_ves: Math.round(totalUsd * (tasa || 1)),
              tasa,
              customer_name: nuevo.customer_name || 'Cliente Aura',
              customer_phone: nuevo.customer_phone || '',
              status: 'confirmed',
              payment_type: 'reserva_3h',
              aura_fee_mode: 'circulos',
              current_step: 'OPTION_A_TICKET',
              expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
              created_at: new Date().toISOString(),
            };

            setActiveReservation(reserva);
            playAlertChime();

            setAviso({
              id: nuevo.id,
              groupId: grupo.id,
              pinCode: nuevo.pin_code,
              productName: grupo.product_name,
              storeName: nombreTienda,
              units: Number(nuevo.units_requested || 1),
              totalUsd,
            });
          } catch {}
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(canal);
    };
  }, [usuarioId, stores, tasa, setActiveReservation, playAlertChime]);

  if (!aviso) return null;

  const requierePago = Boolean(aviso.pendingAuraFee && aviso.pendingAuraFee > 0);

  return (
    <AnimatePresence>
      <motion.div
        key={aviso.id}
        initial={{ opacity: 0, y: -18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -14, scale: 0.97 }}
        className="aura-alert-wrap"
      >
        <div className="aura-alert-card">
          <div className="aura-alert-card__top">
            <div className="aura-alert-card__left">
              <div className="aura-alert-card__icon">
                <Sparkles size={18} />
              </div>
              <div className="aura-alert-card__meta">
                <span className="aura-alert-card__kicker">
                  {requierePago
                    ? `Círculo lista · $${aviso.pendingAuraFee!.toFixed(2)} USD`
                    : `Círculo lista · PIN #${aviso.pinCode}`}
                </span>
                <h4 className="aura-alert-card__title">{aviso.productName}</h4>
                <p className="aura-alert-card__sub">
                  {aviso.storeName} · {aviso.units} ud · ${aviso.totalUsd.toFixed(2)} USD
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAviso(null)}
              aria-label="Cerrar"
              className="ui-icon-btn"
              style={{ width: 30, height: 30 }}
            >
              <X size={14} />
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              playTap();
              const targetGroupId = aviso.groupId;
              setAviso(null);
              if (requierePago && onOpenCirculo && targetGroupId) {
                onOpenCirculo(targetGroupId);
              } else {
                onGoToPases();
              }
            }}
            className="ui-btn ui-btn--celestial ui-btn--sm"
          >
            {requierePago ? (
              <>
                <Lock size={14} />
                <span>Liberar PIN (${aviso.pendingAuraFee!.toFixed(2)} USD)</span>
                <ArrowRight size={14} />
              </>
            ) : (
              <>
                <Ticket size={14} />
                <span>Ver PIN en Reservas</span>
                <ArrowRight size={14} />
              </>
            )}
          </button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
