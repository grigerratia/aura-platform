'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { CheckCircle2, ArrowRight, Loader2, RefreshCw, Clock, ExternalLink } from 'lucide-react';
import { getAuthHeaders } from '@/lib/clientAuth';
import AuraLogo from '@/components/ui/AuraLogo';

type Phase = 'split_payment' | 'aura_fee' | 'store_payment';
type VerifyState = 'checking' | 'paid' | 'pending';

const MAX_AUTO_ATTEMPTS = 10;
const ATTEMPT_DELAY_MS = 2000;

function PagoExitosoContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const pin = searchParams.get('pin') || '';
  const reservationIdParam = searchParams.get('reservationId') || '';
  const sessionIdParam = searchParams.get('sessionId') || searchParams.get('session_id') || '';
  const rawPhase = searchParams.get('phase');
  const phase: Phase =
    rawPhase === 'split_payment'
      ? 'split_payment'
      : rawPhase === 'store_payment'
      ? 'store_payment'
      : 'aura_fee';

  const [verifyState, setVerifyState] = useState<VerifyState>('checking');
  const [sessionId, setSessionId] = useState<string>(sessionIdParam);
  const [bankRef, setBankRef] = useState<string>('');
  const [transactionUrl, setTransactionUrl] = useState<string>('');
  const cancelledRef = useRef(false);

  const announceCompletion = useCallback(
    (confirmedSessionId: string, confirmedRef: string, confirmedTxUrl: string) => {
      const payload = {
        type: 'PAYMENT_COMPLETED',
        phase,
        pin,
        sessionId: confirmedSessionId,
        bankReferenceId: confirmedRef,
        transactionUrl: confirmedTxUrl,
        status: 'COMPLETED',
        timestamp: Date.now(),
      };

      try {
        localStorage.setItem('aura_last_paid_session', JSON.stringify(payload));
      } catch {}

      try {
        const channel = new BroadcastChannel('aura_payment_channel');
        channel.postMessage(payload);
        setTimeout(() => {
          try {
            channel.close();
          } catch {}
        }, 1200);
      } catch {}
    },
    [phase, pin]
  );

  const verify = useCallback(async (): Promise<boolean> => {
    if (!sessionIdParam && !reservationIdParam && !pin) return false;
    try {
      const qs = new URLSearchParams();
      if (sessionIdParam) {
        qs.set('sessionId', sessionIdParam);
      } else {
        if (reservationIdParam) qs.set('reservationId', reservationIdParam);
        if (pin) qs.set('pin', pin);
        qs.set('phase', phase);
      }
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/spidi/status?${qs.toString()}`, {
        cache: 'no-store',
        headers,
      });
      if (!res.ok) return false;
      const data = await res.json();
      if (data.isPaid && data.sessionId) {
        const txUrl = data.transactionUrl || '';
        setSessionId(data.sessionId);
        setBankRef(data.bankReferenceId || '');
        if (txUrl) setTransactionUrl(txUrl);
        announceCompletion(data.sessionId, data.bankReferenceId || '', txUrl);
        return true;
      }
    } catch (err) {
      console.warn('[PagoExitoso] Error al verificar estado de pago:', err);
    }
    return false;
  }, [sessionIdParam, reservationIdParam, pin, phase, announceCompletion]);

  const runVerification = useCallback(async () => {
    cancelledRef.current = false;
    setVerifyState('checking');

    for (let attempt = 0; attempt < MAX_AUTO_ATTEMPTS; attempt++) {
      const paid = await verify();
      if (cancelledRef.current) return;
      if (paid) {
        setVerifyState('paid');
        return;
      }
      await new Promise((r) => setTimeout(r, ATTEMPT_DELAY_MS));
      if (cancelledRef.current) return;
    }
    setVerifyState('pending');
  }, [verify]);

  useEffect(() => {
    runVerification();
    return () => {
      cancelledRef.current = true;
    };
  }, [runVerification]);

  const handleReturnToApp = () => {
    if (typeof window !== 'undefined' && window.opener && !window.opener.closed) {
      try {
        window.opener.focus();
        window.close();
        return;
      } catch {}
    }
    const params = new URLSearchParams({ payment_status: 'success', phase, pin });
    if (sessionId) params.set('session_id', sessionId);
    if (reservationIdParam) params.set('reservationId', reservationIdParam);
    router.push(`/?${params.toString()}`);
  };

  return (
    <div className="aura-payres aura-light">
      <div className="aura-payres__card">
        <div style={{ marginBottom: 4 }}>
          <AuraLogo variant="horizontal" height={24} />
        </div>
        {verifyState === 'paid' && (
          <>
            <span className="aura-payres__icon aura-payres__icon--ok">
              <CheckCircle2 size={30} />
            </span>
            <h1 className="aura-payres__title">Pago confirmado</h1>

            {(bankRef || pin) && (
              <div className="aura-payres__ref">
                <span>{bankRef ? 'Referencia' : 'PIN'}</span>
                <strong>{bankRef || `#${pin}`}</strong>
              </div>
            )}

            <div className="ui-mstack ui-mstack--sm" style={{ width: '100%' }}>
              {transactionUrl && (
                <a
                  href={transactionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-btn ui-btn--soft"
                >
                  <ExternalLink size={15} />
                  <span>Ver comprobante SPIDI</span>
                </a>
              )}

              <button type="button" onClick={handleReturnToApp} className="ui-btn ui-btn--celestial">
                <span>Volver a Aura</span>
                <ArrowRight size={16} />
              </button>
            </div>
          </>
        )}

        {verifyState === 'checking' && (
          <>
            <span className="aura-payres__icon aura-payres__icon--sky">
              <Loader2 size={28} className="ui-spin" />
            </span>
            <h1 className="aura-payres__title">Verificando pago</h1>
          </>
        )}

        {verifyState === 'pending' && (
          <>
            <span className="aura-payres__icon aura-payres__icon--sun">
              <Clock size={28} />
            </span>
            <h1 className="aura-payres__title">Pago pendiente</h1>
            <div className="ui-mstack ui-mstack--sm" style={{ width: '100%' }}>
              <button type="button" onClick={runVerification} className="ui-btn ui-btn--sky">
                <RefreshCw size={15} />
                <span>Verificar de nuevo</span>
              </button>
              <button type="button" onClick={handleReturnToApp} className="ui-btn ui-btn--soft">
                Volver a Aura
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function PagoExitosoPage() {
  return (
    <Suspense
      fallback={
        <div className="aura-payres aura-light">
          <div className="aura-payres__card">
            <span className="aura-payres__icon aura-payres__icon--sky">
              <Loader2 size={28} className="ui-spin" />
            </span>
            <h1 className="aura-payres__title">Verificando pago</h1>
          </div>
        </div>
      }
    >
      <PagoExitosoContent />
    </Suspense>
  );
}
