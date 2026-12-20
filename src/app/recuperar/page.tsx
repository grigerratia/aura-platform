'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import AuraLogo from '@/components/ui/AuraLogo';
import {
  Mail,
  ShieldCheck,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Clock,
} from 'lucide-react';

const COOLDOWN_SECONDS = 60;

export default function RecuperarPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || cooldown > 0) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Ingresa un correo electrónico válido.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const origin =
        typeof window !== 'undefined'
          ? window.location.origin
          : process.env.NEXT_PUBLIC_APP_URL || '';
      const redirectTo = `${origin}/auth/callback?next=/auth/reset-password`;

      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo,
      });

      if (error) {
        const msg = error.message.toLowerCase();
        // Diferenciar enfriamiento corto por usuario vs límite horario del servidor de correos
        if (msg.includes('seconds') || msg.includes('after')) {
          setErrorMsg('Por seguridad, espera 60 segundos antes de volver a solicitar otro enlace.');
          setCooldown(COOLDOWN_SECONDS);
          return;
        }
        if (msg.includes('rate') || msg.includes('limit')) {
          setErrorMsg(
            'Se alcanzó temporalmente el límite de envíos de correo del servidor. Intenta nuevamente en unos minutos o contacta soporte.'
          );
          return;
        }
      }

      // Respuesta neutra anti-enumeración: siempre confirma el envío sin delatar si el correo existe
      setSent(true);
      setCooldown(COOLDOWN_SECONDS);
    } catch {
      setSent(true);
      setCooldown(COOLDOWN_SECONDS);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="aura-auth aura-light">
      <header className="aura-page-header">
        <div className="aura-page-header__inner aura-page-header__inner--sm">
          <Link href="/" className="aura-page-brand" aria-label="Aura">
            <AuraLogo variant="horizontal" height={24} />
          </Link>

          <Link href="/login" className="aura-page-link-btn">
            <ArrowLeft size={14} />
            <span>Volver a entrar</span>
          </Link>
        </div>
      </header>

      <main className="aura-auth__main">
        <div className="aura-auth__card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <span className="ui-mhead-icon ui-mhead-icon--sky">
              <ShieldCheck size={18} />
            </span>
            <div>
              <h1 className="aura-auth__title" style={{ fontSize: '1.25rem', margin: 0 }}>
                Recuperar contraseña
              </h1>
              <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--aura-ink-muted)' }}>
                Verificación por enlace seguro de un solo uso
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="ui-merror">
              <AlertCircle size={15} style={{ flexShrink: 0 }} />
              <span>{errorMsg}</span>
            </div>
          )}

          {sent ? (
            <div className="ui-mstack ui-mstack--sm" role="status">
              <div
                style={{
                  background: '#e6f5f3',
                  border: '1px solid rgba(47, 168, 155, 0.3)',
                  borderRadius: 12,
                  padding: '0.9rem 1rem',
                  color: '#1b7369',
                  fontSize: '0.84rem',
                  lineHeight: 1.5,
                  display: 'flex',
                  gap: 10,
                  alignItems: 'flex-start',
                }}
              >
                <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong style={{ display: 'block', marginBottom: 3 }}>
                    Revisa tu bandeja de entrada
                  </strong>
                  Si <strong>{email.trim().toLowerCase()}</strong> está registrado en Aura, te
                  enviamos un enlace seguro de un solo uso para crear una nueva contraseña. Revisa
                  también tu carpeta de spam.
                </div>
              </div>

              <button
                type="button"
                disabled={cooldown > 0 || loading}
                onClick={handleSubmit}
                className="ui-btn ui-btn--soft"
                style={{ justifyContent: 'center' }}
              >
                <Clock size={14} />
                <span>
                  {cooldown > 0
                    ? `Puedes reenviar en ${cooldown}s`
                    : 'Enviar enlace de nuevo'}
                </span>
              </button>

              <Link
                href="/login"
                className="ui-btn ui-btn--celestial"
                style={{ justifyContent: 'center' }}
              >
                <span>Volver a iniciar sesión</span>
                <ArrowRight size={15} />
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="aura-auth__form">
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--aura-ink-secondary)', lineHeight: 1.5 }}>
                Ingresa el correo asociado a tu cuenta de comprador o comercio. Te enviaremos un
                enlace firmado y temporal para restablecer tu clave de forma segura.
              </p>

              <div className="aura-field">
                <label className="aura-field__label">Correo electrónico</label>
                <div className="aura-field__wrap">
                  <Mail className="aura-field__icon" size={16} />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="tu@correo.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="ui-input aura-field__input-icon"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || cooldown > 0}
                className="ui-btn ui-btn--celestial"
              >
                {loading ? (
                  <Loader2 size={17} className="ui-spin" />
                ) : (
                  <>
                    <span>Enviar enlace seguro</span>
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>
          )}

          <div
            style={{
              fontSize: '0.75rem',
              color: 'var(--aura-ink-muted)',
              lineHeight: 1.45,
              borderTop: '1px solid var(--aura-line)',
              paddingTop: '0.75rem',
            }}
          >
            <strong>Protección anti-robo:</strong> al cambiar tu contraseña cerraremos
            automáticamente cualquier otra sesión abierta en otros dispositivos.
          </div>
        </div>
      </main>
    </div>
  );
}
