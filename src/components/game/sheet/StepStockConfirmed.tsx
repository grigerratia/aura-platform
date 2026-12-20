'use client';

import { Check, AlertTriangle, ArrowRight, X } from 'lucide-react';

interface Props {
  storeName: string;
  stockConfirmationType: 'green' | 'yellow';
  selectedModality: 'option_a' | 'option_b';
  auraPrice: number;
  splitDepositTotalUSD: number;
  spidiEnabled?: boolean;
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
  splitDepositTotalUSD,
  spidiEnabled = true,
  isSubmitting,
  onSelectOptionA,
  onSelectOptionB,
  onCancelOrder,
}: Props) {
  const depositFormatted = Number(splitDepositTotalUSD).toFixed(2);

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
            {stockConfirmationType === 'yellow' ? 'Últimas unidades disponibles' : 'Disponible para retirar'}
          </h4>
          <p className="aura-alert__desc">
            {storeName} · Elige cómo concretar tu compra. Los datos exactos de contacto aparecen al confirmar tu reserva.
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onSelectOptionA}
        className={`aura-option-card ${
          selectedModality === 'option_a' || !spidiEnabled ? 'aura-option-card--selected' : ''
        }`}
      >
        <div className="aura-option-card__top">
          <div>
            <span className="aura-badge-pill">Gratis · 3 horas</span>
            <h4 className="aura-option-card__title">Retirar hoy en tienda</h4>
            <p className="aura-option-card__desc">
              Genera tu QR al instante, revisa el producto en persona y paga directo en caja.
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

      {spidiEnabled ? (
        <button
          type="button"
          onClick={onSelectOptionB}
          className="aura-option-card aura-option-card--indigo"
        >
          <div className="aura-option-card__top">
            <div>
              <span className="aura-badge-pill aura-badge-pill--indigo">1 solo pago · 7 días</span>
              <h4 className="aura-option-card__title">Apartar o comprar ahora</h4>
              <p className="aura-option-card__desc">
                Reserva por 7 días con una inicial o paga el total en una sola transacción segura por SPIDI.
              </p>
            </div>
            <div className="aura-option-card__price">
              <span className="aura-option-card__price-main">Desde ${depositFormatted}</span>
              <span className="aura-option-card__price-sub">pago único</span>
            </div>
          </div>
          <div className="aura-option-card__cta">
            <span>Continuar al pago único</span>
            <ArrowRight size={14} />
          </div>
        </button>
      ) : (
        <div
          aria-disabled="true"
          className="aura-option-card"
          style={{
            opacity: 0.62,
            cursor: 'not-allowed',
            pointerEvents: 'none',
          }}
        >
          <div className="aura-option-card__top">
            <div>
              <span className="aura-badge-pill">Próximamente en esta tienda</span>
              <h4 className="aura-option-card__title">Apartado online por 7 días</h4>
              <p className="aura-option-card__desc">
                Este comercio aún no tiene habilitado el pago online por SPIDI. Puedes reservar gratis por 3 horas y pagar directo en caja.
              </p>
            </div>
          </div>
        </div>
      )}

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
