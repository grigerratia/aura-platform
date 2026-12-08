'use client';

import { useRouter } from 'next/navigation';
import { Product } from '@/types';
import { useGameSound } from '@/hooks/useGameSound';
import { Zap, Flame, Users, Sparkles, MapPin, Star, Heart, ArrowRight, Clock, CreditCard } from 'lucide-react';
import { formatVes } from '@/lib/currency';
import { formatFlashCountdown } from '@/lib/flashDeals';
import './GameProductCard.css';

interface Props {
  product: Product;
  onSelect: (product: Product) => void;
  badgeType?: 'clearance' | 'last_units' | 'group' | 'discount';
  customBadge?: string;
  groupJoinedCount?: number;
  groupTargetCount?: number;
  storeName?: string;
  storeRating?: number;
  distanceFormatted?: string;
  isFavoriteProduct?: boolean;
  onToggleFavoriteProduct?: () => void;
  isFollowingStore?: boolean;
  onToggleFollowStore?: () => void;
  onSelectStore?: (storeId: string) => void;
  isFavoriteStore?: boolean;
  onToggleFavoriteStore?: () => void;
  hideDiscounts?: boolean;
  onViewDetails?: (product: Product) => void;
  nowMs?: number;
  tasa?: number;
  acceptsCashea?: boolean;
}

