'use client';

import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { MegaphoneQuote } from '@/types';
import { supabase } from '@/lib/supabase';
import { createMegaphoneRequest, acceptMegaphoneQuote } from '@/lib/megaphone';
import { AURA_OFFICIAL_CATEGORIES } from '@/lib/categories';
import { useMegaphoneStore } from '@/store/useMegaphoneStore';
import { useReservations } from '@/store/useReservations';
import { useGameSound } from '@/hooks/useGameSound';
import QRCodeView from '@/components/QRCodeView';
import {
  Megaphone,
  Clock,
  CheckCircle2,
  AlertCircle,
  X,
  Star,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Loader2,
  PlusCircle,
  UserPlus,
  LogIn,
} from 'lucide-react';

interface MegaphoneRadarPanelProps {
  bcvRate?: number;
}

export default function MegaphoneRadarPanel({ bcvRate = 1 }: MegaphoneRadarPanelProps) {
  const { confirm } = useFeedback();
  const { playTap, playSweep, playUnlockSuccess, playRadarPing } = useGameSound();

  const {
    activeRequest,
    quotes,
    isPanelOpen,
    setIsPanelOpen,
    step,
    setStep,
    winnerStore,
    winnerReservation,
    setActiveRequest,
    setWinner,
    clearActiveMegaphone,
    initialQuery,
    initialCategory,
  } = useMegaphoneStore();

  const [queryText, setQueryText] = useState(initialQuery || '');
  const [categoryId, setCategoryId] = useState(initialCategory || 'moda');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [acceptingQuoteId, setAcceptingQuoteId] = useState<string | null>(null);

  const [scanSecondsRemaining, setScanSecondsRemaining] = useState(1800);
  const [ticketSecondsRemaining, setTicketSecondsRemaining] = useState(10800);

  useEffect(() => {
    if (initialQuery) setQueryText(initialQuery);
    if (initialCategory) setCategoryId(initialCategory);
  }, [initialQuery, initialCategory]);

  useEffect(() => {
    if (!isPanelOpen) return;
    let mounted = true;
    const loadUser = async () => {
      setAuthLoading(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!mounted) return;
        if (user) {
          setCurrentUserId(user.id);
          const { data: prof } = await supabase
            .from('profiles')
            .select('full_name, phone')
            .eq('id', user.id)
            .maybeSingle();
          if (!mounted) return;
          setCustomerName(
            prof?.full_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'Cliente Aura'
          );
          setCustomerPhone(prof?.phone || user.phone || user.user_metadata?.phone || '');
        } else {
          setCurrentUserId(null);
        }
      } catch {
        if (mounted) setCurrentUserId(null);
      } finally {
        if (mounted) setAuthLoading(false);
      }
    };
    loadUser();
    return () => {
      mounted = false;
    };
  }, [isPanelOpen]);

  useEffect(() => {
    if (isPanelOpen) {
      playSweep();
      setErrorMsg(null);
    }
  }, [isPanelOpen, playSweep]);

  useEffect(() => {
    if (step !== 'SCANNING' || !activeRequest?.expires_at) return;
    const updateTimer = () => {
      const diffSec = Math.max(
        0,
        Math.floor((new Date(activeRequest.expires_at!).getTime() - Date.now()) / 1000)
      );
      setScanSecondsRemaining(diffSec);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [step, activeRequest]);

  useEffect(() => {
    if (step !== 'WINNER_REVEALED' || !winnerReservation?.expires_at) return;
    const updateTimer = () => {
      const diffSec = Math.max(
        0,
        Math.floor((new Date(winnerReservation.expires_at).getTime() - Date.now()) / 1000)
      );
      setTicketSecondsRemaining(diffSec);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [step, winnerReservation]);

  useEffect(() => {
    if (step !== 'WINNER_REVEALED' || !winnerReservation) return;

    const targetPin = winnerReservation.pin_code || winnerReservation.pin;
    const resId = winnerReservation.id;

    const handleTicketFinished = (e: any) => {
      const finishedRes = e.detail?.reservation;
      if (!finishedRes) return;
      const finishedPin = finishedRes.pin_code || finishedRes.pin;
      const finishedId = finishedRes.id;
      if (
        (targetPin && finishedPin && targetPin === finishedPin) ||
        (resId && finishedId && resId === finishedId)
      ) {
        playUnlockSuccess();
        clearActiveMegaphone();
        setIsPanelOpen(false);
      }
    };

    window.addEventListener('aura_ticket_completed', handleTicketFinished);

    const channel = supabase
      .channel(`megaphone_live_completion_${resId || targetPin || 'res'}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'reservations' },
        (payload) => {
          const updated = payload.new as any;
          if (
            (targetPin && updated.pin_code === targetPin) ||
            (resId && updated.id === resId)
          ) {
            if (
              updated.status === 'completed' ||
              updated.status === 'COMPLETED_IN_STORE' ||
              updated.status === 'completada'
            ) {
              playUnlockSuccess();
              window.dispatchEvent(
                new CustomEvent('aura_ticket_completed', { detail: { reservation: updated } })
              );
              clearActiveMegaphone();
              setIsPanelOpen(false);
            }
          }
        }
      )
      .subscribe();

    const pollInterval = setInterval(async () => {
      if (!targetPin && !resId) return;
      try {
        let query = supabase.from('reservations').select('id, pin_code, status');
        if (
          resId &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId)
        ) {
          query = query.eq('id', resId);
        } else if (targetPin) {
          query = query.eq('pin_code', targetPin);
        }
        const { data } = await query.maybeSingle();
        if (
          data &&
          (data.status === 'completed' ||
            data.status === 'COMPLETED_IN_STORE' ||
            data.status === 'completada')
        ) {
          playUnlockSuccess();
          window.dispatchEvent(
            new CustomEvent('aura_ticket_completed', { detail: { reservation: data } })
          );
          clearActiveMegaphone();
          setIsPanelOpen(false);
        }
      } catch {}
    }, 3000);

    return () => {
      window.removeEventListener('aura_ticket_completed', handleTicketFinished);
      supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [step, winnerReservation, playUnlockSuccess, clearActiveMegaphone, setIsPanelOpen]);

  const handleEmitMegaphone = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);

    if (!currentUserId) {
      setErrorMsg('Inicia sesión para lanzar una búsqueda con El Megáfono.');
      return;
    }

    const cleanQuery = queryText.trim();
    if (!cleanQuery) {
      setErrorMsg('Escribe qué estás buscando.');
      return;
    }

    setIsSubmitting(true);
    playTap();

    try {
      const res = await createMegaphoneRequest({
        userId: currentUserId,
        customerName: customerName || undefined,
        queryText: cleanQuery,
        categoryId,
        city: 'Cumaná',
        customerPhone: customerPhone || undefined,
      });

      if (!res.success || !res.request) {
        setErrorMsg(res.error || 'No se pudo emitir la señal.');
        setIsSubmitting(false);
        return;
      }

      setActiveRequest(res.request);
      playRadarPing();
    } catch (err: any) {
      setErrorMsg(err.message || 'Error de conexión.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAcceptQuote = async (quote: MegaphoneQuote) => {
    if (!currentUserId) {
      setErrorMsg('Inicia sesión para aceptar una cotización y generar tu pase.');
      return;
    }
    setAcceptingQuoteId(quote.id);
    playTap();
    setErrorMsg(null);

    try {
      const res = await acceptMegaphoneQuote({
        quoteId: quote.id,
        customerName: customerName || undefined,
        customerPhone: customerPhone || undefined,
        bcvRate,
      });

      if (!res.success || !res.revealedStore) {
        setErrorMsg(res.error || 'No se pudo confirmar la oferta.');
        setAcceptingQuoteId(null);
        return;
      }

      setWinner(res.revealedStore, res.reservation);
      if (res.reservation) {
        useReservations.getState().setActiveReservation(res.reservation);
      }
      playUnlockSuccess();
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al procesar la reserva.');
    } finally {
      setAcceptingQuoteId(null);
    }
  };

  const formatTime = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  if (!isPanelOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div className="ui-modal-backdrop" onClick={() => setIsPanelOpen(false)}>
      <div
        className="ui-modal-panel"
        style={{ maxWidth: 500 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ui-modal-head">
          <div className="ui-mhead-left">
            <span className="ui-mhead-icon ui-mhead-icon--sky">
              <Megaphone size={17} />
            </span>
            <h3 className="ui-modal-title">Megáfono</h3>
            <span className="ui-mtag ui-mtag--aurora">En vivo</span>
          </div>

          <div className="ui-mhead-right">
            {step === 'SCANNING' && (
              <button
                type="button"
                onClick={async () => {
                  playTap();
                  if (
                    await confirm({
                      title: 'Nueva búsqueda',
                      message: '¿Iniciar una nueva búsqueda con Megáfono?',
                      confirmText: 'Iniciar',
                    })
                  ) {
                    clearActiveMegaphone();
                    setStep('EMIT');
                  }
                }}
                className="ui-btn ui-btn--soft ui-btn--sm ui-btn--auto"
              >
                <PlusCircle size={13} />
                <span>Nueva</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                playTap();
                setIsPanelOpen(false);
              }}
              aria-label="Cerrar"
              className="ui-icon-btn"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="ui-modal-body ui-mstack">
          {errorMsg && (
            <div className="ui-merror">
              <AlertCircle size={15} />
              <span>{errorMsg}</span>
            </div>
          )}

          {step === 'EMIT' && !currentUserId && !authLoading && (
            <div className="ui-mstack" style={{ padding: '10px 0' }}>
              <p style={{ margin: 0, fontSize: '0.9rem', color: '#475569' }}>
                Inicia sesión para enviar tu solicitud a las tiendas afiliadas y recibir cotizaciones en tiempo real.
              </p>
              <div style={{ display: 'flex', gap: 10 }}>
                <Link
                  href="/registro"
                  onClick={() => setIsPanelOpen(false)}
                  className="ui-btn ui-btn--celestial"
                  style={{ flex: 1, textDecoration: 'none' }}
                >
                  <UserPlus size={15} />
                  <span>Crear cuenta</span>
                </Link>
                <Link
                  href="/login"
                  onClick={() => setIsPanelOpen(false)}
                  className="ui-btn ui-btn--soft"
                  style={{ flex: 1, textDecoration: 'none' }}
                >
                  <LogIn size={15} />
                  <span>Entrar</span>
                </Link>
              </div>
            </div>
          )}

          {step === 'EMIT' && (currentUserId || authLoading) && (
            <form onSubmit={handleEmitMegaphone} className="ui-mstack">
              <input
                type="text"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="¿Qué buscas? (ej: Pastillas de freno Corsa)"
                className="ui-input"
                maxLength={100}
                autoFocus
                required
              />

              <div className="aura-mega-cats">
                {AURA_OFFICIAL_CATEGORIES.map((cat) => {
                  const isSelected = categoryId === cat.id;
                  const IconComp = cat.icon;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        playTap();
                        setCategoryId(cat.id);
                      }}
                      className={`aura-mega-cat ${isSelected ? 'aura-mega-cat--active' : ''}`}
                    >
                      <IconComp size={14} style={{ flexShrink: 0 }} />
                      <span>{cat.name}</span>
                    </button>
                  );
                })}
              </div>

              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="WhatsApp (opcional)"
                className="ui-input"
              />

              <button type="submit" disabled={isSubmitting} className="ui-btn ui-btn--celestial">
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} className="ui-spin" />
                    <span>Enviando...</span>
                  </>
                ) : (
                  <>
                    <Megaphone size={16} />
                    <span>Emitir señal</span>
                  </>
                )}
              </button>
            </form>
          )}

          {step === 'SCANNING' && activeRequest && (
            <div className="ui-mstack">
              <div className="aura-mega-radar">
                <div className="aura-mega-sonar">
                  <motion.div
                    animate={{ scale: [1, 1.85], opacity: [0.55, 0] }}
                    transition={{ duration: 2, repeat: Infinity, ease: 'easeOut' }}
                    className="aura-mega-sonar__ring"
                  />
                  <div className="aura-mega-sonar__core">
                    <Megaphone size={20} />
                  </div>
                </div>

                <strong style={{ fontSize: '0.92rem' }}>{activeRequest.query_text}</strong>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.65rem',
                    fontSize: '0.78rem',
                    color: 'var(--aura-ink-secondary)',
                  }}
                  className="aura-num"
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Clock size={12} style={{ color: 'var(--aura-sky)' }} />
                    {formatTime(scanSecondsRemaining)}
                  </span>
                  <span>·</span>
                  <strong style={{ color: 'var(--aura-aurora-ink)' }}>
                    {quotes.length} {quotes.length === 1 ? 'oferta' : 'ofertas'}
                  </strong>
                </div>
              </div>

              {quotes.length === 0 ? (
                <div className="ui-mcard ui-mstack--center">
                  <Loader2 size={18} className="ui-spin" style={{ color: 'var(--aura-sky)' }} />
                  <span style={{ fontSize: '0.8rem', color: 'var(--aura-ink-muted)' }}>
                    Esperando respuestas...
                  </span>
                </div>
              ) : (
                <div className="ui-mstack ui-mstack--sm">
                  {quotes.map((quote) => {
                    const isAccepting = acceptingQuoteId === quote.id;
                    const sector = quote.store?.sector_zone || quote.store?.zone || 'Centro';
                    const rating = quote.store?.rating ?? 4.9;
                    const priceVes = (quote.price_usd * (bcvRate || 1)).toFixed(2);

                    return (
                      <div key={quote.id} className="aura-mega-quote">
                        <div className="ui-mrow" style={{ alignItems: 'flex-start' }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <ShieldCheck size={14} style={{ color: 'var(--aura-aurora)' }} />
                              <strong style={{ fontSize: '0.86rem' }}>{sector}</strong>
                              <span className="ui-mtag ui-mtag--sun aura-num">
                                <Star size={10} fill="currentColor" />
                                {rating}
                              </span>
                            </div>
                            {quote.quick_note && (
                              <p
                                style={{
                                  margin: '0.25rem 0 0',
                                  fontSize: '0.78rem',
                                  color: 'var(--aura-ink-secondary)',
                                }}
                              >
                                {quote.quick_note}
                              </p>
                            )}
                          </div>

                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <div className="aura-mega-quote__price">
                              ${quote.price_usd.toFixed(2)}
                            </div>
                            <div className="aura-mega-quote__ves">Bs. {priceVes}</div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleAcceptQuote(quote)}
                          disabled={Boolean(acceptingQuoteId)}
                          className="ui-btn ui-btn--sky ui-btn--sm"
                        >
                          {isAccepting ? (
                            <Loader2 size={14} className="ui-spin" />
                          ) : (
                            <>
                              <CheckCircle2 size={14} />
                              <span>Aceptar y reservar</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {step === 'WINNER_REVEALED' && winnerStore && winnerReservation && (
            <div className="ui-mstack">
              <div className="ui-mcard">
                <div className="ui-mrow">
                  <strong style={{ fontSize: '0.94rem' }}>{winnerStore.name}</strong>
                  {winnerStore.rating && (
                    <span className="ui-mtag ui-mtag--sun aura-num">
                      <Star size={10} fill="currentColor" />
                      {winnerStore.rating}
                    </span>
                  )}
                </div>
                <div className="ui-mprod__sub" style={{ margin: 0 }}>
                  <MapPin size={13} style={{ color: 'var(--aura-sky)' }} />
                  <span>{winnerStore.address || 'Centro de Cumaná'}</span>
                </div>

                {winnerStore.whatsapp && (
                  <a
                    href={`https://wa.me/${String(winnerStore.whatsapp).replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                      `Hola ${winnerStore.name}, acepté tu oferta de $${winnerReservation.total_price} en Aura. PIN #${winnerReservation.pin_code || winnerReservation.pin}.`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ui-btn ui-btn--aurora ui-btn--sm"
                  >
                    <MessageCircle size={14} />
                    <span>WhatsApp</span>
                  </a>
                )}
              </div>

              <div className="ui-mcard ui-mstack--center">
                <QRCodeView
                  value={winnerReservation.pin_code || winnerReservation.pin || '4821'}
                  size={128}
                />
                <div className="aura-mega-pin">
                  #{winnerReservation.pin_code || winnerReservation.pin}
                </div>
                <span className="ui-mtag ui-mtag--sun aura-num">
                  <Clock size={12} />
                  {formatTime(ticketSecondsRemaining)}
                </span>
              </div>

              <div className="ui-mactions">
                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    clearActiveMegaphone();
                  }}
                  className="ui-btn ui-btn--soft ui-btn--sm"
                >
                  Nueva
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    setIsPanelOpen(false);
                  }}
                  className="ui-btn ui-btn--sky ui-btn--sm"
                >
                  Listo
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
