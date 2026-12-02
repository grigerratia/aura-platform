'use client';

import { useFeedback } from '@/components/ui/FeedbackProvider';
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { Store, MegaphoneRequest } from '@/types';
import { fetchOpenRequestsForStore, submitMegaphoneQuote } from '@/lib/megaphone';
import { useGameSound } from '@/hooks/useGameSound';
import {
  Megaphone,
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

interface MegaphoneMerchantWidgetProps {
  store: Store;
  bcvRate?: number;
  onQuoteSubmitted?: (productId?: string) => void;
  onNavigateToReservations?: (pin?: string) => void;
}

export default function MegaphoneMerchantWidget({
  store,
  bcvRate = 1,
  onQuoteSubmitted,
  onNavigateToReservations,
}: MegaphoneMerchantWidgetProps) {
  const { toast } = useFeedback();
  const { playTap, playAlertChime, playUnlockSuccess } = useGameSound();

  const [requests, setRequests] = useState<(MegaphoneRequest & { alreadyQuoted?: boolean })[]>([]);
  const [acceptedQuotes, setAcceptedQuotes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [validatingQuoteId, setValidatingQuoteId] = useState<string | null>(null);

  // Formulario rápido por request_id
  const [activeFormRequestId, setActiveFormRequestId] = useState<string | null>(null);
  const [priceInput, setPriceInput] = useState<string>('');
  const [quickNote, setQuickNote] = useState<string>('');
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [submittingRequestId, setSubmittingRequestId] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Notificaciones de éxito o error
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Candado de Monetización: Modal de Upgrade a Plan Acelerador ($45)
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  // Estado de cuota
  const quotaUsed = store.megaphone_quota_used ?? 0;
  const isBasicPlan = !store.plan_tier || store.plan_tier === 'VITRINA_20';
  const isUnlimited = store.plan_tier === 'ACELERADOR_45' || store.plan_tier === 'DOMINIO_80';

  // 1. Cargar solicitudes abiertas
  const loadRequests = useCallback(async () => {
    if (!store.id) return;
    try {
      const openList = await fetchOpenRequestsForStore(store.id, store.category);
      setRequests(openList);
    } catch (err) {
      console.warn('Error cargando solicitudes de Megáfono:', err);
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
        .from('megaphone_quotes')
        .select('*')
        .eq('store_id', store.id)
        .eq('status', 'ACCEPTED_BY_BUYER')
        .order('created_at', { ascending: false })
        .limit(10);

      if (data && data.length > 0) {
        const reqIds = data.map((d: any) => d.request_id);
        const { data: reqs } = await supabase
          .from('megaphone_requests')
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

  // Validar y entregar directamente desde El Megáfono
  const handleDirectValidate = async (quote: any) => {
    setValidatingQuoteId(quote.id);
    playTap();
    try {
      const pinToValidate = quote.pin_code;
      const resId = quote.reservation_id;

      // 1. Actualizar estado de la reserva en Supabase (aislado por store_id)
      if (resId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resId)) {
        await supabase
          .from('reservations')
          .update({ status: 'completed' })
          .eq('id', resId)
          .eq('store_id', store.id);
      } else if (pinToValidate && pinToValidate !== 'TICKET') {
        await supabase
          .from('reservations')
          .update({ status: 'completed' })
          .eq('pin_code', pinToValidate)
          .eq('store_id', store.id);
      }

      // 2. Actualizar estado de la cotización para archivarla
      try {
        await supabase.from('megaphone_quotes').update({ status: 'COMPLETED' }).eq('id', quote.id);
      } catch {
        await supabase.from('megaphone_quotes').update({ status: 'REJECTED' }).eq('id', quote.id);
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
        await supabase.from('megaphone_quotes').update({ status: 'REJECTED' }).eq('id', quoteId);
      } catch {
        await supabase.from('megaphone_quotes').update({ status: 'CANCELLED' }).eq('id', quoteId);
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

  // 2. Suscripción Realtime en Supabase a la tabla megaphone_requests y megaphone_quotes
  useEffect(() => {
    if (!store.id) return;

    const channel = supabase
      .channel(`megaphone_merchant_live_${store.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'megaphone_requests',
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const newReq = payload.new as MegaphoneRequest;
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
          table: 'megaphone_quotes',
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
      const cleanPath = `megaphone/${store.id}/${Date.now()}.${ext}`;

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
      const res = await submitMegaphoneQuote({
        requestId,
        storeId: store.id,
        priceUsd: priceNum,
        quickNote: quickNote.trim(),
        photoUrl: photoUrl || undefined,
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
    <div className="space-y-4">
      {/* HEADER DE ESTADO Y CUOTA */}
      <div className="relative overflow-hidden rounded-2xl bg-[#030812]/90 border border-emerald-500/30 p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-950/70 border border-emerald-500/40 flex items-center justify-center text-[#00ffb2]">
            <Megaphone size={16} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-bold text-white tracking-tight flex items-center gap-1.5">
                El Megáfono
              </h4>
              <span className="text-[10px] font-mono font-bold px-2 py-0.2 rounded-full bg-emerald-500/20 text-[#00ffb2] border border-emerald-500/30">
                {activeCount} {activeCount === 1 ? 'solicitud' : 'solicitudes'}
              </span>
            </div>
          </div>
        </div>

        {/* Control de Cuota B2B */}
        <div className="flex items-center gap-3">
          <div className="text-right">
            <span className="text-[9px] uppercase tracking-wider text-slate-500 font-bold block">
              Cuota de Respuestas
            </span>
            <div className="flex items-center gap-1.5 justify-end">
              {isUnlimited ? (
                <span className="text-xs font-bold text-amber-300 flex items-center gap-1">
                  <Crown size={12} />
                  Ilimitadas (Plan Acelerador)
                </span>
              ) : (
                <span className="font-mono text-xs font-bold text-slate-200">
                  <span className={quotaUsed >= 5 ? 'text-rose-400' : 'text-[#00ffb2]'}>
                    {quotaUsed}
                  </span>{' '}
                  / 5 usadas este mes
                </span>
              )}
            </div>
          </div>

          {isBasicPlan && (
            <button
              type="button"
              onClick={() => {
                playTap();
                setShowUpgradeModal(true);
              }}
              className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[11px] font-bold flex items-center gap-1 transition active:scale-95 cursor-pointer"
            >
              <Zap size={12} />
              <span>Subir a Acelerador</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              playTap();
              setRefreshing(true);
              loadRequests();
            }}
            disabled={refreshing}
            className="p-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 transition cursor-pointer"
            title="Refrescar solicitudes"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin text-emerald-400' : ''} />
          </button>
        </div>
      </div>

      {/* COTIZACIONES GANADORAS ACEPTADAS POR CLIENTES */}
      {acceptedQuotes.length > 0 && (
        <div className="space-y-2">
          {acceptedQuotes.map((q) => {
            const isValidatingThis = validatingQuoteId === q.id;
            return (
              <div
                key={q.id}
                className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-emerald-950/90 via-[#030914] to-slate-900 border border-emerald-500/60 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-[#00ffb2] flex items-center justify-center border border-emerald-500/40 shrink-0">
                    <Ticket size={20} className="animate-pulse" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] uppercase font-bold text-[#00ffb2] tracking-wider block">
                        ¡Cotización Aceptada por el Cliente!
                      </span>
                      {q.pin_code && (
                        <span className="font-mono text-xs font-black px-2 py-0.5 rounded bg-emerald-500/20 text-[#00ffb2] border border-emerald-500/40">
                          PIN #{q.pin_code}
                        </span>
                      )}
                    </div>
                    <h5 className="text-sm font-bold text-white leading-tight truncate">
                      {q.query_text} • ${q.price_usd} USD
                    </h5>
                    <p className="text-[11px] text-slate-300">
                      El cliente congeló el precio por 3 horas y tiene su PIN listo para retirar en tu local.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {/* Botón 1: Validar y Entregar Directo */}
                  <button
                    type="button"
                    onClick={() => handleDirectValidate(q)}
                    disabled={isValidatingThis}
                    className="cursor-pointer px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-95 shadow-md disabled:opacity-50"
                  >
                    {isValidatingThis ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={14} />
                    )}
                    <span>Validar y Entregar</span>
                  </button>

                  {/* Botón 2: Ver en Semáforo */}
                  {onNavigateToReservations && (
                    <button
                      type="button"
                      onClick={() => onNavigateToReservations(q.pin_code)}
                      className="cursor-pointer px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white font-semibold text-xs border border-slate-700 flex items-center justify-center gap-1 transition"
                      title="Abrir en el semáforo de reservas"
                    >
                      <span>Ver en Semáforo</span>
                    </button>
                  )}

                  {/* Botón 3: Descartar / Archivar */}
                  <button
                    type="button"
                    onClick={() => handleDismissQuote(q.id)}
                    className="cursor-pointer p-2 rounded-xl bg-slate-900/80 hover:bg-rose-950/80 text-slate-400 hover:text-rose-400 border border-slate-800 hover:border-rose-500/40 transition"
                    title="Descartar esta cotización"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MENSAJES DE ESTADO */}
      {successMessage && (
        <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-emerald-300 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="text-[#00ffb2] shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button onClick={() => setSuccessMessage(null)} className="text-slate-400 hover:text-white">
            <X size={14} />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/50 text-rose-300 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="text-rose-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button onClick={() => setErrorMessage(null)} className="text-slate-400 hover:text-white">
            <X size={14} />
          </button>
        </div>
      )}

      {/* LISTADO DE SOLICITUDES */}
      {loading ? (
        <div className="py-8 text-center space-y-2">
          <Loader2 size={20} className="animate-spin text-[#00ffb2] mx-auto" />
          <p className="text-xs text-slate-400">Buscando solicitudes...</p>
        </div>
      ) : requests.length === 0 ? (
        <div className="p-6 rounded-2xl bg-[#030812]/50 border border-slate-900 text-center space-y-1.5">
          <Megaphone size={24} className="text-slate-600 mx-auto" />
          <h5 className="text-xs font-bold text-slate-300">No hay solicitudes pendientes</h5>
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((req) => {
            const isQuotingThis = activeFormRequestId === req.id;
            const isSubmittingThis = submittingRequestId === req.id;
            const alreadyQuoted = req.alreadyQuoted;

            const createdTime = new Date(req.created_at);
            const minutesAgo = Math.max(0, Math.floor((Date.now() - createdTime.getTime()) / 60000));

            return (
              <div
                key={req.id}
                className={`relative overflow-hidden p-4 rounded-2xl border transition ${
                  alreadyQuoted
                    ? 'bg-[#02060d]/60 border-slate-800/80 opacity-75'
                    : 'bg-[#030812]/95 border-emerald-500/40 shadow-sm'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                        {req.category_id.toUpperCase()}
                      </span>
                      <span className="text-[11px] text-slate-400 flex items-center gap-1 font-mono">
                        <Clock size={11} className="text-emerald-400" />
                        Hace {minutesAgo} min
                      </span>
                      {alreadyQuoted && (
                        <span className="text-[10px] font-bold text-[#00ffb2] bg-emerald-950/70 px-2 py-0.5 rounded-full border border-emerald-500/40 flex items-center gap-1">
                          <Check size={11} />
                          Ya cotizaste
                        </span>
                      )}
                    </div>

                    <h4 className="text-sm sm:text-base font-bold text-white tracking-tight">
                      &ldquo;{req.query_text}&rdquo;
                    </h4>

                    <div className="text-[11px] text-slate-400 flex items-center gap-2">
                      <span>Ciudad: {req.city || 'Cumaná'}</span>
                      {req.customer_name && <span>• Comprador: {req.customer_name}</span>}
                    </div>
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
                        }
                      }}
                      className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition active:scale-95 cursor-pointer ${
                        isQuotingThis
                          ? 'bg-slate-800 text-slate-300'
                          : 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-[#00ffb2] hover:to-emerald-400 text-slate-950 shadow-sm'
                      }`}
                    >
                      <Zap size={13} />
                      <span>{isQuotingThis ? 'Cerrar' : 'Responder en 3s'}</span>
                    </button>
                  )}
                </div>

                {/* FORMULARIO RÁPIDO DE RESPUESTA EN 3 SEGUNDOS */}
                {isQuotingThis && !alreadyQuoted && (
                  <div className="mt-3.5 pt-3.5 border-t border-slate-800/80 space-y-3 animate-in fade-in duration-150">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Campo 1: Precio $ USD (Obligatorio) */}
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-200 flex items-center justify-between">
                          <span>Precio en Dólares ($ USD) *</span>
                          {priceInput && !isNaN(parseFloat(priceInput)) && (
                            <span className="text-[10px] text-slate-400 font-mono">
                              ≈ Bs. {(parseFloat(priceInput) * (bcvRate || 1)).toFixed(2)}
                            </span>
                          )}
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">
                            $
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            min="0.5"
                            placeholder="0.00"
                            value={priceInput}
                            onChange={(e) => setPriceInput(e.target.value)}
                            autoFocus
                            className="w-full pl-7 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-base font-bold focus:border-[#00ffb2] outline-none"
                          />
                        </div>
                      </div>

                      {/* Campo 2: Nota Rápida (Opcional, max 90 chars) */}
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-200 flex items-center justify-between">
                          <span>Nota Rápida (opcional)</span>
                          <span className="text-[10px] text-slate-500 font-mono">
                            {quickNote.length}/90
                          </span>
                        </label>
                        <input
                          type="text"
                          maxLength={90}
                          placeholder="Ej: Original en caja, entrega inmediata..."
                          value={quickNote}
                          onChange={(e) => setQuickNote(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs focus:border-[#00ffb2] outline-none"
                        />
                      </div>
                    </div>

                    {/* Chips de notas rápidas para pulsar en 1 segundo */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-slate-500 font-semibold">Sugerencias:</span>
                      {noteSuggestions.map((sug, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            playTap();
                            setQuickNote(sug);
                          }}
                          className="px-2 py-0.5 rounded-lg bg-slate-900/80 hover:bg-slate-850 text-slate-300 hover:text-white border border-slate-800 text-[10px] transition cursor-pointer"
                        >
                          + {sug}
                        </button>
                      ))}
                    </div>

                    {/* Subida opcional de foto */}
                    <div className="flex items-center gap-3 pt-1">
                      <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-850 border border-slate-800 text-slate-300 hover:text-white text-xs transition">
                        <Camera size={14} className="text-emerald-400" />
                        <span>{uploadingImage ? 'Subiendo...' : photoUrl ? 'Foto añadida ✓' : 'Subir foto (opcional)'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoUpload}
                          className="hidden"
                          disabled={uploadingImage}
                        />
                      </label>
                      {photoUrl && (
                        <span className="text-[10px] text-emerald-400 font-mono truncate max-w-xs">
                          Foto lista para adjuntar
                        </span>
                      )}
                    </div>

                    {/* BOTÓN DE ACCIÓN: LO TENGO — ENVIAR PRECIO */}
                    <button
                      type="button"
                      onClick={() => handleSubmitQuote(req.id)}
                      disabled={isSubmittingThis || !priceInput}
                      className="w-full py-2.5 px-4 rounded-xl font-bold text-xs bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-[#00ffb2] hover:to-emerald-400 text-slate-950 flex items-center justify-center gap-2 transition active:scale-95 shadow-md disabled:opacity-50 cursor-pointer"
                    >
                      {isSubmittingThis ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          <span>Enviando cotización y sembrando producto...</span>
                        </>
                      ) : (
                        <>
                          <Send size={14} />
                          <span>Lo tengo — Enviar Cotización</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL CANDADO B2B: UPGRADE A PLAN ACELERADOR ($45/MES) */}
      {showUpgradeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="relative w-full max-w-md rounded-3xl bg-[#040913] border border-amber-500/40 p-6 shadow-2xl text-white space-y-4 overflow-hidden">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-amber-400/60 to-transparent" />
            
            <div className="flex items-start justify-between">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-300 flex items-center justify-center border border-amber-500/30">
                <Crown size={22} />
              </div>
              <button
                type="button"
                onClick={() => setShowUpgradeModal(false)}
                className="p-1 rounded-xl bg-slate-900 text-slate-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-1">
              <h3 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
                Plan Acelerador Aura
                <span className="text-xs font-mono font-bold text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded-full border border-amber-500/30">
                  $45/mes
                </span>
              </h3>
              <p className="text-xs text-slate-300">
                Has alcanzado el límite mensual de 5 respuestas de tu Plan Vitrina. Desbloquea El Megáfono sin restricciones.
              </p>
            </div>

            <div className="space-y-2 text-xs bg-[#02050b] p-3.5 rounded-2xl border border-slate-900">
              <div className="flex items-center gap-2 text-slate-200">
                <Check size={14} className="text-[#00ffb2] shrink-0" />
                <span>Respuestas ilimitadas al Megáfono en Radar.</span>
              </div>
              <div className="flex items-center gap-2 text-slate-200">
                <Check size={14} className="text-[#00ffb2] shrink-0" />
                <span>Auto-alimentación automática e infinita de tu catálogo.</span>
              </div>
              <div className="flex items-center gap-2 text-slate-200">
                <Check size={14} className="text-[#00ffb2] shrink-0" />
                <span>Prioridad en cotizaciones modo incógnito ante clientes.</span>
              </div>
              <div className="flex items-center gap-2 text-slate-200">
                <Check size={14} className="text-[#00ffb2] shrink-0" />
                <span>Contacto directo con enlace a tu WhatsApp de ventas.</span>
              </div>
            </div>

            <a
              href={`https://wa.me/${(process.env.NEXT_PUBLIC_AURA_SUPPORT_WHATSAPP || '584140857379').replace(/\D/g, '')}?text=${encodeURIComponent(
                `Hola equipo Aura, soy de la vitrina "${store.name}". Quiero subir al Plan Acelerador ($45/mes) para tener cotizaciones ilimitadas en El Megáfono.`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3 px-4 rounded-xl font-bold text-xs bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 flex items-center justify-center gap-2 transition active:scale-95 shadow-lg"
            >
              <span>Activar Plan Acelerador por $45/mes</span>
              <ArrowUpRight size={15} />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

