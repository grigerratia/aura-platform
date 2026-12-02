'use client';

import { useState } from 'react';
import { Product, Store } from '@/types';
import { Clock, Users } from 'lucide-react';
import ProductBottomSheet from '@/components/game/ProductBottomSheet';
import WaitlistModal from '@/components/WaitlistModal';
import SplitPaymentBreakdownCard from '@/components/SplitPaymentBreakdownCard';

interface Props {
  product: Product;
  store: Store;
  tasa: number;
}

export default function ProductActions({ product, store, tasa }: Props) {
  const [isReserveModalOpen, setIsReserveModalOpen] = useState(false);
  const [isWaitlistModalOpen, setIsWaitlistModalOpen] = useState(false);

  const isOutOfStock =
    product.stock_status === 'sold_out' ||
    (typeof product.stock === 'number' && product.stock <= 0);

  const productWithStore: Product = {
    ...product,
    store_id: product.store_id || store.id,
    storeId: product.storeId || store.id,
  };

  return (
    <div className="space-y-4">
      <SplitPaymentBreakdownCard product={product} tasa={tasa} />

      {isOutOfStock ? (
        <div className="space-y-2">
          <div className="p-3 bg-amber-950/30 rounded-2xl border border-amber-900/50 text-xs text-amber-300 flex items-center gap-2">
            <Users size={16} className="text-amber-400 shrink-0" />
            <span>
              Este producto se encuentra en <strong>Reserva Temporal</strong> o agotado para hoy.
            </span>
          </div>

          <button
            onClick={() => setIsWaitlistModalOpen(true)}
            className="cursor-pointer w-full bg-amber-500 hover:bg-amber-400 text-slate-950 py-4 rounded-2xl font-black text-sm shadow-lg shadow-amber-500/20 transition-all flex items-center justify-center gap-2 active:scale-98"
          >
            <Users size={18} />
            Anotarme en la Fila de Espera (Mismo Precio)
          </button>
        </div>
      ) : (
        <button
          onClick={() => setIsReserveModalOpen(true)}
          className="cursor-pointer w-full bg-gradient-to-r from-emerald-600 via-teal-500 to-[#00ffb2] hover:brightness-110 text-black py-4 rounded-2xl font-black text-base shadow-[0_0_25px_rgba(0,255,178,0.25)] transition-all transform active:scale-98 flex items-center justify-center gap-2"
        >
          <Clock size={20} />
          Apartar Producto (Reserva Garantizada)
        </button>
      )}

      <ProductBottomSheet
        product={isReserveModalOpen ? productWithStore : null}
        onClose={() => setIsReserveModalOpen(false)}
        onSuccessUnlock={() => setIsReserveModalOpen(false)}
        stores={[store]}
        tasa={tasa}
      />

      <WaitlistModal
        product={productWithStore}
        store={store}
        isOpen={isWaitlistModalOpen}
        onClose={() => setIsWaitlistModalOpen(false)}
      />
    </div>
  );
}
