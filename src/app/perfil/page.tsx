'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { getAuthHeaders, purgeClientUserCache } from '@/lib/clientAuth';
import { resolveAuraLevel } from '@/lib/auraPoints';
import {
  DEFAULT_CITY,
  VENEZUELA_CITIES,
  detectUserCityFromBrowser,
  getZonesForCity,
  inferCityFromZone,
  normalizeLegacyZone,
} from '@/lib/venezuelaLocations';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  User,
  MapPin,
  LocateFixed,
  ShieldCheck,
  LogOut,
  Save,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
} from 'lucide-react';
import Header from '@/components/Header';

export default function ProfilePage() {
  const router = useRouter();
  const { confirm, toast } = useFeedback();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [detectingCity, setDetectingCity] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState({
    full_name: '',
    id_doc: '',
    phone: '',
    phone_alt: '',
    city: DEFAULT_CITY,
    zone: 'Centro de Cumaná',
    delivery_address: '',
    wallet_credit_usd: 0,
    trust_score: 0,
    is_vip: false,
    role: 'customer',
  });

  useEffect(() => {
    let isMounted = true;

    const loadProfile = async () => {
      setLoading(true);
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        let activeUser = session?.user || null;

        if (!activeUser) {
          const { data: userData } = await supabase.auth.getUser();
          activeUser = userData?.user || null;
        }

        if (!isMounted) return;
        if (!activeUser) {
          router.push('/login?redirect=/perfil');
          return;
        }

        setUser(activeUser);

        const { data: profileData } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', activeUser.id)
          .maybeSingle();

        if (!isMounted) return;

        const meta = activeUser.user_metadata || {};
        const savedZone = normalizeLegacyZone(profileData?.zone || meta.favorite_zone || '');
        const resolvedCity = meta.city || inferCityFromZone(savedZone) || DEFAULT_CITY;
        const cityZones = getZonesForCity(resolvedCity);

        setProfile({
          full_name: profileData?.full_name || meta.full_name || '',
          id_doc: profileData?.id_doc || meta.id_doc || '',
          phone: profileData?.phone || meta.phone || '',
          phone_alt: profileData?.phone_alt || meta.phone_alt || '',
          city: resolvedCity,
          zone: savedZone || cityZones[0] || 'Centro de Cumaná',
          delivery_address: profileData?.delivery_address || meta.delivery_address || '',
          wallet_credit_usd: profileData?.wallet_credit_usd ?? 0,
          trust_score: Number(profileData?.trust_score ?? 0),
          is_vip: profileData?.is_vip ?? false,
          role: profileData?.role || 'customer',
        });
      } catch (err) {
        console.error('Error cargando perfil:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadProfile();
    return () => {
      isMounted = false;
    };
  }, [router]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setSaving(true);
    setErrorMsg(null);
    setSaveSuccess(false);

    try {
      const cleanPhone = profile.phone.replace(/\D/g, '');
      const cleanPhoneAlt = profile.phone_alt ? profile.phone_alt.replace(/\D/g, '') : null;

      await supabase.auth.updateUser({
        data: {
          full_name: profile.full_name.trim(),
          id_doc: profile.id_doc.trim(),
          phone: cleanPhone,
          phone_alt: cleanPhoneAlt,
          city: profile.city,
          favorite_zone: profile.zone,
          delivery_address: profile.delivery_address.trim(),
        },
      });

      const { error } = await supabase.from('profiles').upsert({
        id: user.id,
        full_name: profile.full_name.trim(),
        phone: cleanPhone,
        id_doc: profile.id_doc.trim(),
        zone: profile.zone,
        delivery_address: profile.delivery_address.trim(),
        phone_alt: cleanPhoneAlt,
      });

      if (error) throw error;

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3500);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al guardar.');
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    setUser(null);
    purgeClientUserCache();
    try {
      await supabase.auth.signOut();
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura_user_signed_out'));
    }
    router.push('/');
    router.refresh();
  };

  if (loading) {
    return (
      <div className="aura-payres aura-light">
        <Loader2 className="ui-spin" size={28} style={{ color: 'var(--aura-sky)' }} />
      </div>
    );
  }

  return (
    <div className="aura-profile aura-light">
      <Header />

      <main className="aura-profile__main">
        <div className="aura-profile__top">
          <div>
            <Link href="/" className="aura-profile__back">
              <ArrowLeft size={14} />
              <span>Inicio</span>
            </Link>
            <h1 className="aura-profile__title">Mi perfil</h1>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="ui-btn ui-btn--soft ui-btn--sm ui-btn--auto"
            style={{ color: 'var(--aura-coral-ink)', background: 'var(--aura-coral-soft)' }}
          >
            <LogOut size={14} />
            <span>Salir</span>
          </button>
        </div>

        {saveSuccess && (
          <div className="aura-alert aura-alert--success">
            <CheckCircle2 size={16} />
            <span>Datos actualizados.</span>
          </div>
        )}

        {errorMsg && (
          <div className="ui-merror">
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="aura-profile__stats">
          <div className="aura-profile__stat">
            <span className="aura-profile__stat-k">Billetera</span>
            <div className="aura-profile__stat-v" style={{ color: 'var(--aura-aurora-ink)' }}>
              ${profile.wallet_credit_usd.toFixed(2)}
            </div>
            <span className="aura-profile__stat-sub">USD disponible</span>
          </div>

          <div className="aura-profile__stat">
            <span className="aura-profile__stat-k">Puntos Aura</span>
            <div className="aura-profile__stat-v">
              <ShieldCheck size={20} style={{ color: 'var(--aura-sky)' }} />
              <span>{profile.trust_score} pts</span>
            </div>
            <span className="aura-profile__stat-sub">
              Nivel {resolveAuraLevel(profile.trust_score).name}
            </span>
          </div>

          <div className="aura-profile__stat">
            <span className="aura-profile__stat-k">Cuenta</span>
            <div className="aura-profile__stat-v">
              <User size={20} style={{ color: 'var(--aura-ink-muted)' }} />
              <span>{profile.role === 'owner' ? 'Comercio' : 'Comprador'}</span>
            </div>
            <span className="aura-profile__stat-sub">Perfil activo</span>
          </div>
        </div>

        <form onSubmit={handleSave} className="ui-mstack">
          <section className="aura-profile__section">
            <div className="aura-profile__sec-head">
              <h2 className="aura-profile__sec-title">
                <User size={16} style={{ color: 'var(--aura-sky)' }} />
                Datos personales
              </h2>
            </div>

            <div className="aura-profile__grid">
              <div className="aura-field">
                <label className="aura-field__label">Nombre completo</label>
                <input
                  type="text"
                  required
                  value={profile.full_name}
                  onChange={(e) => setProfile({ ...profile, full_name: e.target.value })}
                  className="ui-input"
                />
              </div>

              <div className="aura-field">
                <label className="aura-field__label">Cédula</label>
                <input
                  type="text"
                  required
                  placeholder="V-18456789"
                  value={profile.id_doc}
                  onChange={(e) => setProfile({ ...profile, id_doc: e.target.value })}
                  className="ui-input aura-num"
                />
              </div>

              <div className="aura-field">
                <label className="aura-field__label">Correo</label>
                <input
                  type="email"
                  disabled
                  value={user?.email || ''}
                  className="ui-input"
                  style={{ opacity: 0.65 }}
                />
              </div>

              <div className="aura-field">
                <label className="aura-field__label">WhatsApp</label>
                <input
                  type="tel"
                  required
                  placeholder="04141234567"
                  value={profile.phone}
                  onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                  className="ui-input aura-num"
                />
              </div>

              <div className="aura-field aura-profile__grid-full">
                <label className="aura-field__label">Teléfono alterno (opcional)</label>
                <input
                  type="tel"
                  placeholder="04249876543"
                  value={profile.phone_alt}
                  onChange={(e) => setProfile({ ...profile, phone_alt: e.target.value })}
                  className="ui-input aura-num"
                />
              </div>
            </div>
          </section>

          <section className="aura-profile__section">
            <div className="aura-profile__sec-head">
              <h2 className="aura-profile__sec-title">
                <MapPin size={16} style={{ color: 'var(--aura-aurora)' }} />
                Ubicación
              </h2>
              <button
                type="button"
                disabled={detectingCity}
                onClick={async () => {
                  setDetectingCity(true);
                  const detected = await detectUserCityFromBrowser();
                  setDetectingCity(false);
                  if (detected?.city) {
                    const zones = getZonesForCity(detected.city);
                    setProfile((prev) => ({
                      ...prev,
                      city: detected.city,
                      zone: zones[0] || prev.zone,
                    }));
                    toast.success(`Ciudad detectada: ${detected.city}`);
                  } else {
                    toast.info('No pudimos detectar tu ubicación. Elige tu ciudad manualmente.');
                  }
                }}
                className="aura-link-btn"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                <LocateFixed size={13} />
                <span>{detectingCity ? 'Detectando...' : 'Detectar ciudad'}</span>
              </button>
            </div>

            <div className="aura-profile__grid">
              <div className="aura-field">
                <label className="aura-field__label">Ciudad</label>
                <select
                  value={profile.city}
                  onChange={(e) => {
                    const nextCity = e.target.value;
                    const nextZones = getZonesForCity(nextCity);
                    setProfile({
                      ...profile,
                      city: nextCity,
                      zone: nextZones[0] || '',
                    });
                  }}
                  className="ui-select"
                >
                  {VENEZUELA_CITIES.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.state})
                    </option>
                  ))}
                </select>
              </div>

              <div className="aura-field">
                <label className="aura-field__label">Zona / Sector</label>
                <select
                  value={profile.zone}
                  onChange={(e) => setProfile({ ...profile, zone: e.target.value })}
                  className="ui-select"
                >
                  {(() => {
                    const baseZones = getZonesForCity(profile.city);
                    const zoneList =
                      profile.zone && !baseZones.includes(profile.zone)
                        ? [profile.zone, ...baseZones]
                        : baseZones;
                    return zoneList.map((zone) => (
                      <option key={zone} value={zone}>
                        {zone}
                      </option>
                    ));
                  })()}
                </select>
              </div>

              <div className="aura-field aura-profile__grid-full">
                <label className="aura-field__label">Dirección de referencia</label>
                <input
                  type="text"
                  placeholder="Ej. Av. Gran Mariscal, Edif. Sucre"
                  value={profile.delivery_address}
                  onChange={(e) => setProfile({ ...profile, delivery_address: e.target.value })}
                  className="ui-input"
                />
              </div>
            </div>
          </section>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              disabled={saving}
              className="ui-btn ui-btn--celestial ui-btn--auto"
              style={{ minWidth: 180 }}
            >
              {saving ? (
                <Loader2 size={16} className="ui-spin" />
              ) : (
                <>
                  <Save size={16} />
                  <span>Guardar</span>
                </>
              )}
            </button>
          </div>
        </form>

        <section
          className="aura-profile__section"
          style={{ marginTop: '1.5rem' }}
        >
          <div className="aura-profile__sec-head">
            <h2 className="aura-profile__sec-title">
              <ShieldCheck size={16} style={{ color: 'var(--aura-ink-muted)' }} />
              Privacidad y cuenta
            </h2>
            <Link href="/privacidad" className="aura-link-btn">
              Ver política de privacidad
            </Link>
          </div>
          <p style={{ margin: '0 0 0.85rem', fontSize: '0.84rem', color: 'var(--aura-ink-muted)' }}>
            Si deseas cerrar tu cuenta de forma permanente, eliminaremos tu perfil, preferencias y
            credenciales de acceso. Esta acción no se puede deshacer.
          </p>
          <button
            type="button"
            disabled={deletingAccount}
            onClick={async () => {
              const ok = await confirm({
                title: '¿Eliminar tu cuenta permanentemente?',
                message:
                  'Se borrarán tu perfil, tus preferencias y tu acceso a Aura. Si tienes saldo o apartados activos, revísalos antes de continuar.',
                confirmText: 'Sí, eliminar mi cuenta',
                cancelText: 'Cancelar',
                danger: true,
              });
              if (!ok) return;
              setDeletingAccount(true);
              setErrorMsg(null);
              try {
                const headers = await getAuthHeaders();
                const res = await fetch('/api/account/delete', {
                  method: 'DELETE',
                  headers,
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data?.success) {
                  throw new Error(data?.error || 'No se pudo eliminar la cuenta.');
                }
                await supabase.auth.signOut().catch(() => {});
                purgeClientUserCache();
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('aura_user_signed_out'));
                }
                toast.success('Tu cuenta ha sido eliminada.');
                router.push('/');
              } catch (err: any) {
                setErrorMsg(err?.message || 'Error al eliminar tu cuenta.');
              } finally {
                setDeletingAccount(false);
              }
            }}
            className="aura-link-btn"
            style={{
              color: 'var(--aura-coral-ink)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontWeight: 700,
            }}
          >
            {deletingAccount ? <Loader2 size={14} className="ui-spin" /> : <Trash2 size={14} />}
            <span>{deletingAccount ? 'Eliminando cuenta...' : 'Eliminar mi cuenta'}</span>
          </button>
        </section>
      </main>
    </div>
  );
}
