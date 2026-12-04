'use client';
import { createPortal } from 'react-dom';

import { useState, useEffect } from 'react';
import { Product, Store } from '@/types';
import { joinProductWaitlist } from '@/lib/reservations';
import { supabase } from '@/lib/supabase';
import { X, Users, Clock, CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import { useFeedback } from '@/components/ui/FeedbackProvider';

interface Props {
  product: Product;
  store?: Store;
  isOpen: boolean;
  onClose: () => void;
}

export default function WaitlistModal({ product, store, isOpen, onClose }: Props) {
  const { toast } = useFeedback();
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  const [selectedSize, setSelectedSize] = useState(product.sizes?.[0] || 'Única');
  const [loading, setLoading] = useState(false);
  const [successPosition, setSuccessPosition] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setSuccessPosition(null);
      return;
    }

    const cargarDatos = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;
        if (user) {
          setUserId(user.id);
          const { data: prof } = await supabase
            .from('profiles')
            .select('full_name, phone')
            .eq('id', user.id)
            .maybeSingle();
          if (prof?.full_name) setCustomerName(prof.full_name);
          if (prof?.phone) setCustomerPhone(prof.phone);
        } else if (typeof window !== 'undefined') {
          const nombre = localStorage.getItem('aura_customer_name') || '';
          const tel = localStorage.getItem('aura_customer_phone') || '';
          if (nombre) setCustomerName(nombre);
          if (tel) setCustomerPhone(tel);
        }
      } catch {}
    };

    cargarDatos();
  }, [isOpen]);

  if (!isOpen) return null;

  const precioCongelado = Number(product.aura_price_usd || product.price || 0);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !customerPhone.trim()) {
      toast.info('Ingresa tu nombre y WhatsApp.');
      return;
    }

    setLoading(true);
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('aura_customer_phone', customerPhone.trim());
      }

      const item = await joinProductWaitlist({
        productId: product.id,
        productName: product.name,
        storeId: product.store_id || store?.id || '',
        storeProductId: product.store_product_id || null,
        storeName: store?.name || 'Tienda Aliada',
        userId,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        selectedSize,
        frozenPriceUsd: precioCongelado,
      });

      setSuccessPosition(item.position);
    } catch {
      toast.error('No se pudo registrar. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  return typeof document !== 'undefined' ? createPortal((
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-md max-h-[calc(100dvh-2rem)] flex flex-col bg-[#040913] rounded-3xl shadow-2xl overflow-hidden border border-amber-500/35 text-white animate-in zoom-in-95 duration-200">
        <div className="shrink-0 bg-gradient-to-r from-amber-600/25 via-orange-600/20 to-[#040913] border-b border-amber-500/25 p-5 sm:p-6 flex justify-between items-start">
          <div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-xs font-bold uppercase tracking-wider mb-2 border border-amber-500/30">
              <Users size={13} /> Fila de Espera en Vivo
            </span>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
              Turno Prioritario
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              Te avisaremos al instante en la app cuando el comercio reponga stock.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer p-2 bg-slate-900/80 hover:bg-slate-800 rounded-full transition text-slate-300 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto min-h-0 flex-1">
        {successPosition !== null ? (
          <div className="p-6 text-center space-y-4">
            <div className="w-16 h-16 bg-emerald-500/15 border border-emerald-500/35 text-[#00ffb2] rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 size={36} />
            </div>
            <div>
              <h3 className="text-xl font-black text-white">¡Estás en la Fila!</h3>
              <p className="text-xs text-slate-300 mt-1">
                Tu posición en lista de espera: <strong className="text-[#00ffb2]">#{successPosition}</strong> para {product.name} ({selectedSize}).
              </p>
            </div>

            <div className="bg-[#020508] p-4 rounded-2xl border border-slate-800 text-xs text-slate-300 text-left space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-white">
                <Clock size={15} className="text-amber-400" />
                ¿Qué pasa ahora?
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Apenas {store?.name || 'la tienda'} reponga unidades o se libere el apartado actual, recibirás una alerta directa en Aura para apartarlo de primero.
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-110 text-slate-950 py-3 rounded-xl font-black text-xs transition cursor-pointer"
            >
              Entendido, volver a la tienda
            </button>
          </div>
        ) : (
          <form onSubmit={handleJoin} className="p-6 space-y-4 text-xs">
            <div className="flex items-center gap-3 p-3 bg-[#020508] rounded-2xl border border-slate-800">
              <img
                src={product.imageUrl || product.image_url || '/placeholder.png'}
                alt={product.name}
                className="w-12 h-12 object-contain rounded-xl bg-slate-950 p-1 border border-slate-800 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="font-bold text-white text-xs truncate">{product.name}</div>
                <div className="text-amber-300 font-semibold text-[11px] flex items-center gap-1 mt-0.5">
                  <Clock size={12} /> En Reserva Temporal • ${precioCongelado.toFixed(2)} USD
                </div>
              </div>
            </div>

            {product.sizes && product.sizes.length > 0 && (
              <div>
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                  Talla que buscas:
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {product.sizes.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setSelectedSize(sz)}
                      className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                        selectedSize === sz
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-300 block mb-1">
                  Tu Nombre y Apellido:
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Daniel Gómez"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full p-3 bg-[#020508] border border-slate-800 rounded-xl outline-none focus:border-amber-400 text-white text-xs font-medium"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-300 block mb-1">
                  WhatsApp para avisarte si se libera:
                </label>
                <input
                  type="tel"
                  required
                  placeholder="Ej: 04128765432"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full p-3 bg-[#020508] border border-slate-800 rounded-xl outline-none focus:border-amber-400 text-white text-xs font-medium"
                />
              </div>
            </div>

            <div className="bg-amber-950/30 p-3 rounded-xl border border-amber-500/25 text-amber-200 text-[11px] flex items-start gap-2">
              <Sparkles size={16} className="text-amber-400 shrink-0 mt-0.5" />
              <span>
                Cero sobreprecios: respetamos el mismo precio congelado apenas vuelva el stock.
              </span>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-r from-amber-500 to-orange-500 hover:brightness-110 text-slate-950 py-3.5 rounded-xl font-black text-xs shadow-lg shadow-amber-500/20 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="animate-spin" size={16} />
              ) : (
                <>
                  <Users size={16} />
                  Anotarme en la Fila de Espera
                </>
              )}
            </button>
          </form>
        )}
        </div>
      </div>
    </div>
  ), document.body) : null;
}
