'use client';

import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import './FeedbackProvider.css';

type ToastType = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

interface FeedbackContextValue {
  toast: {
    success: (message: string, durationMs?: number) => void;
    error: (message: string, durationMs?: number) => void;
    info: (message: string, durationMs?: number) => void;
  };
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const confirmResolverRef = useRef<((value: boolean) => void) | null>(null);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (type: ToastType, message: string, durationMs = 3800) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, message }]);
      if (durationMs > 0) {
        setTimeout(() => removeToast(id), durationMs);
      }
    },
    [removeToast]
  );

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmState({
        title: options.title ?? 'Confirmar acción',
        message: options.message,
        confirmText: options.confirmText ?? 'Confirmar',
        cancelText: options.cancelText ?? 'Cancelar',
        danger: options.danger ?? false,
      });
    });
  }, []);

  const handleConfirmChoice = useCallback((choice: boolean) => {
    setConfirmState(null);
    if (confirmResolverRef.current) {
      confirmResolverRef.current(choice);
      confirmResolverRef.current = null;
    }
  }, []);

  const value: FeedbackContextValue = {
    toast: {
      success: (msg, ms) => pushToast('success', msg, ms),
      error: (msg, ms) => pushToast('error', msg, ms),
      info: (msg, ms) => pushToast('info', msg, ms),
    },
    confirm,
  };

  return (
    <FeedbackContext.Provider value={value}>
      {children}

      {/* Contenedor de Toasts */}
      <div className="aura-toast-container" aria-live="polite" aria-atomic="true">
        {toasts.map((t) => (
          <div key={t.id} className={`aura-toast aura-toast--${t.type}`} role="status">
            <span className="aura-toast__icon" aria-hidden="true">
              {t.type === 'success' ? '✓' : t.type === 'error' ? '✕' : 'ℹ'}
            </span>
            <span className="aura-toast__msg">{t.message}</span>
            <button
              type="button"
              className="aura-toast__close"
              onClick={() => removeToast(t.id)}
              aria-label="Cerrar notificación"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {/* Modal de Confirmación */}
      {confirmState && (
        <div
          className="aura-confirm-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => handleConfirmChoice(false)}
        >
          <div className="aura-confirm-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="aura-confirm-title">{confirmState.title}</h3>
            <p className="aura-confirm-message">{confirmState.message}</p>
            <div className="aura-confirm-actions">
              <button
                type="button"
                className="aura-confirm-btn aura-confirm-btn--cancel"
                onClick={() => handleConfirmChoice(false)}
              >
                {confirmState.cancelText}
              </button>
              <button
                type="button"
                className={`aura-confirm-btn ${
                  confirmState.danger
                    ? 'aura-confirm-btn--danger'
                    : 'aura-confirm-btn--primary'
                }`}
                onClick={() => handleConfirmChoice(true)}
                autoFocus
              >
                {confirmState.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) {
    throw new Error('useFeedback debe usarse dentro de <FeedbackProvider>');
  }
  return ctx;
}