export default function GameProductCard({
  product,
  onSelect,
  customBadge,
  groupJoinedCount,
  groupTargetCount,
  storeName,
  storeRating,
  distanceFormatted,
  isFavoriteProduct,
  onToggleFavoriteProduct,
  isFollowingStore,
  onToggleFollowStore,
  onSelectStore,
  isFavoriteStore,
  onToggleFavoriteStore,
  hideDiscounts = false,
  onViewDetails,
  nowMs,
  tasa,
  acceptsCashea = false,
}: Props) {
  const router = useRouter();
  const { playTap } = useGameSound();

  const regularPrice = product.regular_price_usd || product.price;
  const auraPrice = product.aura_price_usd || product.price;


  const isFav = Boolean(isFavoriteProduct ?? isFavoriteStore);
  const flashCountdown =
    !hideDiscounts && product.discount_ends_at
      ? formatFlashCountdown(product.discount_ends_at, nowMs)
      : null;
  const stockNum = typeof product.stock === 'number' ? product.stock : null;

  const renderBadge = () => {
    if (customBadge) {
      return (
        <span className="aura-card__badge aura-card__badge--emerald">
          <Sparkles size={10} />
          {customBadge}
        </span>
      );
    }

    if (groupJoinedCount !== undefined && groupTargetCount !== undefined) {
      const remaining = Math.max(0, groupTargetCount - groupJoinedCount);
      return (
        <span className="aura-card__badge aura-card__badge--violet">
          <Users size={10} />
          {remaining <= 1 ? 'Falta 1' : `Faltan ${remaining}`}
        </span>
      );
    }

    if (stockNum !== null && stockNum > 0 && stockNum <= 2) {
      return (
        <span className="aura-card__badge aura-card__badge--rose">
          <Flame size={10} />
          {stockNum === 1 ? 'Última ud.' : `Quedan ${stockNum}`}
        </span>
      );
    }

    if (!hideDiscounts && product.discount_percent && product.discount_percent > 0) {
      return (
        <span className="aura-card__badge aura-card__badge--emerald">
          <Zap size={10} />
          -{product.discount_percent}%
        </span>
      );
    }

    return null;
  };

  const ctaLabel =
    groupJoinedCount !== undefined && groupTargetCount !== undefined
      ? 'Unirme'
      : 'Lo quiero';

  return (
    <article
      onClick={() => {
        playTap();
        if (onViewDetails) {
          onViewDetails(product);
        } else {
          const detailUrl = `/producto/${product.id}${product.store_id ? `?store=${product.store_id}` : ''}`;
          router.push(detailUrl);
        }
      }}
      className="aura-card"
    >
      <div className="aura-card__media">
        {renderBadge()}

        {(onToggleFavoriteProduct || onToggleFavoriteStore) && (
          <button
            type="button"
            aria-label={isFav ? 'Quitar de favoritos' : 'Guardar en favoritos'}
            onClick={(e) => {
              e.stopPropagation();
              playTap();
              if (onToggleFavoriteProduct) onToggleFavoriteProduct();
              else if (onToggleFavoriteStore) onToggleFavoriteStore();
            }}
            className="aura-card__fav"
          >
            <Heart size={14} className={isFav ? 'aura-card__heart--active' : ''} />
          </button>
        )}

        {product.imageUrl || product.image_url ? (
          <img
            src={product.imageUrl || product.image_url || ''}
            alt={product.name}
            loading="lazy"
            className="aura-card__img"
          />
        ) : (
          <div className="aura-card__placeholder">Aura</div>
        )}
      </div>

      <div className="aura-card__body">
        {(storeName || distanceFormatted || storeRating) && (
          <div className="aura-card__meta">
            {storeName && (
              <div className="aura-card__store-wrap">
                <span
                  onClick={
                    onSelectStore && product.store_id
                      ? (e) => {
                          e.stopPropagation();
                          playTap();
                          onSelectStore(product.store_id!);
                        }
                      : undefined
                  }
                  className={`aura-card__store ${
                    onSelectStore ? 'aura-card__store--clickable' : ''
                  }`}
                >
                  {storeName}
                </span>

                {onToggleFollowStore && (
                  <button
                    type="button"
                    aria-label={isFollowingStore ? `Dejar de seguir a ${storeName}` : `Seguir a ${storeName}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      playTap();
                      onToggleFollowStore();
                    }}
                    className={`aura-card__follow ${
                      isFollowingStore ? 'aura-card__follow--active' : ''
                    }`}
                  >
                    <span className="aura-card__follow-short">{isFollowingStore ? '✓' : '+'}</span>
                    <span className="aura-card__follow-full">
                      {isFollowingStore ? 'Siguiendo' : '+ Seguir'}
                    </span>
                  </button>
                )}
              </div>
            )}

            <div className="aura-card__stats">
              {distanceFormatted && (
                <span className="aura-card__stat">
                  <MapPin size={10} className="aura-card__icon-emerald" />
                  {distanceFormatted}
                </span>
              )}
              {storeRating !== undefined && storeRating > 0 && (
                <span className="aura-card__stat aura-card__stat--rating">
                  <Star size={10} className="aura-card__icon-star" />
                  {storeRating.toFixed(1)}
                </span>
              )}
            </div>
          </div>
        )}

        <h3 className="aura-card__title">{product.name}</h3>

        <div className="aura-card__price-row">
          {!hideDiscounts && regularPrice > auraPrice && (
            <span className="aura-card__price-old">${regularPrice.toFixed(2)}</span>
          )}
          <span className="aura-card__price">
            ${(hideDiscounts ? regularPrice : auraPrice).toFixed(2)}
          </span>
          <span className="aura-card__currency">USD</span>
        </div>

        {(tasa || acceptsCashea) && (
          <div className="aura-card__submeta">
            {tasa && tasa > 0 && (
              <span className="aura-card__ves">
                {formatVes((hideDiscounts ? regularPrice : auraPrice) * tasa)}
              </span>
            )}
            {acceptsCashea && (
              <span className="aura-card__cashea" title="Esta tienda acepta Cashea en caja">
                <CreditCard size={10} />
                Cashea
              </span>
            )}
          </div>
        )}

        {flashCountdown && (
          <div
            className={`aura-card__timer ${flashCountdown.urgent ? 'aura-card__timer--urgent' : ''}`}
            title="Tiempo restante de esta oferta"
          >
            <Clock size={11} />
            <span>Termina en {flashCountdown.text}</span>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          playTap();
          onSelect(product);
        }}
        className="aura-card__cta"
      >
        <span className="aura-card__cta-text">{ctaLabel}</span>
        <ArrowRight size={13} className="aura-card__cta-icon" />
      </button>
    </article>
  );
}
