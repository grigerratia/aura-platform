'use client';

import { useState, useEffect, Suspense } from 'react';
import { supabase } from '@/lib/supabase';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import AuraLogo from '@/components/ui/AuraLogo';
import { Lock, Mail, Loader2, Store, ArrowRight, AlertCircle, Eye, EyeOff } from 'lucide-react';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = searchParams.get('redirect') || null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const checkActiveSession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        let user: any = session?.user;
        if (!user) {
          const { data: userData } = await supabase.auth.getUser();
          user = userData?.user;
        }
        if (!user) return;

        if (redirectUrl) {
          router.push(redirectUrl);
          return;
        }

        const { data: profile } = await supabase
          .from('profiles')
          .select('role, store_id')
          .eq('id', user.id)
          .maybeSingle();

        const { data: store } = await supabase
          .from('stores')
          .select('id')
          .eq('owner_id', user.id)
          .limit(1)
          .maybeSingle();

        if (profile?.role === 'admin') {
          router.push('/master');
        } else if (profile?.role === 'owner' || store?.id || profile?.store_id) {
          router.push('/negocios/dashboard');
        } else {
          router.push('/');
        }
      } catch (err) {
        console.error('Error verificando sesión en login:', err);
      }
    };

    checkActiveSession();
  }, [router, redirectUrl]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        if (error.message.toLowerCase().includes('invalid login credentials')) {
          throw new Error('Correo o contraseña incorrectos.');
        }
        if (error.message.toLowerCase().includes('email not confirmed')) {
          throw new Error('Confirma tu correo antes de ingresar.');
        }
        throw error;
      }

      if (!data.user) throw new Error('No se pudo iniciar sesión.');

      if (redirectUrl) {
        router.push(redirectUrl);
        return;
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('role, store_id')
        .eq('id', data.user.id)
        .maybeSingle();

      const { data: store } = await supabase
        .from('stores')
        .select('id')
        .eq('owner_id', data.user.id)
        .limit(1)
        .maybeSingle();

      if (profile?.role === 'admin') {
        router.push('/master');
      } else if (profile?.role === 'owner' || store?.id || profile?.store_id) {
        router.push('/negocios/dashboard');
      } else {
        router.push('/');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Error al iniciar sesión.');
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
            <span className="aura-page-brand__city">Cumaná</span>
          </Link>

          <Link href="/registro" className="aura-page-link-btn">
            <span>Registro</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      </header>

      <main className="aura-auth__main">
        <div className="aura-auth__card">
          <h1 className="aura-auth__title">Iniciar sesión</h1>

          {errorMessage && (
            <div className="ui-merror">
              <AlertCircle size={15} style={{ flexShrink: 0 }} />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="aura-auth__form">
            <div className="aura-field">
              <label className="aura-field__label">Correo</label>
              <div className="aura-field__wrap">
                <Mail className="aura-field__icon" size={16} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  required
                  className="ui-input aura-field__input-icon"
                />
              </div>
            </div>

            <div className="aura-field">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <label className="aura-field__label" style={{ marginBottom: 0 }}>Contraseña</label>
                <Link
                  href="/recuperar"
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    color: 'var(--aura-sky-ink, #1b69a1)',
                    textDecoration: 'none',
                  }}
                >
                  ¿Olvidaste tu contraseña?
                </Link>
              </div>
              <div className="aura-field__wrap">
                <Lock className="aura-field__icon" size={16} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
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

            <button type="submit" disabled={loading} className="ui-btn ui-btn--celestial">
              {loading ? (
                <Loader2 size={17} className="ui-spin" />
              ) : (
                <>
                  <span>Entrar</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>

          <div className="aura-auth__foot">
            <div className="aura-auth__signup">
              ¿Sin cuenta?
              <Link href="/registro">Crear cuenta</Link>
            </div>

            <div className="aura-auth__merchant">
              <span className="aura-auth__merchant-l">
                <Store size={16} style={{ color: 'var(--aura-sky)' }} />
                Comercio
              </span>
              <Link href="/negocios" className="aura-auth__merchant-link">
                Portal comercios
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="aura-payres aura-light">
          <Loader2 className="ui-spin" size={28} style={{ color: 'var(--aura-sky)' }} />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
