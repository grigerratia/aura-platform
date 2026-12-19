'use client';

import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'aura_pwa_install_dismissed_at';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 días

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return true;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    nav.standalone === true
  );
}

function isIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  return isIos && isSafari;
}

export default function PwaRegistrar() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [installing, setInstalling] = useState(false);

  // 1. Registrar Service Worker de forma segura
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    };
    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
      return () => window.removeEventListener('load', register);
    }
  }, []);

  // 2. Detectar elegibilidad para instalar (Android/Chrome o iOS Safari)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isStandaloneMode()) return;

    // No mostrar en rutas administrativas o pasarela
    const path = window.location.pathname;
    if (
      path.startsWith('/master') ||
      path.startsWith('/mostrador') ||
      path.startsWith('/pago-')
    ) {
      return;
    }

    try {
      const rawTs = localStorage.getItem(DISMISS_KEY);
      if (rawTs && Date.now() - Number(rawTs) < DISMISS_TTL_MS) {
        return;
      }
    } catch {}

    setDismissed(false);

    if (isIosSafari()) {
      setShowIosHint(true);
    }

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setShowIosHint(false);
    };

    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setShowIosHint(false);
      setDismissed(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
  };

  const handleInstall = async () => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDismissed(true);
      }
      setDeferredPrompt(null);
    } catch {
      // silencioso
    } finally {
      setInstalling(false);
    }
  };

  if (dismissed || (!deferredPrompt && !showIosHint)) return null;

  return (
    <div
      role="region"
      aria-label="Instalar aplicación Aura"
      style={{
        position: 'fixed',
        left: '50%',
        transform: 'translateX(-50%)',
        bottom: 'calc(4.6rem + env(safe-area-inset-bottom, 0px))',
        zIndex: 60,
        width: 'min(92vw, 390px)',
        background: 'rgba(255, 255, 255, 0.96)',
        backdropFilter: 'blur(12px)',
        border: '1px solid rgba(47, 55, 64, 0.12)',
        borderRadius: 14,
        boxShadow: '0 10px 28px rgba(47, 55, 64, 0.14)',
        padding: '0.65rem 0.75rem',
        display: 'flex',
        alignItems: 'center',
        gap: '0.65rem',
        color: '#2f3740',
      }}
    >
      <img
        src="/icons/icon-192x192.png"
        alt="Aura"
        width={36}
        height={36}
        style={{
          borderRadius: 9,
          background: '#f7f6f2',
          padding: 3,
          flexShrink: 0,
          objectFit: 'contain',
        }}
      />

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '0.82rem', fontWeight: 700, lineHeight: 1.2 }}>
          Instalar Aura
        </div>
        <div style={{ fontSize: '0.73rem', color: '#4c5662', lineHeight: 1.3, marginTop: 2 }}>
          {showIosHint ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
              Toca <Share size={12} /> y luego <strong>Agregar a inicio</strong>
            </span>
          ) : (
            'Acceso directo rápido como app en tu teléfono.'
          )}
        </div>
      </div>

      {deferredPrompt && (
        <button
          type="button"
          onClick={handleInstall}
          disabled={installing}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            background: '#2fa89b',
            color: '#ffffff',
            border: 'none',
            borderRadius: 9,
            padding: '0.42rem 0.7rem',
            fontSize: '0.76rem',
            fontWeight: 700,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <Download size={13} />
          <span>{installing ? '...' : 'Instalar'}</span>
        </button>
      )}

      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Cerrar aviso de instalación"
        style={{
          background: 'transparent',
          border: 'none',
          color: '#6c7682',
          padding: 4,
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <X size={15} />
      </button>
    </div>
  );
}
