'use client';

import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { useEncargoStore } from '@/store/useEncargoStore';
import { useGameSound } from '@/hooks/useGameSound';
import { MessageSquarePlus as EncargoIcon, Sparkles, ChevronRight, X, Loader2, CheckCircle2 } from 'lucide-react';
import { useFeedback } from '@/components/ui/FeedbackProvider';

interface Props {
  hasActiveReservation?: boolean;
}

export default function EncargoFloatingCapsule({ hasActiveReservation = false }: Props) {
  const { confirm } = useFeedback();
  const { playTap, playSweep } = useGameSound();
  const {
    activeRequest,
    quotes,
    isPanelOpen,
    setIsPanelOpen,
    clearActiveEncargo,
    step,
    winnerReservation,
  } = useEncargoStore();

  useEffect(() => {
    const handleTicketFinished = () => {
      clearActiveEncargo();
    };
    window.addEventListener('aura_ticket_completed', handleTicketFinished);
    return () => window.removeEventListener('aura_ticket_completed', handleTicketFinished);
  }, [clearActiveEncargo]);

  if (!activeRequest || isPanelOpen) return null;

  const quoteCount = quotes.length;
  const isWinner = step === 'WINNER_REVEALED';

  return (
    <motion.div
      initial={{ opacity: 0, y: 14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 14, scale: 0.96 }}
      transition={{ duration: 0.22 }}
      className={`aura-capsule-wrap ${hasActiveReservation ? 'aura-capsule-wrap--raised' : ''}`}
    >
      <div
        onClick={() => {
          playSweep();
          setIsPanelOpen(true);
        }}
        className="aura-capsule"
      >
        <div className="aura-capsule__left">
          <div className="aura-capsule__icon">
            <EncargoIcon size={16} />
            {quoteCount > 0 && <span className="aura-capsule__dot" />}
          </div>
          <div className="aura-capsule__info">
            <div className="aura-capsule__row">
              <span className="aura-capsule__query">{activeRequest.query_text}</span>
              <span className="aura-capsule__tag">{isWinner ? 'Listo' : 'Encargo'}</span>
            </div>
            {isWinner ? (
              <span className="aura-capsule__status">
                <CheckCircle2 size={12} />
                PIN #{winnerReservation?.pin_code || winnerReservation?.pin || 'TICKET'}
              </span>
            ) : quoteCount > 0 ? (
              <span className="aura-capsule__status">
                <Sparkles size={12} />
                {quoteCount} {quoteCount === 1 ? 'oferta' : 'ofertas'}
              </span>
            ) : (
              <span className="aura-capsule__status aura-capsule__status--muted">
                <Loader2 size={12} className="ui-spin" />
                Buscando...
              </span>
            )}
          </div>
        </div>
        <div className="aura-capsule__right">
          <span className="aura-capsule__cta">
            <span>Ver</span>
            <ChevronRight size={13} />
          </span>
          <button
            type="button"
            onClick={async (e) => {
              e.stopPropagation();
              playTap();
              if (
                await confirm({
                  title: 'Cerrar búsqueda',
                  message: '¿Descartar esta búsqueda del Encargo?',
                  confirmText: 'Cerrar',
                  danger: true,
                })
              ) {
                clearActiveEncargo();
              }
            }}
            aria-label="Cerrar"
            className="ui-icon-btn"
            style={{ width: 28, height: 28 }}
          >
            <X size={13} />
          </button>
        </div>
      </div>
    </motion.div>
  );
}
