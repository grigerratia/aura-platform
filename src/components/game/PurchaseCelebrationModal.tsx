'use client';

import { createPortal } from 'react-dom';
import { useState } from 'react';
import { Reservation } from '@/types';
import { useGameSound } from '@/hooks/useGameSound';
import { CheckCircle2, ShieldCheck, Store, Award, Star, Ticket, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { getAuthHeaders } from '@/lib/clientAuth';
import { getReservationPointsDelta, resolveAuraLevel } from '@/lib/auraPoints';

interface Props {
  reservation: Reservation | null;
  trustScore: number;
  onClose: () => void;
  onViewPases: () => void;
}

export default function PurchaseCelebrationModal({
  reservation,
  trustScore,
  onClose,
  onViewPases,
}: Props) {
  const { playTap, playDustSnap } = useGameSound();

  const [selectedRating, setSelectedRating] = useState<number>(0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [isSubmittingRating, setIsSubmittingRating] = useState<boolean>(false);
  const [ratingSubmitted, setRatingSubmitted] = useState<boolean>(false);

  if (!reservation || typeof document === 'undefined') return null;

  const handleRateStore = async (rating: number) => {
    if (ratingSubmitted || isSubmittingRating || !reservation?.store_id) return;
    setSelectedRating(rating);
    setIsSubmittingRating(true);
    playTap();

    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          storeId: reservation.store_id,
          reservationId: reservation.id,
          pin: reservation.pin || reservation.pin_code,
          rating,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo guardar la calificación.');
      }

      const nuevoPromedio = Number(data?.rating || rating);
      const nuevoTotal = Number(data?.reviewsCount || 1);

      setRatingSubmitted(true);

      window.dispatchEvent(
        new CustomEvent('aura_store_rating_updated', {
          detail: {
            storeId: reservation.store_id,
            rating: nuevoPromedio,
            reviewsCount: nuevoTotal,
          },
        })
      );
    } catch (err) {
      console.error('Error al registrar calificación:', err);
    } finally {
      setIsSubmittingRating(false);
    }
  };

  const handleClose = () => {
    playDustSnap('fast');
    onClose();
  };

  const handleGoToPases = () => {
    playTap();
    onViewPases();
  };

  const levelInfo = resolveAuraLevel(trustScore);
  const earnedPoints = getReservationPointsDelta(reservation);
  const rankName = `Nivel ${levelInfo.name}`;
  const paidBalance = Number(
    reservation.price_usd || reservation.total_price || reservation.store_pay_balance_usd || 0
  );
  const pinCode = reservation.pin || reservation.pin_code;

  return createPortal(
    <div className="ui-modal-backdrop" onClick={handleClose}>
      <div className="ui-modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="ui-modal-head">
          <h2 className="ui-modal-title">Compra completada</h2>
          <button type="button" onClick={handleClose} aria-label="Cerrar" className="ui-icon-btn">
            <X size={16} />
          </button>
        </div>

        <div className="ui-modal-body ui-mstack">
          <div className="ui-mstack ui-mstack--sm ui-mstack--center">
            <span className="aura-celebrate__hero">
              <CheckCircle2 size={28} />
            </span>
            <h3 className="aura-celebrate__title">Retiro confirmado</h3>
            <p className="aura-celebrate__sub aura-num">PIN #{pinCode}</p>
          </div>

          {/* Reputación */}
          <div className="ui-mcard ui-mcard--aurora">
            <div className="ui-mrow">
              <div className="ui-mhead-left">
                <Award size={17} style={{ color: 'var(--aura-aurora-ink)' }} />
                <strong style={{ fontSize: '0.86rem' }}>{rankName}</strong>
              </div>
              <span className="ui-mtag ui-mtag--sky aura-num">+{earnedPoints} pts · {levelInfo.points} pts</span>
            </div>
            <div className="aura-celebrate__bar">
              <motion.div
                initial={{ width: `${Math.max(4, levelInfo.progressPct - 15)}%` }}
                animate={{ width: `${Math.max(6, levelInfo.progressPct)}%` }}
                transition={{ duration: 0.8, ease: 'easeOut' }}
                className="aura-celebrate__fill"
              />
            </div>
          </div>

          {/* Recibo */}
          <div className="ui-mcard">
            <div className="ui-mprod" style={{ padding: 0, background: 'transparent' }}>
              {reservation.product_image && (
                <img
                  src={reservation.product_image}
                  alt={reservation.product_name}
                  className="ui-mprod__img"
                />
              )}
              <div className="ui-mprod__info">
                <p className="ui-mprod__name">{reservation.product_name}</p>
                <div className="ui-mprod__sub">
                  <Store size={12} style={{ color: 'var(--aura-sky)' }} />
                  <span>{reservation.store_name}</span>
                </div>
              </div>
            </div>

            <hr className="ui-divider" />

            <div className="ui-mrow">
              <strong className="aura-num" style={{ fontSize: '1.05rem' }}>
                ${paidBalance.toFixed(2)} USD
              </strong>
              <span className="ui-mtag ui-mtag--aurora">
                <ShieldCheck size={12} />
                Entregado
              </span>
            </div>
          </div>

          {/* Calificación */}
          {reservation.store_id && (
            <div className="ui-mcard ui-mstack--center">
              <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                {ratingSubmitted ? 'Gracias por calificar' : `Califica a ${reservation.store_name}`}
              </span>

              {ratingSubmitted ? (
                <span className="ui-mtag ui-mtag--aurora">
                  <CheckCircle2 size={13} />
                  {selectedRating} / 5
                </span>
              ) : (
                <div className="aura-stars">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = (hoverRating || selectedRating) >= star;
                    return (
                      <button
                        key={star}
                        type="button"
                        disabled={isSubmittingRating}
                        onMouseEnter={() => setHoverRating(star)}
                        onMouseLeave={() => setHoverRating(0)}
                        onClick={() => handleRateStore(star)}
                        className={`aura-star-btn ${active ? 'aura-star-btn--on' : ''}`}
                        aria-label={`${star} estrellas`}
                      >
                        <Star size={24} fill={active ? 'currentColor' : 'none'} />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="ui-mstack ui-mstack--sm">
            <button type="button" onClick={handleGoToPases} className="ui-btn ui-btn--celestial">
              <Ticket size={15} />
              <span>Ver Reservas</span>
            </button>
            <button type="button" onClick={handleClose} className="ui-btn ui-btn--soft">
              Seguir explorando
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
