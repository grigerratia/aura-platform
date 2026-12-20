'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import AuraLogo from '@/components/ui/AuraLogo';
import {
  Lock,
  Mail,
  Loader2,
  Store,
  ArrowRight,
  AlertCircle,
  HelpCircle,
} from 'lucide-react';

export default function OwnerLogin() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [emailConfirmHelp, setEmailConfirmHelp] = useState(false);

  useEffect(() => {
    const checkMerchantSession = async () => {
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

        const { data: profile } = await supabase
          .from('profiles')
          .select('role, store_id')
          .eq('id', user.id)
          .maybeSingle();

        const { data: userStore } = await supabase
          .from('stores')
          .select('id')
          .eq('owner_id', user.id)
          .limit(1)
          .maybeSingle();

        if (userStore?.id || profile?.store_id) {
          router.push('/negocios/dashboard');
        }
      } catch (err) {
        console.error('Error comprobando sesión de comercio:', err);
      }
    };

    checkMerchantSession();
  }, [router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);
    setEmailConfirmHelp(false);

    try {
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (authError) {
        if (
          authError.message.toLowerCase().includes('email not confirmed') ||
          authError.message.toLowerCase().includes('email_not_confirmed') ||
          authError.message.toLowerCase().includes('confirm')
        ) {
          setEmailConfirmHelp(true);
          throw new Error('Tu correo aún no ha sido confirmado.');
        }
        throw authError;
      }

      const user = authData.user;
      if (!user) throw new Error('No se pudo autenticar el usuario.');

      const { data: profile } = await supabase
        .from('profiles')
        .select('role, store_id, is_blocked, block_reason')
        .eq('id', user.id)
        .maybeSingle();

      if (profile?.is_blocked) {
        await supabase.auth.signOut();
        throw new Error(profile.block_reason || 'Esta cuenta de comercio se encuentra suspendida.');
      }

      let userStoreId = profile?.store_id;

      if (!userStoreId) {
        const { data: userStore } = await supabase
          .from('stores')
          .select('id')
          .eq('owner_id', user.id)
          .limit(1)
          .maybeSingle();

        if (userStore) {
          userStoreId = userStore.id;
          await supabase.from('profiles').upsert({
            id: user.id,
            role: 'owner',
            store_id: userStore.id,
            full_name: user.user_metadata?.full_name || 'Comerciante Aura',
          });
        }
      }

      if (profile?.role === 'admin') {
        return router.push('/master');
      }

      if (userStoreId || profile?.role === 'owner') {
        return router.push('/negocios/dashboard');
      }

      router.push('/negocios/registro');
    } catch (error: any) {
      setErrorMessage(error.message || 'Error al iniciar sesión.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    const targetEmail = email.trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      setErrorMessage('Ingresa tu correo comercial arriba para enviarte el enlace de recuperación.');
      return;
    }
    setResetLoading(true);
    setErrorMessage(null);
    setResetMessage(null);
    try {
      const redirectTo =
        typeof window !== 'undefined'
          ? `${window.location.origin}/auth/callback?next=/auth/reset-password`
          : undefined;
      const { error } = await supabase.auth.resetPasswordForEmail(targetEmail, { redirectTo });
      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('seconds') || msg.includes('after')) {
          throw new Error('Por seguridad, espera 60 segundos antes de solicitar otro enlace.');
        }
        if (msg.includes('rate') || msg.includes('limit')) {
          throw new Error(
            'Se alcanzó temporalmente el límite de envíos de correo del servidor. Intenta de nuevo en unos minutos.'
          );
        }
      }
      setResetMessage(
        `Si ${targetEmail} está registrado, enviamos un enlace seguro de un solo uso para cambiar tu contraseña.`
      );
    } catch (err: any) {
      setErrorMessage(err?.message || 'No se pudo enviar el correo de recuperación.');
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="aura-auth aura-light">
      <header className="aura-page-header">
        <div className="aura-page-header__inner aura-page-header__inner--sm">
          <Link href="/" className="aura-page-brand" aria-label="Aura">
            <AuraLogo variant="horizontal" height={24} />
            <span className="aura-page-brand__city">Comercios</span>
          </Link>

          <Link href="/negocios/registro" className="aura-page-link-btn">
            <span>Afiliar tienda</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      </header>

      <main className="aura-auth__main">
        <div className="aura-auth__card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
            <span className="ui-mhead-icon ui-mhead-icon--sky">
              <Store size={18} />
            </span>
            <div>
              <h1 className="aura-auth__title" style={{ fontSize: '1.3rem' }}>
                Panel de comercios
              </h1>
            </div>
          </div>

          {errorMessage && (
            <div className="ui-mstack ui-mstack--sm">
              <div className="ui-merror">
                <AlertCircle size={15} style={{ flexShrink: 0 }} />
                <span>{errorMessage}</span>
              </div>
              {emailConfirmHelp && (
                <div className="aura-master-vault-note">
                  <span className="aura-master-vault-note__head">
                    <HelpCircle size={13} />
                    Activa tu cuenta
                  </span>
                  <span>Revisa tu correo (o spam) y abre el enlace de confirmación.</span>
                </div>
              )}
            </div>
          )}

          {resetMessage && (
            <div className="aura-master-vault-note" role="status">
              <span className="aura-master-vault-note__head">
                <Mail size={13} />
                Recuperación enviada
              </span>
              <span>{resetMessage}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="aura-auth__form">
            <div className="aura-field">
              <label className="aura-field__label">Correo</label>
              <div className="aura-field__wrap">
                <Mail className="aura-field__icon" size={16} />
                <input
                  type="email"
                  required
                  className="ui-input aura-field__input-icon"
                  placeholder="tienda@correo.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="aura-field">
              <label className="aura-field__label">Contraseña</label>
              <div className="aura-field__wrap">
                <Lock className="aura-field__icon" size={16} />
                <input
                  type="password"
                  required
                  className="ui-input aura-field__input-icon"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>

            <button type="submit" disabled={loading} className="ui-btn ui-btn--celestial">
              {loading ? (
                <Loader2 size={17} className="ui-spin" />
              ) : (
                <>
                  <Store size={16} />
                  <span>Entrar a mi tienda</span>
                </>
              )}
            </button>
          </form>

          <div className="aura-auth__foot">
            <button
              type="button"
              onClick={handlePasswordReset}
              disabled={resetLoading}
              className="aura-page-link-btn"
              style={{ marginBottom: '0.6rem', justifyContent: 'center', width: '100%' }}
            >
              {resetLoading ? 'Enviando enlace...' : '¿Olvidaste tu contraseña? Recuperar acceso'}
            </button>
            <div className="aura-auth__signup">
              ¿Aún no registras tu tienda?
              <Link href="/negocios/registro">Afiliar comercio</Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
