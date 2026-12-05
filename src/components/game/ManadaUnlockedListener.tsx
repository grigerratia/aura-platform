'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, Ticket, Lock, X, ArrowRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Store, Reservation } from '@/types';
import { useGameSound } from '@/hooks/useGameSound';
import { useReservations } from '@/store/useReservations';

interface AvisoManadaLista {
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
  onOpenManada?: (groupId: string) => void;
}

export default function ManadaUnlockedListener({
  stores,
  tasa,
  onGoToPases,
  onOpenManada,
}: Props) {
  const { playAlertChime, playTap } = useGameSound();
  const { setActiveReservation } = useReservations();
  const [aviso, setAviso] = useState<AvisoManadaLista | null>(null);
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
      .channel(`manada_unlocked_${usuarioId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'manada_members',
          filter: `user_id=eq.${usuarioId}`,
        },
        async (payload: any) => {
          const nuevo = payload?.new;
          const viejo = payload?.old;
          if (!nuevo || nuevo.status !== 'CONFIRMED' || !nuevo.pin_code) return;
          if (viejo?.status === 'CONFIRMED') return;

          try {
            const { data: grupo } = await supabase
              .from('manada_groups')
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
              id: nuevo.reservation_id || `manada-${Date.now()}`,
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
              aura_fee_mode: 'manadas',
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
        initial={{ opacity: 0, y: -24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -20, scale: 0.96 }}
        className="fixed top-20 left-1/2 -translate-x-1/2 z-[9990] w-[94%] max-w-md select-none"
      >
        <div className="relative overflow-hidden rounded-2xl bg-[#050b16]/95 border border-violet-400/60 p-4 shadow-[0_16px_50px_rgba(0,0,0,0.85)] backdrop-blur-xl space-y-3">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-violet-400 to-[#00ffb2]" />

          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-400/40 text-[#00ffb2] flex items-center justify-center shrink-0">
                <Sparkles size={18} className="animate-pulse" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-black uppercase tracking-wider text-violet-300 block">
                  {requierePago
                    ? `¡Manada lista! Libera tu PIN ($${aviso.pendingAuraFee!.toFixed(2)} USD)`
                    : `¡Tu Manada se completó! • PIN #${aviso.pinCode}`}
                </span>
                <h4 className="text-xs sm:text-sm font-bold text-white truncate">
                  {aviso.productName}
                </h4>
                <p className="text-[11px] text-slate-300 truncate">
                  {aviso.storeName} • {aviso.units} ud(s) • ${aviso.totalUsd.toFixed(2)} USD
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setAviso(null)}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              playTap();
              const targetGroupId = aviso.groupId;
              setAviso(null);
              if (requierePago && onOpenManada && targetGroupId) {
                onOpenManada(targetGroupId);
              } else {
                onGoToPases();
              }
            }}
            className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-violet-500 via-indigo-500 to-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {requierePago ? (
              <>
                <Lock size={14} />
                <span>Liberar mi PIN (${aviso.pendingAuraFee!.toFixed(2)} USD)</span>
                <ArrowRight size={14} />
              </>
            ) : (
              <>
                <Ticket size={14} />
                <span>Ver mi PIN y QR en Mis Pases</span>
                <ArrowRight size={14} />
              </>
            )}
          </button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
