'use client';

import React, { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { XCircle, ArrowLeft, Loader2 } from 'lucide-react';
import AuraLogo from '@/components/ui/AuraLogo';

function PagoFallidoContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pin = searchParams.get('pin') || '';

  return (
    <div className="aura-payres aura-light">
      <div className="aura-payres__card">
        <div style={{ marginBottom: 4 }}>
          <AuraLogo variant="horizontal" height={24} />
        </div>
        <span className="aura-payres__icon aura-payres__icon--coral">
          <XCircle size={30} />
        </span>

        <h1 className="aura-payres__title">Pago no completado</h1>
        <p className="aura-payres__sub">No se realizó ningún cargo.</p>

        {pin && (
          <div className="aura-payres__ref">
            <span>PIN</span>
            <strong>#{pin}</strong>
          </div>
        )}

        <button type="button" onClick={() => router.push('/')} className="ui-btn ui-btn--sky">
          <ArrowLeft size={16} />
          <span>Volver a Aura</span>
        </button>
      </div>
    </div>
  );
}

export default function PagoFallidoPage() {
  return (
    <Suspense
      fallback={
        <div className="aura-payres aura-light">
          <Loader2 className="ui-spin" size={28} style={{ color: 'var(--aura-sky)' }} />
        </div>
      }
    >
      <PagoFallidoContent />
    </Suspense>
  );
}
