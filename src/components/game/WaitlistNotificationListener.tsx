'use client';

import { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BellRing, ArrowRight, X, Sparkles, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Product } from '@/types';
import { useGameSound } from '@/hooks/useGameSound';

interface AvisoRestock {
  id: string;
  store_id: string;
  product_id: string;
  store_product_id?: string | null;
  product_name: string;
  store_name?: string | null;
  selected_size?: string | null;
  frozen_price_usd?: number | null;
}

interface Props {
  onOpenRestockedProduct: (product: Product) => void;
}

export default function WaitlistNotificationListener({ onOpenRestockedProduct }: Props) {
  const { playAlertChime, playTap } = useGameSound();
  const [avisos, setAvisos] = useState<AvisoRestock[]>([]);
  const [abriendoId, setAbriendoId] = useState<string | null>(null);
  const [usuarioId, setUsuarioId] = useState<string | null>(null);
  const [telefonoGuardado, setTelefonoGuardado] = useState<string>('');

  const cargarNotificaciones = useCallback(async (uid: string | null, telefono: string) => {
    if (!uid && !telefono) return;

    try {
      let consulta = supabase
        .from('product_waitlist')
        .select('id, store_id, product_id, store_product_id, product_name, store_name, selected_size, frozen_price_usd')
        .eq('status', 'NOTIFIED')
        .order('notified_at', { ascending: false })
        .limit(5);

      if (uid && telefono) {
        consulta = consulta.or(`user_id.eq.${uid},customer_phone.ilike.%${telefono}%`);
      } else if (uid) {
        consulta = consulta.eq('user_id', uid);
      } else {
        consulta = consulta.ilike('customer_phone', `%${telefono}%`);
      }

      const { data } = await consulta;
      if (data && data.length > 0) {
        setAvisos((previos) => {
          const idsPrevios = new Set(previos.map((a) => a.id));
          const hayNuevo = data.some((d) => !idsPrevios.has(d.id));
          if (hayNuevo) playAlertChime();
          return data as AvisoRestock[];
        });
      }
    } catch {}
  }, [playAlertChime]);

  useEffect(() => {
    let activo = true;

    const iniciar = async () => {
      const tel =
        typeof window !== 'undefined'
          ? (localStorage.getItem('aura_customer_phone') || '').replace(/\D/g, '')
          : '';
      setTelefonoGuardado(tel);

      let uid: string | null = null;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        uid = session?.user?.id || null;
      } catch {}

      if (!activo) return;
      setUsuarioId(uid);
      await cargarNotificaciones(uid, tel);
    };

    iniciar();
    return () => {
      activo = false;
    };
  }, [cargarNotificaciones]);

  // Escucha Realtime en product_waitlist filtrada al usuario (o por teléfono si no tiene sesión)
  useEffect(() => {
    if (!usuarioId && !telefonoGuardado) return;

    const canal = supabase
      .channel(`waitlist_restock_${usuarioId || telefonoGuardado}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'product_waitlist',
          filter: usuarioId ? `user_id=eq.${usuarioId}` : undefined,
        },
        (payload: any) => {
          const fila = payload?.new;
          if (!fila || fila.status !== 'NOTIFIED') return;

          const coincideUsuario = usuarioId && fila.user_id === usuarioId;
          const telFila = String(fila.customer_phone || '').replace(/\D/g, '');
          const coincideTelefono = telefonoGuardado && telFila.includes(telefonoGuardado);

          if (!coincideUsuario && !coincideTelefono) return;

          playAlertChime();
          setAvisos((prev) => {
            if (prev.some((a) => a.id === fila.id)) return prev;
            return [fila as AvisoRestock, ...prev];
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(canal);
    };
  }, [usuarioId, telefonoGuardado, playAlertChime]);

  const marcarComoVisto = async (avisoId: string) => {
    playTap();
    setAvisos((prev) => prev.filter((a) => a.id !== avisoId));
    try {
      await supabase
        .from('product_waitlist')
        .update({ status: 'SEEN' })
        .eq('id', avisoId);
    } catch {}
  };

  const abrirProductoRepuesto = async (aviso: AvisoRestock) => {
    playTap();
    setAbriendoId(aviso.id);
    try {
      await supabase
        .from('product_waitlist')
        .update({ status: 'SEEN' })
        .eq('id', aviso.id);

      // Consultar el registro fresco de store_products + products para abrirlo aunque no estuviera en el listado inicial
      let consulta = supabase
        .from('store_products')
        .select('*, products(*)')
        .eq('store_id', aviso.store_id)
        .eq('product_id', aviso.product_id)
        .limit(1);

      if (aviso.store_product_id) {
        consulta = supabase
          .from('store_products')
          .select('*, products(*)')
          .eq('id', aviso.store_product_id)
          .limit(1);
      }

      const { data } = await consulta.maybeSingle();
      const rawProd: any = data?.products || {};
      const precio = Number(data?.price || aviso.frozen_price_usd || rawProd.price || 10);

      const productoListo: Product = {
        ...rawProd,
        id: rawProd.id || aviso.product_id,
        name: rawProd.name || aviso.product_name,
        store_id: aviso.store_id,
        store_product_id: data?.id || aviso.store_product_id || undefined,
        price: precio,
        regular_price_usd: Number(rawProd.regular_price_usd || precio),
        aura_price_usd: Number(rawProd.aura_price_usd || precio),
        stock: data?.stock ?? 1,
        is_active: true,
        sizes: rawProd.sizes || (aviso.selected_size ? [aviso.selected_size] : []),
        variants: rawProd.variants || [],
      };

      setAvisos((prev) => prev.filter((a) => a.id !== aviso.id));
      onOpenRestockedProduct(productoListo);
    } catch (err) {
      console.warn('Error abriendo producto repuesto:', err);
    } finally {
      setAbriendoId(null);
    }
  };

  const avisoActual = avisos[0];
  if (!avisoActual) return null;

  return (
    <AnimatePresence>
      <motion.div
        key={avisoActual.id}
        initial={{ opacity: 0, y: -24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -20, scale: 0.96 }}
        transition={{ duration: 0.25 }}
        className="fixed top-18 sm:top-20 left-1/2 -translate-x-1/2 z-50 w-[94%] max-w-md select-none"
      >
        <div className="relative overflow-hidden rounded-2xl bg-[#040c18]/95 border border-emerald-400/60 p-4 shadow-[0_16px_50px_rgba(0,0,0,0.85)] backdrop-blur-xl space-y-3">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[#00ffb2] to-transparent" />

          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-[#00ffb2] flex items-center justify-center shrink-0">
                <BellRing size={18} className="animate-bounce" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#00ffb2] flex items-center gap-1">
                  <Sparkles size={11} />
                  ¡Volvió el stock que esperabas!
                </span>
                <h4 className="text-xs sm:text-sm font-bold text-white leading-snug truncate">
                  {avisoActual.product_name}
                </h4>
                <p className="text-[11px] text-slate-300 truncate">
                  {avisoActual.store_name || 'Tienda Aliada'}
                  {avisoActual.frozen_price_usd ? ` • $${Number(avisoActual.frozen_price_usd).toFixed(2)} USD` : ''}
                  {avisoActual.selected_size ? ` • ${avisoActual.selected_size}` : ''}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => marcarComoVisto(avisoActual.id)}
              className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              title="Descartar aviso"
            >
              <X size={15} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={abriendoId === avisoActual.id}
              onClick={() => abrirProductoRepuesto(avisoActual)}
              className="flex-1 bg-gradient-to-r from-emerald-500 via-[#00ffb2] to-teal-400 hover:brightness-110 text-slate-950 font-black py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95 disabled:opacity-60"
            >
              {abriendoId === avisoActual.id ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <>
                  <span>Apartarlo ahora</span>
                  <ArrowRight size={14} />
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => marcarComoVisto(avisoActual.id)}
              className="px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 text-xs font-semibold border border-slate-800 cursor-pointer transition"
            >
              Luego
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
