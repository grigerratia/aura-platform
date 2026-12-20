'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import AuraLogo from '@/components/ui/AuraLogo';
import {
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
} from 'lucide-react';

export default function ResetPasswordPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [hasValidSession, setHasValidSession] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY' || session) {
        setHasValidSession(true);
        setChecking(false);
      }
    });

    const checkSession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!active) return;
        setHasValidSession(Boolean(session));
      } finally {
        if (active) setChecking(false);
      }
    };

    checkSession();
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const hasMinLen = password.length >= 8;
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const passwordsMatch = Boolean(password && confirmPassword && password === confirmPassword);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErrorMsg(null);

    if (!hasMinLen || !hasLetter || !hasNumber) {
      setErrorMsg('La contraseña debe tener al menos 8 caracteres, incluyendo letras y números.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg('Las contraseñas no coinciden. Verifica ambos campos.');
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;

      // Seguridad anti-robo: revocar todas las demás sesiones abiertas en otros dispositivos
      try {
        await supabase.auth.signOut({ scope: 'others' });
      } catch {}

      setDone(true);
    } catch (err: any) {
      setErrorMsg(
        err?.message || 'No se pudo actualizar la contraseña. Solicita un nuevo enlace.'
      );
    } finally {
      setLoading(false);
    }
  };

  if (checking) {
    return (
      <div className="aura-payres aura-light">
        <Loader2 className="ui-spin" size={28} style={{ color: 'var(--aura-sky)' }} />
      </div>
    );
  }

  return (
    <div className="aura-auth aura-light">
      <header className="aura-page-header">
        <div className="aura-page-header__inner aura-page-header__inner--sm">
          <Link href="/" className="aura-page-brand" aria-label="Aura">
            <AuraLogo variant="horizontal" height={24} />
          </Link>
        </div>
      </header>

      <main className="aura-auth__main">
        <div className="aura-auth__card">
          {done ? (
            <div className="ui-mstack ui-mstack--sm" style={{ textAlign: 'center', alignItems: 'center' }}>
              <span className="aura-payres__icon aura-payres__icon--ok">
                <CheckCircle2 size={30} />
              </span>
              <h1 className="aura-auth__title" style={{ fontSize: '1.25rem', margin: 0 }}>
                Contraseña actualizada
              </h1>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--aura-ink-secondary)', lineHeight: 1.5 }}>
                Tu nueva contraseña ya está activa y cerramos cualquier otra sesión abierta por seguridad.
              </p>
              <button
                type="button"
                onClick={() => router.push('/')}
                className="ui-btn ui-btn--celestial"
                style={{ width: '100%', justifyContent: 'center', marginTop: 6 }}
              >
                <span>Entrar a Aura</span>
                <ArrowRight size={15} />
              </button>
            </div>
          ) : !hasValidSession ? (
            <div className="ui-mstack ui-mstack--sm" style={{ textAlign: 'center', alignItems: 'center' }}>
              <span className="aura-payres__icon aura-payres__icon--coral">
                <AlertCircle size={30} />
              </span>
              <h1 className="aura-auth__title" style={{ fontSize: '1.2rem', margin: 0 }}>
                Enlace vencido o inválido
              </h1>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--aura-ink-secondary)', lineHeight: 1.5 }}>
                Por tu seguridad, los enlaces de recuperación son de un solo uso y caducan rápido.
                Solicita uno nuevo para continuar.
              </p>
              <Link
                href="/recuperar"
                className="ui-btn ui-btn--celestial"
                style={{ width: '100%', justifyContent: 'center', marginTop: 6 }}
              >
                <span>Solicitar nuevo enlace</span>
                <ArrowRight size={15} />
              </Link>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <span className="ui-mhead-icon ui-mhead-icon--sky">
                  <ShieldCheck size={18} />
                </span>
                <div>
                  <h1 className="aura-auth__title" style={{ fontSize: '1.25rem', margin: 0 }}>
                    Crea tu nueva contraseña
                  </h1>
                  <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--aura-ink-muted)' }}>
                    Mínimo 8 caracteres con letras y números
                  </p>
                </div>
              </div>

              {errorMsg && (
                <div className="ui-merror">
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleUpdatePassword} className="aura-auth__form">
                <div className="aura-field">
                  <label className="aura-field__label">Nueva contraseña</label>
                  <div className="aura-field__wrap">
                    <Lock className="aura-field__icon" size={16} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="ui-input aura-field__input-icon aura-field__input-pass"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="aura-field__eye"
                      aria-label={showPassword ? 'Ocultar' : 'Mostrar'}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="aura-field">
                  <label className="aura-field__label">Confirmar nueva contraseña</label>
                  <div className="aura-field__wrap">
                    <Lock className="aura-field__icon" size={16} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      placeholder="Repite tu contraseña"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="ui-input aura-field__input-icon"
                    />
                  </div>
                  {confirmPassword && (
                    <span
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 600,
                        color: passwordsMatch ? '#1b7369' : '#a83c45',
                        marginTop: 4,
                        display: 'block',
                      }}
                    >
                      {passwordsMatch ? '✓ Las contraseñas coinciden' : 'Las contraseñas no coinciden'}
                    </span>
                  )}
                </div>

                <div
                  style={{
                    fontSize: '0.75rem',
                    color: 'var(--aura-ink-muted)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                    background: '#f7f6f2',
                    borderRadius: 10,
                    padding: '0.6rem 0.75rem',
                  }}
                >
                  <span style={{ color: hasMinLen ? '#1b7369' : undefined }}>
                    {hasMinLen ? '✓' : '•'} Al menos 8 caracteres
                  </span>
                  <span style={{ color: hasLetter && hasNumber ? '#1b7369' : undefined }}>
                    {hasLetter && hasNumber ? '✓' : '•'} Combina letras y números
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={loading || !hasMinLen || !hasLetter || !hasNumber || !passwordsMatch}
                  className="ui-btn ui-btn--celestial"
                >
                  {loading ? (
                    <Loader2 size={17} className="ui-spin" />
                  ) : (
                    <>
                      <span>Guardar nueva contraseña</span>
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
