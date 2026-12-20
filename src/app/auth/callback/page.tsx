'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import AuraLogo from '@/components/ui/AuraLogo';
import { CheckCircle2, AlertCircle, Loader2, ArrowRight, ShieldCheck } from 'lucide-react';

function AuthCallbackContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('Verificando enlace seguro de Aura...');
  const [nextPath, setNextPath] = useState('/');

  useEffect(() => {
    let active = true;

    const handleCallback = async () => {
      try {
        const code = searchParams.get('code');
        const tokenHash = searchParams.get('token_hash');
        const type = searchParams.get('type');
        const errorParam = searchParams.get('error_description') || searchParams.get('error');
        const rawNext = searchParams.get('next') || '/';
        const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/';
        if (active) setNextPath(safeNext);

        // También leer posibles errores/tipos en el hash (#access_token=...&type=recovery)
        const hashParams =
          typeof window !== 'undefined' && window.location.hash
            ? new URLSearchParams(window.location.hash.replace(/^#/, ''))
            : null;
        const hashError = hashParams?.get('error_description') || hashParams?.get('error');
        const hashType = hashParams?.get('type');

        if (errorParam || hashError) {
          throw new Error(
            decodeURIComponent(String(errorParam || hashError)).replace(/\+/g, ' ')
          );
        }

        const isRecovery =
          type === 'recovery' ||
          hashType === 'recovery' ||
          safeNext === '/auth/reset-password';

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else if (tokenHash && type) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: type as 'signup' | 'recovery' | 'email' | 'invite' | 'email_change',
          });
          if (error) throw error;
        } else {
          // Dejar que detectSessionInUrl procese el hash implícito si viene en #access_token
          await new Promise((r) => setTimeout(r, 350));
        }

        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!active) return;

        if (isRecovery) {
          if (!session) {
            throw new Error(
              'El enlace de recuperación expiró o ya fue utilizado. Solicita uno nuevo.'
            );
          }
          router.replace('/auth/reset-password');
          return;
        }

        // Si es confirmación de correo y ya hay sesión, sincronizar perfil en profiles si hace falta
        if (session?.user) {
          const u = session.user;
          const meta = u.user_metadata || {};
          try {
            await supabase.from('profiles').upsert(
              {
                id: u.id,
                full_name: meta.full_name || undefined,
                phone: meta.phone || undefined,
                id_doc: meta.id_doc || undefined,
                zone: meta.favorite_zone || meta.zone || undefined,
                delivery_address: meta.delivery_address || undefined,
                role: meta.role === 'owner' ? 'owner' : 'customer',
              },
              { onConflict: 'id' }
            );
          } catch {
            // No bloquear la bienvenida si el perfil ya existe
          }
        }

        setStatus('success');
        setMessage(
          session?.user
            ? 'Tu correo ha sido verificado correctamente. Ya puedes entrar a Aura.'
            : 'Tu correo ha sido confirmado. Inicia sesión para comenzar.'
        );
      } catch (err: any) {
        if (!active) return;
        setStatus('error');
        const msg = String(err?.message || '');
        if (msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('invalid')) {
          setMessage(
            'Este enlace ya expiró o fue utilizado anteriormente. Inicia sesión o solicita un nuevo correo.'
          );
        } else {
          setMessage(msg || 'No pudimos validar el enlace de verificación.');
        }
      }
    };

    handleCallback();
    return () => {
      active = false;
    };
  }, [router, searchParams]);

  return (
    <div className="aura-payres aura-light">
      <div className="aura-payres__card" style={{ maxWidth: 420 }}>
        <div style={{ marginBottom: 4 }}>
          <AuraLogo variant="horizontal" height={26} />
        </div>

        {status === 'loading' && (
          <>
            <span className="aura-payres__icon aura-payres__icon--sky">
              <Loader2 size={28} className="ui-spin" />
            </span>
            <h1 className="aura-payres__title">Verificando tu cuenta</h1>
            <p className="aura-payres__sub">{message}</p>
          </>
        )}

        {status === 'success' && (
          <>
            <span className="aura-payres__icon aura-payres__icon--ok">
              <CheckCircle2 size={30} />
            </span>
            <h1 className="aura-payres__title">¡Correo confirmado!</h1>
            <p className="aura-payres__sub">{message}</p>
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Link
                href={nextPath}
                className="ui-btn ui-btn--celestial"
                style={{ justifyContent: 'center' }}
              >
                <span>Entrar a Aura</span>
                <ArrowRight size={15} />
              </Link>
              <Link
                href="/login"
                className="ui-btn ui-btn--soft"
                style={{ justifyContent: 'center' }}
              >
                Ir a iniciar sesión
              </Link>
            </div>
          </>
        )}

        {status === 'error' && (
          <>
            <span className="aura-payres__icon aura-payres__icon--coral">
              <AlertCircle size={30} />
            </span>
            <h1 className="aura-payres__title">Enlace no disponible</h1>
            <p className="aura-payres__sub">{message}</p>
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Link
                href="/login"
                className="ui-btn ui-btn--celestial"
                style={{ justifyContent: 'center' }}
              >
                <span>Ir a iniciar sesión</span>
                <ArrowRight size={15} />
              </Link>
              <Link
                href="/recuperar"
                className="ui-btn ui-btn--soft"
                style={{ justifyContent: 'center' }}
              >
                <ShieldCheck size={15} />
                <span>Solicitar recuperación</span>
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="aura-payres aura-light">
          <Loader2 className="ui-spin" size={28} style={{ color: 'var(--aura-sky)' }} />
        </div>
      }
    >
      <AuthCallbackContent />
    </Suspense>
  );
}
