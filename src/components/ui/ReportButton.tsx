'use client';

import { useState } from 'react';
import { Flag, X, CheckCircle2, AlertCircle, Loader2, ShieldAlert } from 'lucide-react';

const REPORT_REASONS = [
  { id: 'wrong_price_or_stock', label: 'Precio engañoso o producto inexistente' },
  { id: 'prohibited_item', label: 'Artículo prohibido, ilegal o falsificado' },
  { id: 'fake_or_scam', label: 'Posible estafa o comercio falso' },
  { id: 'offensive_content', label: 'Imágenes o texto ofensivo / inapropiado' },
  { id: 'other', label: 'Otro motivo' },
] as const;

interface ReportButtonProps {
  targetType: 'product' | 'store';
  targetId: string;
  targetName: string;
  storeId?: string;
  label?: string;
}

export default function ReportButton({
  targetType,
  targetId,
  targetName,
  storeId,
  label,
}: ReportButtonProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>('wrong_price_or_stock');
  const [details, setDetails] = useState('');
  const [contact, setContact] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const buttonText =
    label || (targetType === 'product' ? 'Reportar publicación' : 'Reportar tienda');

  const handleClose = () => {
    if (submitting) return;
    setOpen(false);
    setErrorMsg(null);
    if (submitted) {
      setSubmitted(false);
      setDetails('');
      setContact('');
      setReason('wrong_price_or_stock');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType,
          targetId,
          targetName,
          storeId,
          reason,
          details,
          reporterContact: contact,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || 'No se pudo enviar el reporte.');
      }
      setSubmitted(true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo enviar el reporte.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          background: 'transparent',
          border: 'none',
          padding: '6px 8px',
          borderRadius: 8,
          fontSize: '0.78rem',
          fontWeight: 600,
          color: '#6c7682',
          cursor: 'pointer',
        }}
      >
        <Flag size={13} />
        <span>{buttonText}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={buttonText}
          onClick={handleClose}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1200,
            background: 'rgba(15, 23, 42, 0.48)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 430,
              maxHeight: '90dvh',
              overflowY: 'auto',
              background: '#ffffff',
              color: '#2f3740',
              borderRadius: 20,
              padding: '1.5rem',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.22)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: '0.75rem',
                marginBottom: '1rem',
              }}
            >
              <div>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    color: '#a83c45',
                    marginBottom: 4,
                  }}
                >
                  <ShieldAlert size={13} />
                  <span>Moderación Aura</span>
                </div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
                  {buttonText}
                </h2>
                <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: '#6c7682' }}>
                  {targetName}
                </p>
              </div>

              <button
                type="button"
                onClick={handleClose}
                aria-label="Cerrar"
                style={{
                  background: '#f7f6f2',
                  border: 'none',
                  borderRadius: 10,
                  width: 32,
                  height: 32,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#4c5662',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <X size={16} />
              </button>
            </div>

            {submitted ? (
              <div style={{ textAlign: 'center', padding: '1rem 0.25rem' }}>
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    background: '#e6f5f3',
                    color: '#1b7369',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 12,
                  }}
                >
                  <CheckCircle2 size={24} />
                </div>
                <h3 style={{ margin: '0 0 6px', fontSize: '1.05rem', fontWeight: 800 }}>
                  ¡Gracias por avisarnos!
                </h3>
                <p style={{ margin: '0 0 18px', fontSize: '0.86rem', color: '#6c7682', lineHeight: 1.55 }}>
                  Recibimos tu reporte. Nuestro equipo de moderación revisará esta publicación y
                  tomará las medidas necesarias.
                </p>
                <button
                  type="button"
                  onClick={handleClose}
                  className="ui-btn ui-btn--celestial"
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  Entendido
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                {errorMsg && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8,
                      padding: '0.65rem 0.75rem',
                      borderRadius: 10,
                      background: '#fdecec',
                      color: '#a83c45',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                    }}
                  >
                    <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#4c5662' }}>
                    ¿Cuál es el problema?
                  </span>
                  {REPORT_REASONS.map((opt) => {
                    const selected = reason === opt.id;
                    return (
                      <label
                        key={opt.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 9,
                          padding: '0.6rem 0.75rem',
                          borderRadius: 10,
                          background: selected ? '#e9f4fc' : '#f7f6f2',
                          color: selected ? '#1b69a1' : '#2f3740',
                          fontSize: '0.84rem',
                          fontWeight: selected ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="radio"
                          name="report_reason"
                          value={opt.id}
                          checked={selected}
                          onChange={() => setReason(opt.id)}
                          style={{ accentColor: '#399ee6', cursor: 'pointer' }}
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>

                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      color: '#4c5662',
                      marginBottom: 4,
                    }}
                  >
                    Detalles adicionales (opcional)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    placeholder="Cuéntanos brevemente qué ocurrió o qué inconsistencia viste..."
                    style={{
                      width: '100%',
                      padding: '0.65rem 0.75rem',
                      borderRadius: 10,
                      background: '#f7f6f2',
                      border: '1px solid rgba(47, 55, 64, 0.12)',
                      fontSize: '0.84rem',
                      color: '#2f3740',
                      resize: 'vertical',
                    }}
                  />
                </div>

                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      color: '#4c5662',
                      marginBottom: 4,
                    }}
                  >
                    Correo o WhatsApp para seguimiento (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="tu@correo.com o 0414..."
                    style={{
                      width: '100%',
                      padding: '0.6rem 0.75rem',
                      borderRadius: 10,
                      background: '#f7f6f2',
                      border: '1px solid rgba(47, 55, 64, 0.12)',
                      fontSize: '0.84rem',
                      color: '#2f3740',
                    }}
                  />
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={handleClose}
                    disabled={submitting}
                    className="ui-btn ui-btn--soft"
                    style={{ flex: 1, justifyContent: 'center' }}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="ui-btn ui-btn--celestial"
                    style={{ flex: 1.4, justifyContent: 'center' }}
                  >
                    {submitting ? (
                      <>
                        <Loader2 size={15} className="ui-spin" />
                        <span>Enviando...</span>
                      </>
                    ) : (
                      <span>Enviar reporte</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
