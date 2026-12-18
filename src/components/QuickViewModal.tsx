'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Star, X, Truck, ArrowRight, Store as StoreIcon, Users } from 'lucide-react';
import Link from 'next/link';
import { Product, Store } from '@/types';
import { calcularPrecioProducto } from '@/lib/precios';
import WaitlistModal from './WaitlistModal';

export interface QuickViewModalProps {
  product: Product | null;
  tasa?: number;
  isOpen: boolean;
  onClose: () => void;
  store?: Store;
  onSelectProduct?: (product: Product) => void;
}

export function QuickViewModal({
  product,
  tasa = 500,
  isOpen,
  onClose,
  store,
  onSelectProduct,
}: QuickViewModalProps) {
  const [waitlistOpen, setWaitlistOpen] = useState(false);

  if (!isOpen || !product || typeof document === 'undefined') return null;

  const isOutOfStock = typeof product.stock === 'number' && product.stock <= 0;
  const isLowStock = typeof product.stock === 'number' && product.stock > 0 && product.stock < 5;

  const {
    precioActualUsd: currentUSD,
    precioOriginalUsd: originalPriceUSD,
    porcentajeDescuento: displayDiscount,
    tieneDescuento: hasDiscount,
  } = calcularPrecioProducto(product);

  const priceVES = (currentUSD * tasa).toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const ratingFormatted = (product.rating || store?.rating || 5.0).toFixed(1);

  return createPortal(
    <div
      className="ui-modal-backdrop"
      onClick={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="aura-qv" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="ui-icon-btn aura-qv__close"
        >
          <X size={16} />
        </button>

        <div className="aura-qv__media">
          {hasDiscount && displayDiscount > 0 && (
            <span className="ui-mtag ui-mtag--sun aura-qv__badge">-{displayDiscount}%</span>
          )}
          <img
            src={product.imageUrl || product.image_url || '/placeholder.png'}
            alt={product.name}
            className={`aura-qv__img ${isOutOfStock ? 'aura-qv__img--out' : ''}`}
          />
        </div>

        <div className="aura-qv__body">
          <div className="ui-mrow">
            {store ? (
              <span className="ui-mprod__sub" style={{ margin: 0 }}>
                <StoreIcon size={13} style={{ color: 'var(--aura-sky)' }} />
                <strong>{store.name}</strong>
              </span>
            ) : (
              <span />
            )}
            <span className="ui-mtag ui-mtag--sun aura-num">
              <Star size={11} fill="currentColor" />
              {ratingFormatted}
            </span>
          </div>

          <h2 className="aura-qv__title">{product.name}</h2>

          <div className="ui-mstack ui-mstack--sm">
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
              <span className="aura-qv__price">${currentUSD.toFixed(2)}</span>
              {hasDiscount && originalPriceUSD > currentUSD && (
                <span className="aura-qv__old">${originalPriceUSD.toFixed(2)}</span>
              )}
            </div>
            <span className="aura-qv__ves">Bs. {priceVES}</span>
          </div>

          <div className="ui-mrow">
            <span
              className={`ui-status ${
                isOutOfStock ? 'ui-status--out' : isLowStock ? 'ui-status--low' : 'ui-status--ok'
              }`}
            >
              <span className="ui-status__dot" />
              {isOutOfStock
                ? 'Agotado'
                : isLowStock
                ? `Quedan ${product.stock}`
                : 'Disponible'}
            </span>

            {product.free_shipping && (
              <span className="ui-mtag ui-mtag--aurora">
                <Truck size={11} />
                Envío gratis
              </span>
            )}
          </div>

          {product.sizes && product.sizes.length > 0 && (
            <div className="ui-mopts">
              {product.sizes.map((size, idx) => (
                <span key={idx} className="ui-chip">
                  {size}
                </span>
              ))}
            </div>
          )}

          {product.description && <p className="aura-qv__desc">{product.description}</p>}

          <div className="aura-qv__foot">
            {isOutOfStock ? (
              <button
                type="button"
                onClick={() => setWaitlistOpen(true)}
                className="ui-btn ui-btn--sun"
              >
                <Users size={15} />
                <span>Fila de espera</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSelectProduct?.(product);
                }}
                className="ui-btn ui-btn--sky"
              >
                <span>Apartar</span>
                <ArrowRight size={16} />
              </button>
            )}

            <Link
              href={`/producto/${product.id}${product.store_id ? `?store=${product.store_id}` : ''}`}
              onClick={onClose}
              className="aura-qv__link"
            >
              Ver detalle completo
            </Link>
          </div>
        </div>
      </div>
      <WaitlistModal
        product={product}
        store={store}
        isOpen={waitlistOpen}
        onClose={() => setWaitlistOpen(false)}
      />
    </div>,
    document.body
  );
}
