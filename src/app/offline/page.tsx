'use client';

import Link from 'next/link';
import { WifiOff, RefreshCw } from 'lucide-react';

export default function OfflinePage() {
  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.5rem',
        background: 'var(--aura-bg, #f7f6f2)',
        color: 'var(--aura-ink, #2f3740)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 400,
          background: '#ffffff',
          border: '1px solid rgba(47, 55, 64, 0.1)',
          borderRadius: 18,
          padding: '2rem 1.5rem',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '0.9rem',
        }}
      >
        <img
          src="/logo-h-192.png"
          alt="Aura"
          width={96}
          height={96}
          style={{ objectFit: 'contain' }}
        />

        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            background: '#e6f5f3',
            color: '#1b7369',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <WifiOff size={22} />
        </div>

        <h1 style={{ fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>
          Sin conexión en este momento
        </h1>
        <p style={{ fontSize: '0.88rem', color: '#4c5662', margin: 0, lineHeight: 1.5 }}>
          Aura necesita conexión para consultar stock real en vitrinas y confirmar tus apartados.
          Revisa tu Wi-Fi o datos móviles e intenta de nuevo.
        </p>

        <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.4rem', width: '100%' }}>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="ui-btn ui-btn--celestial"
            style={{ flex: 1, justifyContent: 'center' }}
          >
            <RefreshCw size={15} />
            <span>Reintentar</span>
          </button>
          <Link
            href="/"
            className="ui-btn"
            style={{
              flex: 1,
              justifyContent: 'center',
              background: '#efede7',
              color: '#2f3740',
            }}
          >
            Ir al inicio
          </Link>
        </div>
      </div>
    </div>
  );
}
