'use client';

import { Loader2, X } from 'lucide-react';

interface Props {
  storeName: string;
  isSubmitting: boolean;
  onCancelOrder: () => void;
}

export default function StepWaiting({ storeName, isSubmitting, onCancelOrder }: Props) {
  return (
    <div className="aura-step aura-step--center">
      <div className="aura-status-icon aura-status-icon--waiting">
        <Loader2 size={26} className="aura-spin" />
      </div>

      <div className="aura-step__heading">
        <h3 className="aura-step__title">Consultando en {storeName}</h3>
        <p className="aura-step__subtitle">
          El mostrador recibió tu alerta y está verificando el estante en vivo.
        </p>
      </div>

      <div className="aura-live-pill">
        <span className="aura-live-dot" />
        <span>Esperando respuesta...</span>
      </div>

      <button
        type="button"
        onClick={onCancelOrder}
        disabled={isSubmitting}
        className="aura-sheet-btn aura-sheet-btn--danger"
      >
        <X size={14} />
        <span>Cancelar solicitud</span>
      </button>
    </div>
  );
}
