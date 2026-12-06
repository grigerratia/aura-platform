'use client';

import { useState, useEffect, useCallback } from 'react';
import { Product, Store } from '@/types';
import { Clock, Users, Lock, CheckCircle2 } from 'lucide-react';
import ProductBottomSheet from '@/components/game/ProductBottomSheet';
import ManadaJoinModal from '@/components/game/ManadaJoinModal';
import WaitlistModal from '@/components/WaitlistModal';
import { supabase } from '@/lib/supabase';
import {
  GrupoManada,
  MiembroManada,
  claveProductoManada,
  obtenerEstadoManadas,
  formatearTiempoRestanteManada,
} from '@/lib/manadas';

interface Props {
  product: Product;
  store: Store;
  tasa: number;
  currentUSD: number;
  originalPriceUSD: number;
  displayDiscount: number;
  hasDiscount: boolean;
  initialMode: 'manada' | 'individual';
}

export default function ProductActions({
  product,
  store,
  tasa,
  currentUSD,
  originalPriceUSD,
  displayDiscount,
  hasDiscount,
  initialMode,
}: Props) {
  const hasWholesale = Boolean(product.is_wholesale && Number(product.wholesale_price_usd || 0) > 0);
  const [buyMode, setBuyMode] = useState<'manada' | 'individual'>(
    hasWholesale && initialMode === 'manada' ? 'manada' : hasWholesale ? 'manada' : 'individual'
  );

  const [isReserveModalOpen, setIsReserveModalOpen] = useState(false);
  const [isManadaModalOpen, setIsManadaModalOpen] = useState(false);
  const [isWaitlistModalOpen, setIsWaitlistModalOpen] = useState(false);
  const [grupoManada, setGrupoManada] = useState<GrupoManada | undefined>(undefined);
  const [miembroManada, setMiembroManada] = useState<MiembroManada | undefined>(undefined);

  const isOutOfStock =
    product.stock_status === 'sold_out' ||
    (typeof product.stock === 'number' && product.stock <= 0);

  const productWithStore: Product = {
    ...product,
    store_id: product.store_id || store.id,
    storeId: product.storeId || store.id,
  };

  const cargarManada = useCallback(async () => {
    if (!hasWholesale) return;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const estado = await obtenerEstadoManadas(session?.user?.id || null);
      const clave = claveProductoManada(productWithStore.store_id, product.id);
      const g = estado.gruposPorProducto[clave];
      setGrupoManada(g);
      setMiembroManada(g ? estado.miembrosPorGrupo[g.id] : undefined);
    } catch {}
  }, [hasWholesale, product.id, productWithStore.store_id]);

  useEffect(() => {
    cargarManada();
  }, [cargarManada]);

  const wholesalePrice = Number(product.wholesale_price_usd || currentUSD);
  const minUnits = Math.max(2, Number(grupoManada?.target_units || product.wholesale_min_units || 6));
  const joinedUnits = Number(grupoManada?.current_units || 0);
  const remaining = Math.max(0, minUnits - joinedUnits);
  const progressPct = Math.min(100, Math.round((joinedUnits / minUnits) * 100));
  const savingsUsd = Math.max(0, Number((originalPriceUSD - wholesalePrice).toFixed(2)));

  const desbloqueadaParaMi =
    grupoManada?.status === 'UNLOCKED' && Boolean(miembroManada?.pin_code);
  const pendientePagoAura =
    desbloqueadaParaMi &&
    Number(miembroManada?.unlock_fee_usd ?? 0) > 0 &&
    miembroManada?.aura_fee_status !== 'paid';

  const wholesaleVes = (wholesalePrice * tasa).toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const individualVes = (currentUSD * tasa).toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const manadaBtnText = pendientePagoAura
    ? 'Liberar PIN'
    : desbloqueadaParaMi
    ? `Ver PIN #${miembroManada?.pin_code}`
    : miembroManada
    ? `Mi cupo (${miembroManada.units_requested})`
    : joinedUnits > 0
    ? 'Unirme a la manada'
    : 'Abrir manada';

  const manadaStateLabel = pendientePagoAura
    ? 'Meta lista'
    : desbloqueadaParaMi
    ? 'PIN activo'
    : joinedUnits === 0
    ? 'Nueva'
    : remaining === 1
    ? 'Falta 1'
    : grupoManada?.expires_at
    ? formatearTiempoRestanteManada(grupoManada.expires_at)
    : `Faltan ${remaining}`;

  return (
    <div className="pdp-buy">
      {hasWholesale && !isOutOfStock && (
        <div className="ui-segment" role="tablist" aria-label="Modalidad">
          <button
            type="button"
            role="tab"
            aria-selected={buyMode === 'manada'}
            onClick={() => setBuyMode('manada')}
            className={`ui-segment__btn ui-segment__btn--aurora ${
              buyMode === 'manada' ? 'ui-segment__btn--active' : ''
            }`}
          >
            <span className="ui-segment__label">Manada · {minUnits} uds</span>
            <span className="ui-segment__price">${wholesalePrice.toFixed(2)}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={buyMode === 'individual'}
            onClick={() => setBuyMode('individual')}
            className={`ui-segment__btn ${
              buyMode === 'individual' ? 'ui-segment__btn--active' : ''
            }`}
          >
            <span className="ui-segment__label">Individual</span>
            <span className="ui-segment__price">${currentUSD.toFixed(2)}</span>
          </button>
        </div>
      )}

      {buyMode === 'manada' && hasWholesale && !isOutOfStock ? (
        <>
          <div className="pdp-price">
            <div className="pdp-price__row">
              <span className="pdp-price__main pdp-price__main--aurora">
                ${wholesalePrice.toFixed(2)}
              </span>
              <span className="pdp-price__unit">/ud</span>
              {originalPriceUSD > wholesalePrice && (
                <span className="pdp-price__old">${originalPriceUSD.toFixed(2)}</span>
              )}
              {savingsUsd > 0 && (
                <span className="pdp-price__pill pdp-price__pill--aurora">
                  -${savingsUsd.toFixed(2)}
                </span>
              )}
            </div>
            <span className="pdp-price__ves">Bs. {wholesaleVes}</span>
          </div>

          <div className="pdp-manada">
            <div className="pdp-manada__row">
              <span className="pdp-manada__left">
                <span>
                  {joinedUnits}/{minUnits}
                </span>
                {grupoManada?.participantes && grupoManada.participantes.length > 0 && (
                  <span className="pdp-avatars">
                    {grupoManada.participantes.slice(0, 4).map((part) => (
                      <span key={part.id} className="pdp-avatar" title={part.iniciales}>
                        {part.iniciales}
                      </span>
                    ))}
                  </span>
                )}
              </span>
              <span className="pdp-manada__state">{manadaStateLabel}</span>
            </div>

            <div className="pdp-manada__bar">
              <div className="pdp-manada__fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsManadaModalOpen(true)}
            className={`ui-btn ${pendientePagoAura ? 'ui-btn--celestial' : 'ui-btn--aurora'}`}
          >
            {pendientePagoAura ? (
              <Lock size={16} />
            ) : desbloqueadaParaMi ? (
              <CheckCircle2 size={16} />
            ) : (
              <Users size={16} />
            )}
            <span>{manadaBtnText}</span>
          </button>
        </>
      ) : (
        <>
          <div className="pdp-price">
            <div className="pdp-price__row">
              <span className="pdp-price__main">${currentUSD.toFixed(2)}</span>
              <span className="pdp-price__unit">USD</span>
              {hasDiscount && originalPriceUSD > currentUSD && (
                <>
                  <span className="pdp-price__old">${originalPriceUSD.toFixed(2)}</span>
                  <span className="pdp-price__pill pdp-price__pill--sun">
                    -{displayDiscount}%
                  </span>
                </>
              )}
            </div>
            <span className="pdp-price__ves">Bs. {individualVes}</span>
          </div>

          {isOutOfStock ? (
            <button
              type="button"
              onClick={() => setIsWaitlistModalOpen(true)}
              className="ui-btn ui-btn--sun"
            >
              <Users size={16} />
              <span>Fila de espera</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsReserveModalOpen(true)}
              className="ui-btn ui-btn--sky"
            >
              <Clock size={16} />
              <span>Apartar</span>
            </button>
          )}
        </>
      )}

      <ProductBottomSheet
        product={isReserveModalOpen ? productWithStore : null}
        onClose={() => setIsReserveModalOpen(false)}
        onSuccessUnlock={() => setIsReserveModalOpen(false)}
        stores={[store]}
        tasa={tasa}
      />

      <ManadaJoinModal
        producto={isManadaModalOpen ? productWithStore : null}
        tienda={store}
        grupo={grupoManada}
        miembro={miembroManada}
        tasa={tasa}
        onClose={() => setIsManadaModalOpen(false)}
        onActualizado={cargarManada}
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
