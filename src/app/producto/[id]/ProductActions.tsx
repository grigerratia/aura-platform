'use client';

import { useState, useEffect, useCallback } from 'react';
import { Product, Store } from '@/types';
import { Clock, Users, Lock, CheckCircle2 } from 'lucide-react';
import ProductBottomSheet from '@/components/game/ProductBottomSheet';
import CirculoJoinModal from '@/components/game/CirculoJoinModal';
import WaitlistModal from '@/components/WaitlistModal';
import { supabase } from '@/lib/supabase';
import {
  GrupoCirculo,
  MiembroCirculo,
  claveProductoCirculo,
  obtenerEstadoCirculos,
  formatearTiempoRestanteCirculo,
} from '@/lib/circulos';

interface Props {
  product: Product;
  store: Store;
  tasa: number;
  currentUSD: number;
  originalPriceUSD: number;
  displayDiscount: number;
  hasDiscount: boolean;
  initialMode: 'circulo' | 'individual';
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
  const [buyMode, setBuyMode] = useState<'circulo' | 'individual'>(
    hasWholesale && initialMode === 'circulo' ? 'circulo' : 'individual'
  );
  const primaryVariantOptions =
    product.variants?.[0]?.options && product.variants[0].options.length > 0
      ? product.variants[0].options
      : product.sizes && product.sizes.length > 0
      ? product.sizes
      : [];
  const primaryVariantLabel = product.variants?.[0]?.label || 'Talla';
  const [selectedVariant, setSelectedVariant] = useState<string>(primaryVariantOptions[0] || '');

  const [isReserveModalOpen, setIsReserveModalOpen] = useState(false);
  const [isCirculoModalOpen, setIsCirculoModalOpen] = useState(false);
  const [isWaitlistModalOpen, setIsWaitlistModalOpen] = useState(false);
  const [grupoCirculo, setGrupoCirculo] = useState<GrupoCirculo | undefined>(undefined);
  const [miembroCirculo, setMiembroCirculo] = useState<MiembroCirculo | undefined>(undefined);

  const isOutOfStock =
    product.stock_status === 'sold_out' ||
    (typeof product.stock === 'number' && product.stock <= 0);

  const productWithStore: Product = {
    ...product,
    store_id: product.store_id || store.id,
    storeId: product.storeId || store.id,
  };

  const cargarCirculo = useCallback(async () => {
    if (!hasWholesale) return;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const estado = await obtenerEstadoCirculos(session?.user?.id || null);
      const clave = claveProductoCirculo(productWithStore.store_id, product.id);
      const g = estado.gruposPorProducto[clave];
      setGrupoCirculo(g);
      setMiembroCirculo(g ? estado.miembrosPorGrupo[g.id] : undefined);
    } catch {}
  }, [hasWholesale, product.id, productWithStore.store_id]);

  useEffect(() => {
    cargarCirculo();
  }, [cargarCirculo]);

  const wholesalePrice = Number(product.wholesale_price_usd || currentUSD);
  const minUnits = Math.max(2, Number(grupoCirculo?.target_units || product.wholesale_min_units || 6));
  const joinedUnits = Number(grupoCirculo?.current_units || 0);
  const remaining = Math.max(0, minUnits - joinedUnits);
  const progressPct = Math.min(100, Math.round((joinedUnits / minUnits) * 100));
  const savingsUsd = Math.max(0, Number((originalPriceUSD - wholesalePrice).toFixed(2)));

  const desbloqueadaParaMi =
    grupoCirculo?.status === 'UNLOCKED' && Boolean(miembroCirculo?.pin_code);
  const pendientePagoAura =
    desbloqueadaParaMi &&
    Number(miembroCirculo?.unlock_fee_usd ?? 0) > 0 &&
    miembroCirculo?.aura_fee_status !== 'paid';

  const wholesaleVes = (wholesalePrice * tasa).toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const individualVes = (currentUSD * tasa).toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const circuloBtnText = pendientePagoAura
    ? 'Liberar PIN'
    : desbloqueadaParaMi
    ? `Ver PIN #${miembroCirculo?.pin_code}`
    : miembroCirculo
    ? `Mi cupo (${miembroCirculo.units_requested})`
    : joinedUnits > 0
    ? 'Unirme al círculo'
    : 'Abrir círculo';

  const circuloStateLabel = pendientePagoAura
    ? 'Meta lista'
    : desbloqueadaParaMi
    ? 'PIN activo'
    : joinedUnits === 0
    ? 'Nueva'
    : remaining === 1
    ? 'Falta 1'
    : grupoCirculo?.expires_at
    ? formatearTiempoRestanteCirculo(grupoCirculo.expires_at)
    : `Faltan ${remaining}`;

  return (
    <div className="pdp-buy">
      {hasWholesale && !isOutOfStock && (
        <div className="ui-segment" role="tablist" aria-label="Modalidad">
          <button
            type="button"
            role="tab"
            aria-selected={buyMode === 'circulo'}
            onClick={() => setBuyMode('circulo')}
            className={`ui-segment__btn ui-segment__btn--aurora ${
              buyMode === 'circulo' ? 'ui-segment__btn--active' : ''
            }`}
          >
            <span className="ui-segment__label">Círculo · {minUnits} uds</span>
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

      {buyMode === 'circulo' && hasWholesale && !isOutOfStock ? (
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

          <div className="pdp-circulo">
            <div className="pdp-circulo__row">
              <span className="pdp-circulo__left">
                <span>
                  {joinedUnits}/{minUnits}
                </span>
                {grupoCirculo?.participantes && grupoCirculo.participantes.length > 0 && (
                  <span className="pdp-avatars">
                    {grupoCirculo.participantes.slice(0, 4).map((part) => (
                      <span key={part.id} className="pdp-avatar" title={part.iniciales}>
                        {part.iniciales}
                      </span>
                    ))}
                  </span>
                )}
              </span>
              <span className="pdp-circulo__state">{circuloStateLabel}</span>
            </div>

            <div className="pdp-circulo__bar">
              <div className="pdp-circulo__fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsCirculoModalOpen(true)}
            className={`ui-btn ${pendientePagoAura ? 'ui-btn--celestial' : 'ui-btn--aurora'}`}
          >
            {pendientePagoAura ? (
              <Lock size={16} />
            ) : desbloqueadaParaMi ? (
              <CheckCircle2 size={16} />
            ) : (
              <Users size={16} />
            )}
            <span>{circuloBtnText}</span>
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

          {primaryVariantOptions.length > 0 && (
            <div className="pdp-section" style={{ marginBottom: 8 }}>
              <span className="pdp-section__title">{primaryVariantLabel}</span>
              <div className="pdp-chips">
                {primaryVariantOptions.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setSelectedVariant(opt)}
                    className={`ui-chip ${selectedVariant === opt ? 'ui-chip--active' : ''}`}
                    style={{
                      cursor: 'pointer',
                      borderColor: selectedVariant === opt ? 'var(--aura-sky)' : undefined,
                      fontWeight: selectedVariant === opt ? 700 : undefined,
                    }}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          )}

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
        onSuccessUnlock={() => {}}
        stores={[store]}
        tasa={tasa}
        initialVariant={selectedVariant || undefined}
      />

      <CirculoJoinModal
        producto={isCirculoModalOpen ? productWithStore : null}
        tienda={store}
        grupo={grupoCirculo}
        miembro={miembroCirculo}
        tasa={tasa}
        onClose={() => setIsCirculoModalOpen(false)}
        onActualizado={cargarCirculo}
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
