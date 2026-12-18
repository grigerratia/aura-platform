'use client';

import { useFeedback } from '@/components/ui/FeedbackProvider';
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { getAuthHeaders } from '@/lib/clientAuth';
import { Store, EncargoRequest } from '@/types';
import { fetchOpenRequestsForStore, submitEncargoQuote } from '@/lib/encargo';
import { useGameSound } from '@/hooks/useGameSound';
import './EncargoMerchantWidget.css';
import {
  MessageSquarePlus as EncargoIcon,
  Radio,
  Clock,
  Send,
  Camera,
  CheckCircle2,
  AlertCircle,
  Zap,
  Sparkles,
  Crown,
  ChevronRight,
  Loader2,
  Check,
  X,
  ArrowUpRight,
  HelpCircle,
  RefreshCw,
  Ticket,
  ArrowRight,
} from 'lucide-react';

interface EncargoMerchantWidgetProps {
  store: Store;
  bcvRate?: number;
  onQuoteSubmitted?: (productId?: string) => void;
  onNavigateToReservations?: (pin?: string) => void;
}

export default function EncargoMerchantWidget({
  store,
  bcvRate = 1,
  onQuoteSubmitted,
  onNavigateToReservations,
}: EncargoMerchantWidgetProps) {
  const { toast } = useFeedback();
  const { playTap, playAlertChime, playUnlockSuccess } = useGameSound();

  const [requests, setRequests] = useState<(EncargoRequest & { alreadyQuoted?: boolean })[]>([]);
  const [acceptedQuotes, setAcceptedQuotes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [validatingQuoteId, setValidatingQuoteId] = useState<string | null>(null);

  // Formulario rápido por request_id
  const [activeFormRequestId, setActiveFormRequestId] = useState<string | null>(null);
  const [priceInput, setPriceInput] = useState<string>('');
  const [quickNote, setQuickNote] = useState<string>('');
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [publishToCatalog, setPublishToCatalog] = useState(false);
  const [initialStock, setInitialStock] = useState('1');
  const [submittingRequestId, setSubmittingRequestId] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Notificaciones de éxito o error
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Candado de Monetización: Modal de Upgrade a Plan Acelerador ($45)
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  // Estado de cuota
  const quotaUsed = store.encargo_quota_used ?? 0;
  const isBasicPlan = !store.plan_tier || store.plan_tier === 'VITRINA_20';
  const isUnlimited = store.plan_tier === 'ACELERADOR_45' || store.plan_tier === 'DOMINIO_80';

  // 1. Cargar solicitudes abiertas
  const loadRequests = useCallback(async () => {
    if (!store.id) return;
    try {
      const openList = await fetchOpenRequestsForStore(store.id, store.category);
      setRequests(openList);
    } catch (err) {
      console.warn('Error cargando solicitudes de Encargo:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [store.id, store.category]);

  // Cargar cotizaciones aceptadas recientemente
  const loadAcceptedQuotes = useCallback(async () => {
    if (!store.id) return;
    try {
      const { data } = await supabase
        .from('encargo_quotes')
        .select('*')
        .eq('store_id', store.id)
        .eq('status', 'ACCEPTED_BY_BUYER')
        .order('created_at', { ascending: false })
        .limit(10);

      if (data && data.length > 0) {
        const reqIds = data.map((d: any) => d.request_id);
        const { data: reqs } = await supabase
          .from('encargo_requests')
          .select('id, query_text')
          .in('id', reqIds);

        const reqMap = (reqs || []).reduce((acc: any, r: any) => {
          acc[r.id] = r.query_text;
          return acc;
        }, {});

        // Traer reservas recientes para vincular PIN exacto
        const { data: recentRes } = await supabase
          .from('reservations')
          .select('id, pin_code, status, total_price, customer_name, customer_phone, created_at')
          .eq('store_id', store.id)
          .order('created_at', { ascending: false })
          .limit(20);

        setAcceptedQuotes(data.map((d: any) => {
          let pin = d.pin_code;
          let matchedRes = (recentRes || []).find((r: any) => r.pin_code === d.pin_code);

          if (!pin && recentRes && recentRes.length > 0) {
            const qTime = new Date(d.created_at).getTime();
            matchedRes = (recentRes || []).find((r: any) => {
              const rTime = new Date(r.created_at).getTime();
              return Math.abs(rTime - qTime) < 120 * 60 * 1000 && Math.abs(Number(r.total_price) - Number(d.price_usd)) < 0.1;
            });
            if (matchedRes) {
              pin = matchedRes.pin_code;
            }
          }

          return {
            ...d,
            pin_code: pin || matchedRes?.pin_code || '',
            reservation_id: matchedRes?.id || null,
            query_text: reqMap[d.request_id] || 'Artículo Consultado',
            is_completed: matchedRes?.status === 'completed' || matchedRes?.status === 'COMPLETED_IN_STORE',
          };
        }));
      } else {
        setAcceptedQuotes([]);
      }
    } catch (err) {
      console.warn('Error cargando cotizaciones aceptadas:', err);
    }
  }, [store.id]);

  // Validar y entregar directamente desde El Encargo
  const handleDirectValidate = async (quote: any) => {
    setValidatingQuoteId(quote.id);
    playTap();
    try {
      const pinToValidate = quote.pin_code;
      const resId = quote.reservation_id;

      // 1. Completar reserva en servidor para acreditar Puntos Aura de forma atómica
      const apiRes = await fetch('/api/mostrador/action', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'complete_sale',
          storeId: store.id,
          reservationId:
            resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId)
              ? resId
              : undefined,
          pin: pinToValidate && pinToValidate !== 'TICKET' ? pinToValidate : undefined,
        }),
      });
      const apiData = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok || !apiData?.success) {
        throw new Error(apiData?.error || 'No se pudo validar la entrega en el servidor.');
      }

      // 2. Actualizar estado de la cotización para archivarla
      try {
        await supabase.from('encargo_quotes').update({ status: 'COMPLETED' }).eq('id', quote.id);
      } catch {
        await supabase.from('encargo_quotes').update({ status: 'REJECTED' }).eq('id', quote.id);
      }

      // 3. Disparar evento para clientes en vivo
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('aura_ticket_completed', {
          detail: { reservation: { pin_code: pinToValidate, id: resId, status: 'completed' } }
        }));
      }

      playUnlockSuccess();
      setSuccessMessage(`✓ ¡PIN #${pinToValidate || 'TICKET'} validado! Venta cobrada y producto entregado.`);
      await loadAcceptedQuotes();
    } catch (err: any) {
      setErrorMessage('Error al validar entrega: ' + (err.message || 'Error desconocido'));
    } finally {
      setValidatingQuoteId(null);
    }
  };

  // Descartar/archivar cotización aceptada
  const handleDismissQuote = async (quoteId: string) => {
    playTap();
    try {
      try {
        await supabase.from('encargo_quotes').update({ status: 'REJECTED' }).eq('id', quoteId);
      } catch {
        await supabase.from('encargo_quotes').update({ status: 'CANCELLED' }).eq('id', quoteId);
      }
      setAcceptedQuotes((prev) => prev.filter((q) => q.id !== quoteId));
      setSuccessMessage('✓ Cotización archivada.');
    } catch (err: any) {
      console.warn('Error al descartar cotización:', err);
    }
  };

  useEffect(() => {
    loadRequests();
    loadAcceptedQuotes();
  }, [loadRequests, loadAcceptedQuotes]);

  // 2. Suscripción Realtime en Supabase a la tabla encargo_requests y encargo_quotes
  useEffect(() => {
    if (!store.id) return;

    const channel = supabase
      .channel(`encargo_merchant_live_${store.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'encargo_requests',
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const newReq = payload.new as EncargoRequest;
            if (newReq.status === 'OPEN') {
              playAlertChime();
            }
          }
          loadRequests();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'encargo_quotes',
          filter: `store_id=eq.${store.id}`,
        },
        (payload) => {
          const q = payload.new as any;
          if (q && q.status === 'ACCEPTED_BY_BUYER') {
            playAlertChime();
            loadAcceptedQuotes();
          }
        }
      )
      .subscribe();

    // Sondeo de respaldo cada 3 segundos (igual que en reservas de mostrador)
    const pollInterval = setInterval(() => {
      loadRequests();
      loadAcceptedQuotes();
    }, 3000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [store.id, loadRequests, loadAcceptedQuotes, playAlertChime]);

  // Sugerencias rápidas de notas
  const noteSuggestions = [
    'Disponible para entrega inmediata',
    'Original con garantía',
    'Varios modelos en vitrina',
    'Excelente calidad garantizada',
  ];

  // Subida opcional de foto de producto
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Selecciona una imagen válida.');
      return;
    }

    setUploadingImage(true);
    try {
      const ext = file.name.split('.').pop() || 'jpg';
      const cleanPath = `encargo/${store.id}/${Date.now()}.${ext}`;

      const { data, error } = await supabase.storage
        .from('product-images')
        .upload(cleanPath, file, { upsert: true });

      if (error) {
        // Fallback resiliente a FileReader si el bucket tiene restricciones
        const reader = new FileReader();
        reader.onload = (event) => {
          if (event.target?.result) {
            setPhotoUrl(event.target.result as string);
          }
        };
        reader.readAsDataURL(file);
      } else {
        const { data: publicUrlData } = supabase.storage
          .from('product-images')
          .getPublicUrl(cleanPath);

        if (publicUrlData?.publicUrl) {
          setPhotoUrl(publicUrlData.publicUrl);
        }
      }
    } catch (err: any) {
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          setPhotoUrl(event.target.result as string);
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setUploadingImage(false);
    }
  };

  // Envío ultra-rápido de cotización (3 segundos)
  const handleSubmitQuote = async (requestId: string) => {
    setErrorMessage(null);
    setSuccessMessage(null);

    const priceNum = parseFloat(priceInput);
    if (isNaN(priceNum) || priceNum <= 0) {
      setErrorMessage('Ingresa un precio válido en dólares ($ USD).');
      return;
    }

    // Verificar límite antes de enviar
    if (isBasicPlan && quotaUsed >= 5) {
      setShowUpgradeModal(true);
      return;
    }

    setSubmittingRequestId(requestId);
    playTap();

    try {
      const res = await submitEncargoQuote({
        requestId,
        storeId: store.id,
        priceUsd: priceNum,
        quickNote: quickNote.trim(),
        photoUrl: photoUrl || undefined,
        publishToCatalog,
        initialStock: publishToCatalog ? Math.max(1, parseInt(initialStock, 10) || 1) : undefined,
      });

      if (!res.success) {
        if (res.quotaExceeded) {
          setShowUpgradeModal(true);
        } else {
          setErrorMessage(res.error || 'No se pudo enviar la cotización.');
        }
        return;
      }

      playUnlockSuccess();
      setSuccessMessage('✓ ¡Cotización enviada en 3 segundos! Se auto-alimentó tu catálogo.');

      // Limpiar formulario
      setActiveFormRequestId(null);
      setPriceInput('');
      setQuickNote('');
      setPhotoUrl('');
      setPublishToCatalog(false);
      setInitialStock('1');

      // Recargar solicitudes para reflejar estado
      await loadRequests();

      if (onQuoteSubmitted) {
        onQuoteSubmitted(res.autoSeededProductId);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Error al cotizar.');
    } finally {
      setSubmittingRequestId(null);
    }
  };

  const activeCount = requests.filter((r) => !r.alreadyQuoted).length;

  return (
    <div className="aura-mega">
      {/* HEADER Y CUOTA */}
      <div className="aura-mega-head">
        <div className="aura-mega-head__left">
          <div className="aura-mega-head__icon">
            <EncargoIcon size={16} />
          </div>
          <div className="aura-mega-head__title-row">
            <h4 className="aura-mega-head__title">El Encargo</h4>
            <span className="aura-mega-pill aura-mega-pill--emerald">
              {activeCount} {activeCount === 1 ? 'solicitud' : 'solicitudes'}
            </span>
          </div>
        </div>

        <div className="aura-mega-head__right">
          <div className="aura-mega-quota">
            <span className="aura-mega-quota__label">Cuota mensual</span>
            {isUnlimited ? (
              <span className="aura-mega-quota__val aura-mega-quota__val--amber">
                <Crown size={12} />
                Ilimitadas
              </span>
            ) : (
              <span className="aura-mega-quota__val">
                <span className={quotaUsed >= 5 ? 'aura-mega-quota__num--max' : 'aura-mega-quota__num--ok'}>
                  {quotaUsed}
                </span>
                / 5 usadas
              </span>
            )}
          </div>

          {isBasicPlan && (
            <button
              type="button"
              onClick={() => {
                playTap();
                setShowUpgradeModal(true);
              }}
              className="aura-mega-btn aura-mega-btn--amber-soft aura-mega-btn--sm"
            >
              <Zap size={12} />
              <span>Plan Acelerador</span>
            </button>
          )}

          <button
            type="button"
            aria-label="Actualizar solicitudes"
            onClick={() => {
              playTap();
              setRefreshing(true);
              loadRequests();
            }}
            disabled={refreshing}
            className="aura-mega-btn aura-mega-btn--secondary aura-mega-btn--icon"
          >
            <RefreshCw size={14} className={refreshing ? 'aura-mega-spin' : ''} />
          </button>
        </div>
      </div>

      {/* COTIZACIONES ACEPTADAS */}
      {acceptedQuotes.length > 0 && (
        <div className="aura-mega-list">
          {acceptedQuotes.map((q) => {
            const isValidatingThis = validatingQuoteId === q.id;
            return (
              <article key={q.id} className="aura-mega-accepted">
                <div className="aura-mega-accepted__info">
                  <div className="aura-mega-accepted__icon">
                    <Ticket size={18} />
                  </div>
                  <div className="aura-mega-accepted__body">
                    <div className="aura-mega-accepted__tags">
                      <span className="aura-mega-pill aura-mega-pill--emerald">Aceptada</span>
                      {q.pin_code && <span className="aura-mega-pin">#{q.pin_code}</span>}
                    </div>
                    <h5 className="aura-mega-accepted__title">
                      {q.query_text} · ${q.price_usd} USD
                    </h5>
                    <p className="aura-mega-accepted__sub">
                      Precio congelado 3h · PIN listo para entrega en tienda.
                    </p>
                  </div>
                </div>

                <div className="aura-mega-accepted__actions">
                  <button
                    type="button"
                    onClick={() => handleDirectValidate(q)}
                    disabled={isValidatingThis}
                    className="aura-mega-btn aura-mega-btn--primary aura-mega-btn--sm"
                  >
                    {isValidatingThis ? <Loader2 size={14} className="aura-mega-spin" /> : <CheckCircle2 size={14} />}
                    <span>Validar y entregar</span>
                  </button>

                  {onNavigateToReservations && (
                    <button
                      type="button"
                      onClick={() => onNavigateToReservations(q.pin_code)}
                      className="aura-mega-btn aura-mega-btn--secondary aura-mega-btn--sm"
                    >
                      Ver en Semáforo
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label="Descartar cotización"
                    onClick={() => handleDismissQuote(q.id)}
                    className="aura-mega-btn aura-mega-btn--danger-icon aura-mega-btn--icon"
                  >
                    <X size={14} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* MENSAJES */}
      {successMessage && (
        <div className="aura-mega-alert aura-mega-alert--ok">
          <div className="aura-mega-alert__left">
            <CheckCircle2 size={15} className="aura-mega-emerald" />
            <span>{successMessage}</span>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => setSuccessMessage(null)}
            className="aura-mega-btn aura-mega-btn--secondary aura-mega-btn--icon"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="aura-mega-alert aura-mega-alert--err">
          <div className="aura-mega-alert__left">
            <AlertCircle size={15} className="aura-mega-rose" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => setErrorMessage(null)}
            className="aura-mega-btn aura-mega-btn--secondary aura-mega-btn--icon"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* LISTADO DE SOLICITUDES */}
      {loading ? (
        <div className="aura-mega-empty">
          <Loader2 size={20} className="aura-mega-spin" />
          <span>Buscando solicitudes...</span>
        </div>
      ) : requests.length === 0 ? (
        <div className="aura-mega-empty">
          <EncargoIcon size={22} />
          <span>No hay solicitudes pendientes.</span>
        </div>
      ) : (
        <div className="aura-mega-list">
          {requests.map((req) => {
            const isQuotingThis = activeFormRequestId === req.id;
            const isSubmittingThis = submittingRequestId === req.id;
            const alreadyQuoted = req.alreadyQuoted;
            const minutesAgo = Math.max(
              0,
              Math.floor((Date.now() - new Date(req.created_at).getTime()) / 60000)
            );

            return (
              <article
                key={req.id}
                className={`aura-mega-card ${alreadyQuoted ? 'aura-mega-card--quoted' : ''}`}
              >
                <div className="aura-mega-card__top">
                  <div>
                    <div className="aura-mega-card__meta">
                      <span className="aura-mega-pill aura-mega-pill--emerald">
                        {req.category_id.toUpperCase()}
                      </span>
                      <span className="aura-mega-card__time">
                        <Clock size={11} className="aura-mega-emerald" />
                        Hace {minutesAgo} min
                      </span>
                      {alreadyQuoted && (
                        <span className="aura-mega-pill aura-mega-pill--emerald">
                          <Check size={11} />
                          Cotizada
                        </span>
                      )}
                    </div>

                    <h4 className="aura-mega-card__query">&ldquo;{req.query_text}&rdquo;</h4>
                    <p className="aura-mega-card__sub">
                      {req.city || 'Cumaná'}
                      {req.customer_name ? ` · ${req.customer_name}` : ''}
                    </p>
                  </div>

                  {!alreadyQuoted && (
                    <button
                      type="button"
                      onClick={() => {
                        playTap();
                        if (isQuotingThis) {
                          setActiveFormRequestId(null);
                        } else {
                          setActiveFormRequestId(req.id);
                          setPriceInput('');
                          setQuickNote('');
                          setPhotoUrl('');
                          setPublishToCatalog(false);
                          setInitialStock('1');
                        }
                      }}
                      className={`aura-mega-btn aura-mega-btn--sm ${
                        isQuotingThis ? 'aura-mega-btn--secondary' : 'aura-mega-btn--primary'
                      }`}
                    >
                      <Zap size={13} />
                      <span>{isQuotingThis ? 'Cerrar' : 'Responder'}</span>
                    </button>
                  )}
                </div>

                {isQuotingThis && !alreadyQuoted && (
                  <div className="aura-mega-form">
                    <div className="aura-mega-form__grid">
                      <div className="aura-mega-field">
                        <div className="aura-mega-field__head">
                          <span>Precio ($ USD)</span>
                          {priceInput && !isNaN(parseFloat(priceInput)) && (
                            <span className="aura-mega-field__hint">
                              Bs. {(parseFloat(priceInput) * (bcvRate || 1)).toFixed(2)}
                            </span>
                          )}
                        </div>
                        <div className="aura-mega-price-wrap">
                          <span className="aura-mega-price-prefix">$</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0.5"
                            placeholder="0.00"
                            value={priceInput}
                            onChange={(e) => setPriceInput(e.target.value)}
                            autoFocus
                            className="aura-mega-input aura-mega-input--price"
                          />
                        </div>
                      </div>

                      <div className="aura-mega-field">
                        <div className="aura-mega-field__head">
                          <span>Nota rápida (opcional)</span>
                          <span className="aura-mega-field__hint">{quickNote.length}/90</span>
                        </div>
                        <input
                          type="text"
                          maxLength={90}
                          placeholder="Ej: Original en caja, entrega hoy"
                          value={quickNote}
                          onChange={(e) => setQuickNote(e.target.value)}
                          className="aura-mega-input"
                        />
                      </div>
                    </div>

                    <div className="aura-mega-chips">
                      <span className="aura-mega-chips__label">Rápidas:</span>
                      {noteSuggestions.map((sug, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            playTap();
                            setQuickNote(sug);
                          }}
                          className="aura-mega-chip"
                        >
                          + {sug}
                        </button>
                      ))}
                    </div>

                    <div className="aura-mega-upload-row" style={{ flexWrap: 'wrap', gap: 10 }}>
                      <label className="aura-mega-upload-label">
                        <Camera size={14} className="aura-mega-emerald" />
                        <span>
                          {uploadingImage ? 'Subiendo...' : photoUrl ? 'Foto lista ✓' : 'Adjuntar foto'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoUpload}
                          className="aura-mega-hidden"
                          disabled={uploadingImage}
                        />
                      </label>

                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: '0.8rem',
                          color: 'inherit',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={publishToCatalog}
                          onChange={(e) => setPublishToCatalog(e.target.checked)}
                        />
                        <span>Publicar también en mi catálogo</span>
                      </label>

                      {publishToCatalog && (
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: '0.78rem',
                          }}
                        >
                          <span>Stock:</span>
                          <input
                            type="number"
                            min="1"
                            max="999"
                            value={initialStock}
                            onChange={(e) => setInitialStock(e.target.value)}
                            className="aura-mega-input"
                            style={{ width: 72, padding: '4px 8px' }}
                          />
                        </label>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSubmitQuote(req.id)}
                      disabled={isSubmittingThis || !priceInput}
                      className="aura-mega-btn aura-mega-btn--primary aura-mega-btn--full"
                    >
                      {isSubmittingThis ? (
                        <>
                          <Loader2 size={14} className="aura-mega-spin" />
                          <span>Enviando...</span>
                        </>
                      ) : (
                        <>
                          <Send size={14} />
                          <span>Enviar cotización</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* MODAL UPGRADE */}
      {showUpgradeModal && (
        <div className="aura-mega-modal-bg" onClick={() => setShowUpgradeModal(false)}>
          <div className="aura-mega-modal" onClick={(e) => e.stopPropagation()}>
            <div className="aura-mega-modal__top">
              <div className="aura-mega-modal__icon">
                <Crown size={20} />
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setShowUpgradeModal(false)}
                className="aura-mega-btn aura-mega-btn--secondary aura-mega-btn--icon"
              >
                <X size={15} />
              </button>
            </div>

            <div>
              <div className="aura-mega-modal__title-row">
                <h3 className="aura-mega-modal__title">Plan Acelerador</h3>
                <span className="aura-mega-pill aura-mega-pill--amber">$45/mes</span>
              </div>
              <p className="aura-mega-modal__desc">
                Desbloquea respuestas ilimitadas en El Encargo sin el tope mensual de 5 cotizaciones.
              </p>
            </div>

            <div className="aura-mega-perks">
              <div className="aura-mega-perk">
                <Check size={14} className="aura-mega-emerald" />
                <span>Respuestas ilimitadas en Explorar</span>
              </div>
              <div className="aura-mega-perk">
                <Check size={14} className="aura-mega-emerald" />
                <span>Carga automática en tu vitrina</span>
              </div>
              <div className="aura-mega-perk">
                <Check size={14} className="aura-mega-emerald" />
                <span>Prioridad en cotizaciones a compradores</span>
              </div>
              <div className="aura-mega-perk">
                <Check size={14} className="aura-mega-emerald" />
                <span>Enlace directo a tu WhatsApp de ventas</span>
              </div>
            </div>

            <a
              href={`https://wa.me/${(process.env.NEXT_PUBLIC_AURA_SUPPORT_WHATSAPP || '584140857379').replace(/\D/g, '')}?text=${encodeURIComponent(
                `Hola equipo Aura, soy de la vitrina "${store.name}". Quiero subir al Plan Acelerador ($45/mes) para tener cotizaciones ilimitadas en El Encargo.`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="aura-mega-btn aura-mega-btn--amber aura-mega-btn--full"
            >
              <span>Activar Plan Acelerador</span>
              <ArrowUpRight size={15} />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
