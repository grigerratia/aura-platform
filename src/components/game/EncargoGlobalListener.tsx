'use client';

import { useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useEncargoStore } from '@/store/useEncargoStore';
import { fetchQuotesForRequest } from '@/lib/encargo';
import { useGameSound } from '@/hooks/useGameSound';

export default function EncargoGlobalListener() {
  const { playAlertChime } = useGameSound();
  const {
    activeRequest,
    isPanelOpen,
    setQuotes,
    setHasUnreadQuotes,
    clearActiveEncargo,
    step,
  } = useEncargoStore();

  const prevQuotesCountRef = useRef(0);

  useEffect(() => {
    if (!activeRequest?.id || step === 'WINNER_REVEALED') return;

    let isSubscribed = true;

    // 1. Función de sincronización
    const syncQuotes = async () => {
      try {
        const quotes = await fetchQuotesForRequest(activeRequest.id);
        if (!isSubscribed) return;

        // Comprobar si el request expiró
        if (activeRequest.expires_at && new Date(activeRequest.expires_at).getTime() < Date.now()) {
          clearActiveEncargo();
          return;
        }

        // Si llegaron nuevas cotizaciones
        if (quotes.length > prevQuotesCountRef.current) {
          if (!isPanelOpen) {
            setHasUnreadQuotes(true);
            playAlertChime();
          }
        }

        prevQuotesCountRef.current = quotes.length;
        setQuotes(quotes);
      } catch (err) {
        console.warn('Error sincronizando cotizaciones de encargo:', err);
      }
    };

    // Sincronización inicial
    syncQuotes();

    // 2. Sondeo ligero de respaldo cada 12s (Realtime dispara al instante; se pausa en segundo plano)
    const pollInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      syncQuotes();
    }, 12000);

    // 3. Suscripción Realtime en Supabase a encargo_quotes
    const channel = supabase
      .channel(`encargo_client_quotes_${activeRequest.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'encargo_quotes',
          filter: `request_id=eq.${activeRequest.id}`,
        },
        () => {
          syncQuotes();
        }
      )
      .subscribe();

    return () => {
      isSubscribed = false;
      clearInterval(pollInterval);
      supabase.removeChannel(channel);
    };
  }, [
    activeRequest?.id,
    activeRequest?.expires_at,
    step,
    isPanelOpen,
    setQuotes,
    setHasUnreadQuotes,
    playAlertChime,
    clearActiveEncargo,
  ]);

  return null;
}

