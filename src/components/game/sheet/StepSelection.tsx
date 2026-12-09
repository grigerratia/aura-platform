'use client';
import { formatVes } from '@/lib/currency';

import Link from 'next/link';
import {
  Store as StoreIcon,
  MapPin,
  AlertTriangle,
  UserPlus,
  LogIn,
  ArrowRight,
  CreditCard,
} from 'lucide-react';
import { Product } from '@/types';

interface Props {
  product: Product;
  storeName: string;
  storeZone: string;
  acceptsCashea?: boolean;
  variantOptions: string[];
  variantLabel?: string;
  selectedVariant: string;
  onSelectVariant: (opt: string) => void;
  regularPrice: number;
  auraPrice: number;
  totalVES: number;
  isUserBlocked: boolean;
  userBlockReason: string;
  currentUserId: string | null;
  authLoading: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onRequestAvailability: () => void;
  playTap: () => void;
}

export default function StepSelection({
  product,
  storeName,
  storeZone,
  acceptsCashea = false,
  variantOptions,
  variantLabel,
  selectedVariant,
  onSelectVariant,
  regularPrice,
  auraPrice,
  totalVES,
  isUserBlocked,
  userBlockReason,
  currentUserId,
  authLoading,
  isSubmitting,
  onClose,
  onRequestAvailability,
  playTap,
}: Props) {
  const hasDiscount =
    regularPrice > auraPrice &&
    Boolean(product.has_discount || (product.discount_percent && product.discount_percent > 0));

  return (
    <div className="aura-step">
      <div className="aura-sheet-product">
        <div className="aura-sheet-product__media">
          {product.imageUrl || product.image_url ? (
            <img
              src={product.imageUrl || product.image_url || ''}
              alt={product.name}
              className="aura-sheet-product__img"
            />
          ) : (
            <span className="aura-sheet-product__placeholder">Aura</span>
          )}
        </div>

        <div className="aura-sheet-product__info">
          <div className="aura-sheet-product__store">
            <StoreIcon size={13} />
            <span>{storeName}</span>
          </div>
          <h2 className="aura-sheet-product__title">{product.name}</h2>
          <div className="aura-sheet-product__zone">
            <MapPin size={11} />
            <span>{storeZone}</span>
          </div>
          {acceptsCashea && (
            <div className="aura-sheet-product__cashea">
              <CreditCard size={11} />
              <span>Acepta Cashea en caja</span>
            </div>
          )}
        </div>
      </div>

      {variantOptions.length > 1 && (
        <div className="aura-variants">
          <div className="aura-variants__label">
            <span>{variantLabel || 'Opción'}</span>
            <span className="aura-variants__selected">{selectedVariant}</span>
          </div>
          <div className="aura-variants__list">
            {variantOptions.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  playTap();
                  onSelectVariant(opt);
                }}
                className={`aura-variant-pill ${
                  selectedVariant === opt ? 'aura-variant-pill--active' : ''
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="aura-box aura-price-box">
        <div>
          <span className="aura-price-box__label">
            {hasDiscount ? 'Precio oferta' : 'Precio final'}
          </span>
          {hasDiscount && (
            <span className="aura-price-box__old">${regularPrice.toFixed(2)} USD</span>
          )}
        </div>
        <div className="aura-price-box__values">
          <span className="aura-price-box__usd">${auraPrice.toFixed(2)} USD</span>
          <span className="aura-price-box__ves">{formatVes(totalVES)}</span>
        </div>
      </div>

      {isUserBlocked && (
        <div className="aura-alert aura-alert--danger">
          <AlertTriangle size={16} />
          <div>
            <h4 className="aura-alert__title">Cuenta suspendida</h4>
            <p className="aura-alert__desc">
              {userBlockReason || 'Contacta a soporte de Aura para regularizar tu cuenta.'}
            </p>
          </div>
        </div>
      )}

      {!currentUserId && !authLoading ? (
        <div className="aura-box aura-sheet-auth">
          <p className="aura-sheet-auth__text">
            Inicia sesión para apartar este producto y generar tu reserva.
          </p>
          <div className="aura-sheet-actions aura-sheet-actions--row">
            <Link href="/registro" onClick={onClose} className="aura-sheet-btn aura-sheet-btn--primary">
              <UserPlus size={14} />
              <span>Crear cuenta</span>
            </Link>
            <Link href="/login" onClick={onClose} className="aura-sheet-btn aura-sheet-btn--secondary">
              <LogIn size={14} />
              <span>Entrar</span>
            </Link>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={isSubmitting || isUserBlocked}
          onClick={onRequestAvailability}
          className="aura-sheet-btn aura-sheet-btn--primary"
        >
          <span>{isSubmitting ? 'Preparando pase...' : 'Reservar o apartar'}</span>
          <ArrowRight size={16} />
        </button>
      )}
    </div>
  );
}
