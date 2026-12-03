'use client';

import { Check, AlertTriangle, ArrowRight, X } from 'lucide-react';

interface Props {
  storeName: string;
  stockConfirmationType: 'green' | 'yellow';
  selectedModality: 'option_a' | 'option_b';
  auraPrice: number;
  auraUnlockFeeUSD: number;
  deposit30USD: number | string;
  isSubmitting: boolean;
  onSelectOptionA: () => void;
  onSelectOptionB: () => void;
  onCancelOrder: () => void;
}

export default function StepStockConfirmed({
  storeName,
  stockConfirmationType,
  selectedModality,
  auraPrice,
  auraUnlockFeeUSD,
  deposit30USD,
  isSubmitting,
  onSelectOptionA,
  onSelectOptionB,
  onCancelOrder,
}: Props) {
  const depositFormatted = Number(deposit30USD).toFixed(2);
  const feeFormatted = Number(auraUnlockFeeUSD).toFixed(2);

  return (
    <div className="aura-step">
      <div
        className={`aura-alert ${
          stockConfirmationType === 'yellow' ? 'aura-alert--warning' : 'aura-alert--success'
        }`}
      >
        {stockConfirmationType === 'yellow' ? <AlertTriangle size={18} /> : <Check size={18} />}
        <div>
          <h4 className="aura-alert__title">
            {stockConfirmationType === 'yellow' ? 'Última unidad confirmada' : 'Stock confirmado'}
          </h4>
          <p className="aura-alert__desc">
            {storeName} reservó tu producto. Elige cómo quieres concretarlo.
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onSelectOptionA}
        className={`aura-option-card ${
          selectedModality === 'option_a' ? 'aura-option-card--selected' : ''
        }`}
      >
        <div className="aura-option-card__top">
          <div>
            <span className="aura-badge-pill">Gratis · 3 horas</span>
            <h4 className="aura-option-card__title">Retirar hoy en tienda</h4>
            <p className="aura-option-card__desc">
              Genera tu QR para revisar el producto en persona y pagarlo en caja.
            </p>
          </div>
          <div className="aura-option-card__price">
            <span className="aura-option-card__price-main">$0 hoy</span>
            <span className="aura-option-card__price-sub">${auraPrice.toFixed(2)} en caja</span>
          </div>
        </div>
        <div className="aura-option-card__cta">
          <span>Generar Ticket QR (3h)</span>
          <ArrowRight size={14} />
        </div>
      </button>

      <button
        type="button"
        onClick={onSelectOptionB}
        className="aura-option-card aura-option-card--indigo"
      >
        <div className="aura-option-card__top">
          <div>
            <span className="aura-badge-pill aura-badge-pill--indigo">Apartado · 7 días</span>
            <h4 className="aura-option-card__title">Apartado digital</h4>
            <p className="aura-option-card__desc">
              Desbloqueo Aura (${feeFormatted}) + inicial de ${depositFormatted} al comercio. Queda guardado 7 días.
            </p>
          </div>
          <div className="aura-option-card__price">
            <span className="aura-option-card__price-main">${depositFormatted}</span>
            <span className="aura-option-card__price-sub">inicial</span>
          </div>
        </div>
        <div className="aura-option-card__cta">
          <span>Iniciar apartado (2 pasos)</span>
          <ArrowRight size={14} />
        </div>
      </button>

      <button
        type="button"
        onClick={onCancelOrder}
        disabled={isSubmitting}
        className="aura-sheet-btn aura-sheet-btn--danger"
      >
        <X size={14} />
        <span>Cancelar y liberar producto</span>
      </button>
    </div>
  );
}
