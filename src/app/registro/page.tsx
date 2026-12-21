'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import AuraLogo from '@/components/ui/AuraLogo';
import {
  DEFAULT_CITY,
  VENEZUELA_CITIES,
  detectUserCityFromBrowser,
  getZonesForCity,
} from '@/lib/venezuelaLocations';
import {
  User,
  Mail,
  Lock,
  Phone,
  MapPin,
  LocateFixed,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Tag,
  Store,
  Utensils,
  Smartphone,
  Wrench,
  Pill,
  Car,
  BookOpen,
  Armchair,
} from 'lucide-react';
import './registro.css';

const AVAILABLE_CATEGORIES = [
  { id: 'comida', label: 'Comida', icon: Utensils },
  { id: 'tecnologia', label: 'Tecnología', icon: Smartphone },
  { id: 'moda', label: 'Moda', icon: Tag },
  { id: 'ferreteria', label: 'Ferretería', icon: Wrench },
  { id: 'farmacia', label: 'Farmacia', icon: Pill },
  { id: 'vehiculos', label: 'Vehículos', icon: Car },
  { id: 'libreria', label: 'Librería', icon: BookOpen },
  { id: 'hogar', label: 'Hogar', icon: Armchair },
];

export default function CustomerRegisterPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successRegistration, setSuccessRegistration] = useState(false);
  const [needsEmailConfirm, setNeedsEmailConfirm] = useState(false);
  const [canSubmitStep3, setCanSubmitStep3] = useState(false);
  const [detectingCity, setDetectingCity] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [formData, setFormData] = useState({
    full_name: '',
    id_doc_type: 'V',
    id_doc_number: '',
    email: '',
    password: '',
    confirmPassword: '',
    phone: '',
    phone_alt: '',
    city: DEFAULT_CITY,
    favorite_zone: '',
    delivery_address: '',
    preferred_categories: ['comida', 'tecnologia', 'moda'] as string[],
  });

  // Autodetectar ciudad por ubicación GPS silenciosamente al abrir el registro
  useEffect(() => {
    let active = true;
    detectUserCityFromBrowser().then((detected) => {
      if (!active || !detected?.city) return;
      setFormData((prev) =>
        prev.favorite_zone ? prev : { ...prev, city: detected.city }
      );
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (step === 3) {
      setCanSubmitStep3(false);
      const timer = setTimeout(() => setCanSubmitStep3(true), 350);
      return () => clearTimeout(timer);
    }
    setCanSubmitStep3(false);
  }, [step]);

  const strength = (() => {
    const p = formData.password;
    if (!p) return 0;
    let score = 0;
    if (p.length >= 6) score += 1;
    if (p.length >= 8) score += 1;
    if (/[A-Z]/.test(p) || /[0-9]/.test(p)) score += 1;
    return score;
  })();

  const handleNextStep = () => {
    setErrorMsg(null);
    if (step === 1) {
      if (formData.full_name.trim().length < 3) {
        return setErrorMsg('Ingresa tu nombre y apellido.');
      }
      const cleanId = formData.id_doc_number.replace(/\D/g, '');
      if (cleanId.length < 6) {
        return setErrorMsg('Ingresa una cédula válida (mínimo 6 dígitos).');
      }
      if (!formData.email.trim() || !formData.email.includes('@')) {
        return setErrorMsg('Ingresa un correo electrónico válido.');
      }
      if (formData.password.length < 6) {
        return setErrorMsg('La contraseña debe tener al menos 6 caracteres.');
      }
      if (formData.password !== formData.confirmPassword) {
        return setErrorMsg('Las contraseñas no coinciden. Verifica ambos campos.');
      }
    } else if (step === 2) {
      const clean = formData.phone.replace(/\D/g, '');
      if (clean.length < 10) {
        return setErrorMsg('Ingresa un número de WhatsApp válido (ej. 04141234567).');
      }
    }
    setStep((prev) => Math.min(prev + 1, 3) as 1 | 2 | 3);
  };

  const handlePrevStep = () => {
    setErrorMsg(null);
    setStep((prev) => Math.max(prev - 1, 1) as 1 | 2 | 3);
  };

  const toggleCategory = (catId: string) => {
    setFormData((prev) => {
      const exists = prev.preferred_categories.includes(catId);
      return {
        ...prev,
        preferred_categories: exists
          ? prev.preferred_categories.filter((c) => c !== catId)
          : [...prev.preferred_categories, catId],
      };
    });
  };

  const syncProfile = async (
    userId: string,
    fields: {
      full_name: string;
      phone: string;
      id_doc: string;
      zone: string;
      delivery_address: string;
      phone_alt: string | null;
      preferred_categories: string[];
    }
  ) => {
    // 1. Si el trigger de Auth ya creó el perfil, UPDATE evita conflictos RLS de INSERT y columnas protegidas
    const { data: updatedRows, error: updateExtErr } = await supabase
      .from('profiles')
      .update({
        full_name: fields.full_name,
        phone: fields.phone,
        id_doc: fields.id_doc,
        zone: fields.zone,
        delivery_address: fields.delivery_address,
        phone_alt: fields.phone_alt,
        preferred_categories: fields.preferred_categories,
      })
      .eq('id', userId)
      .select('id');

    if (!updateExtErr && updatedRows && updatedRows.length > 0) return;

    if (updateExtErr) {
      // Fallback UPDATE solo con campos base si alguna columna extendida no existe
      const { data: basicUpdated, error: updateBaseErr } = await supabase
        .from('profiles')
        .update({ full_name: fields.full_name, phone: fields.phone })
        .eq('id', userId)
        .select('id');
      if (!updateBaseErr && basicUpdated && basicUpdated.length > 0) return;
    }

    // 2. Si aún no existía fila en profiles, intentar UPSERT sin sobrescribir campos financieros/rol si falla
    const { error: upsertExtErr } = await supabase.from('profiles').upsert({
      id: userId,
      full_name: fields.full_name,
      phone: fields.phone,
      id_doc: fields.id_doc,
      zone: fields.zone,
      delivery_address: fields.delivery_address,
      phone_alt: fields.phone_alt,
      preferred_categories: fields.preferred_categories,
      role: 'customer',
    });

    if (upsertExtErr) {
      await supabase.from('profiles').upsert({
        id: userId,
        full_name: fields.full_name,
        phone: fields.phone,
      });
    }
  };

  const handleFinalRegister = async () => {
    if (!canSubmitStep3 || loading) return;
    setErrorMsg(null);

    if (formData.full_name.trim().length < 3) {
      setStep(1);
      return setErrorMsg('Ingresa tu nombre y apellido.');
    }
    const cleanId = formData.id_doc_number.replace(/\D/g, '');
    if (cleanId.length < 6) {
      setStep(1);
      return setErrorMsg('Ingresa una cédula válida.');
    }
    const cleanPhone = formData.phone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      setStep(2);
      return setErrorMsg('Ingresa un número de WhatsApp válido.');
    }
    if (!formData.favorite_zone) {
      return setErrorMsg('Selecciona tu zona habitual.');
    }
    if (formData.delivery_address.trim().length < 5) {
      return setErrorMsg('Ingresa una dirección o punto de referencia.');
    }

    if (formData.password !== formData.confirmPassword) {
      setStep(1);
      return setErrorMsg('Las contraseñas no coinciden. Verifica ambos campos.');
    }
    if (!acceptedTerms) {
      return setErrorMsg('Debes aceptar los Términos y Condiciones y la Política de Privacidad.');
    }

    setLoading(true);

    try {
      const fullIdDoc = `${formData.id_doc_type}-${cleanId}`;
      const cleanPhoneAlt = formData.phone_alt ? formData.phone_alt.replace(/\D/g, '') : null;
      const email = formData.email.trim().toLowerCase();
      const emailRedirectTo =
        typeof window !== 'undefined'
          ? `${window.location.origin}/auth/callback?next=/`
          : undefined;

      const { data: authData, error: authError } = await supabase.auth.signUp({
        email,
        password: formData.password,
        options: {
          emailRedirectTo,
          data: {
            full_name: formData.full_name.trim(),
            id_doc: fullIdDoc,
            phone: cleanPhone,
            phone_alt: cleanPhoneAlt,
            role: 'customer',
            city: formData.city,
            zone: formData.favorite_zone,
            favorite_zone: formData.favorite_zone,
            delivery_address: formData.delivery_address.trim(),
            preferred_categories: formData.preferred_categories,
            terms_accepted_at: new Date().toISOString(),
          },
        },
      });

      let userId = authData?.user?.id;
      let activeSession = authData?.session ?? null;

      // Supabase devuelve identities: [] cuando el correo ya existe y hay confirmación activa
      if (!authError && authData?.user && Array.isArray(authData.user.identities) && authData.user.identities.length === 0) {
        const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password: formData.password,
        });
        if (signInError) {
          throw new Error('Este correo ya está registrado. Inicia sesión para continuar.');
        }
        userId = signInData.user.id;
        activeSession = signInData.session;
      }

      if (authError) {
        const msg = authError.message.toLowerCase();
        if (msg.includes('already registered') || msg.includes('already exists') || msg.includes('registered')) {
          const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
            email,
            password: formData.password,
          });
          if (signInError) {
            throw new Error('Este correo ya está registrado. Inicia sesión para continuar.');
          }
          userId = signInData.user.id;
          activeSession = signInData.session;
        } else {
          throw authError;
        }
      }

      if (!userId) {
        throw new Error('No se pudo completar el registro. Intenta nuevamente.');
      }

      // Solo sincronizar profiles si ya existe sesión autenticada (evita falsos errores RLS)
      if (activeSession) {
        try {
          await syncProfile(userId, {
            full_name: formData.full_name.trim(),
            phone: cleanPhone,
            id_doc: fullIdDoc,
            zone: formData.favorite_zone,
            delivery_address: formData.delivery_address.trim(),
            phone_alt: cleanPhoneAlt,
            preferred_categories: formData.preferred_categories,
          });
        } catch (profileErr) {
          console.warn('Perfil se sincronizará al iniciar sesión:', profileErr);
        }
        setNeedsEmailConfirm(false);
      } else {
        setNeedsEmailConfirm(true);
      }

      setSuccessRegistration(true);
    } catch (err: any) {
      console.error('Error en registro:', err);
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('database error saving new user')) {
        setErrorMsg('No se pudo inicializar el perfil en la base de datos. Intenta de nuevo en unos momentos.');
      } else {
        setErrorMsg(msg || 'No se pudo crear la cuenta. Verifica tus datos.');
      }
    } finally {
      setLoading(false);
    }
  };

  const formattedIdDoc = `${formData.id_doc_type}-${formData.id_doc_number.replace(/\D/g, '')}`;

  return (
    <div className="aura-reg">
      <header className="aura-reg-header">
        <div className="aura-reg-header__inner">
          <Link href="/" className="aura-reg-brand" aria-label="Aura">
            <AuraLogo variant="horizontal" height={24} />
            <span className="aura-reg-brand__city">Cumaná</span>
          </Link>

          <Link href="/login" className="aura-reg-login-link">
            Iniciar sesión
          </Link>
        </div>
      </header>

      <main className="aura-reg-main">
        {successRegistration ? (
          <div className="aura-reg-card aura-reg-success">
            <div className="aura-reg-success__icon">
              <CheckCircle2 size={28} />
            </div>

            <div className="aura-reg-intro">
              <h1 className="aura-reg-intro__title">Cuenta creada</h1>
              <p className="aura-reg-intro__sub">
                {needsEmailConfirm
                  ? `Revisa ${formData.email.trim()} para confirmar tu cuenta y entrar.`
                  : `Bienvenido, ${formData.full_name.trim()}.`}
              </p>
            </div>

            <div className="aura-reg-summary">
              <div>
                <span className="aura-reg-summary__k">Cédula</span>
                <span className="aura-reg-summary__v">{formattedIdDoc}</span>
              </div>
              <div>
                <span className="aura-reg-summary__k">WhatsApp</span>
                <span className="aura-reg-summary__v aura-reg-summary__v--emerald">
                  {formData.phone}
                </span>
              </div>
              <div>
                <span className="aura-reg-summary__k">Zona</span>
                <span className="aura-reg-summary__v">{formData.favorite_zone}</span>
              </div>
              <div>
                <span className="aura-reg-summary__k">Billetera</span>
                <span className="aura-reg-summary__v aura-reg-summary__v--emerald">$0.00 USD</span>
              </div>
              <div className="aura-reg-summary__full">
                <span className="aura-reg-summary__k">Dirección</span>
                <span className="aura-reg-summary__v">{formData.delivery_address}</span>
              </div>
            </div>

            <div className="aura-reg-success__actions">
              {needsEmailConfirm ? (
                <button
                  type="button"
                  onClick={() => router.push('/login')}
                  className="aura-reg-btn aura-reg-btn--primary aura-reg-btn--full"
                >
                  <span>Ir a iniciar sesión</span>
                  <ArrowRight size={15} />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => router.push('/')}
                    className="aura-reg-btn aura-reg-btn--primary aura-reg-btn--full"
                  >
                    <span>Explorar Aura</span>
                    <ArrowRight size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push('/perfil')}
                    className="aura-reg-btn aura-reg-btn--secondary aura-reg-btn--full"
                  >
                    <span>Configurar mi perfil</span>
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="aura-reg-intro">
              <h1 className="aura-reg-intro__title">Crear cuenta</h1>
              <p className="aura-reg-intro__sub">Reserva y compra en tiendas locales de Cumaná.</p>
            </div>

            <div className="aura-reg-stepper">
              <div className="aura-reg-stepper__labels">
                <span className={step >= 1 ? 'aura-reg-stepper__label--active' : ''}>1. Cuenta</span>
                <span className={step >= 2 ? 'aura-reg-stepper__label--active' : ''}>2. Contacto</span>
                <span className={step >= 3 ? 'aura-reg-stepper__label--active' : ''}>3. Ubicación</span>
              </div>
              <div className="aura-reg-stepper__track">
                <div
                  className="aura-reg-stepper__fill"
                  style={{ width: `${(step / 3) * 100}%` }}
                />
              </div>
            </div>

            <div className="aura-reg-card">
              {errorMsg && (
                <div className="aura-reg-error" role="alert">
                  <AlertCircle size={16} />
                  <span>{errorMsg}</span>
                </div>
              )}

              {step === 1 && (
                <div className="aura-reg-step">
                  <h2 className="aura-reg-step__title">Datos de acceso</h2>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">Nombre y apellido</label>
                    <div className="aura-reg-input-wrap">
                      <User size={16} className="aura-reg-input-icon" />
                      <input
                        type="text"
                        autoComplete="name"
                        placeholder="Ej. Carlos Salazar"
                        value={formData.full_name}
                        onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                        className="aura-reg-input aura-reg-input--icon"
                      />
                    </div>
                  </div>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">
                      <span>Cédula de identidad</span>
                      <span className="aura-reg-label__opt">Para retiros en tienda</span>
                    </label>
                    <div className="aura-reg-id-row">
                      <select
                        aria-label="Tipo de documento"
                        value={formData.id_doc_type}
                        onChange={(e) => setFormData({ ...formData, id_doc_type: e.target.value })}
                        className="aura-reg-select aura-reg-select--doc"
                      >
                        <option value="V">V-</option>
                        <option value="E">E-</option>
                        <option value="J">J-</option>
                      </select>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="18456789"
                        value={formData.id_doc_number}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            id_doc_number: e.target.value.replace(/\D/g, ''),
                          })
                        }
                        className="aura-reg-input"
                      />
                    </div>
                  </div>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">Correo electrónico</label>
                    <div className="aura-reg-input-wrap">
                      <Mail size={16} className="aura-reg-input-icon" />
                      <input
                        type="email"
                        autoComplete="email"
                        placeholder="correo@ejemplo.com"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="aura-reg-input aura-reg-input--icon"
                      />
                    </div>
                  </div>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">
                      <span>Contraseña</span>
                      <span className="aura-reg-label__opt">Mín. 6 caracteres</span>
                    </label>
                    <div className="aura-reg-input-wrap">
                      <Lock size={16} className="aura-reg-input-icon" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="••••••••"
                        value={formData.password}
                        onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                        className="aura-reg-input aura-reg-input--icon aura-reg-input--pass"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        onClick={() => setShowPassword(!showPassword)}
                        className="aura-reg-eye"
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>

                    {formData.password && (
                      <div className="aura-reg-strength">
                        <span
                          className={`aura-reg-strength__bar ${
                            strength >= 1 ? 'aura-reg-strength__bar--weak' : ''
                          }`}
                        />
                        <span
                          className={`aura-reg-strength__bar ${
                            strength >= 2 ? 'aura-reg-strength__bar--good' : ''
                          }`}
                        />
                        <span
                          className={`aura-reg-strength__bar ${
                            strength >= 3 ? 'aura-reg-strength__bar--strong' : ''
                          }`}
                        />
                        <span className="aura-reg-strength__text">
                          {strength === 1 ? 'Básica' : strength === 2 ? 'Buena' : 'Segura'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">Confirmar contraseña</label>
                    <div className="aura-reg-input-wrap">
                      <Lock size={16} className="aura-reg-input-icon" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Repite tu contraseña"
                        value={formData.confirmPassword}
                        onChange={(e) =>
                          setFormData({ ...formData, confirmPassword: e.target.value })
                        }
                        className="aura-reg-input aura-reg-input--icon"
                      />
                    </div>
                    {formData.confirmPassword && (
                      <span
                        style={{
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          color:
                            formData.password === formData.confirmPassword
                              ? '#1b7369'
                              : '#a83c45',
                          marginTop: 4,
                          display: 'block',
                        }}
                      >
                        {formData.password === formData.confirmPassword
                          ? '✓ Las contraseñas coinciden'
                          : 'Las contraseñas no coinciden'}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="aura-reg-step">
                  <h2 className="aura-reg-step__title">Contacto para reservas</h2>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">WhatsApp</label>
                    <div className="aura-reg-input-wrap">
                      <Phone size={16} className="aura-reg-input-icon" />
                      <input
                        type="tel"
                        autoComplete="tel"
                        placeholder="04141234567"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        className="aura-reg-input aura-reg-input--icon"
                      />
                    </div>
                  </div>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">
                      <span>Teléfono alterno</span>
                      <span className="aura-reg-label__opt">Opcional</span>
                    </label>
                    <input
                      type="tel"
                      placeholder="04249876543"
                      value={formData.phone_alt}
                      onChange={(e) => setFormData({ ...formData, phone_alt: e.target.value })}
                      className="aura-reg-input"
                    />
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="aura-reg-step">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <h2 className="aura-reg-step__title" style={{ margin: 0 }}>Ubicación e intereses</h2>
                    <button
                      type="button"
                      disabled={detectingCity}
                      onClick={async () => {
                        setDetectingCity(true);
                        const detected = await detectUserCityFromBrowser();
                        setDetectingCity(false);
                        if (detected?.city) {
                          setFormData((prev) => ({
                            ...prev,
                            city: detected.city,
                            favorite_zone: '',
                          }));
                        }
                      }}
                      className="aura-reg-text-link"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.78rem' }}
                    >
                      <LocateFixed size={13} />
                      <span>{detectingCity ? 'Detectando...' : 'Detectar ciudad'}</span>
                    </button>
                  </div>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">Ciudad en Venezuela</label>
                    <div className="aura-reg-input-wrap">
                      <MapPin size={16} className="aura-reg-input-icon" />
                      <select
                        value={formData.city}
                        onChange={(e) => {
                          setFormData({
                            ...formData,
                            city: e.target.value,
                            favorite_zone: '',
                          });
                          setErrorMsg(null);
                        }}
                        className="aura-reg-select aura-reg-select--icon"
                      >
                        {VENEZUELA_CITIES.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name} ({c.state})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">Zona habitual en {formData.city}</label>
                    <div className="aura-reg-input-wrap">
                      <MapPin size={16} className="aura-reg-input-icon" />
                      <select
                        value={formData.favorite_zone}
                        onChange={(e) => {
                          setFormData({ ...formData, favorite_zone: e.target.value });
                          setErrorMsg(null);
                        }}
                        className="aura-reg-select aura-reg-select--icon"
                      >
                        <option value="">Selecciona una zona</option>
                        {getZonesForCity(formData.city).map((zone) => (
                          <option key={zone} value={zone}>
                            {zone}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">Dirección o referencia</label>
                    <input
                      type="text"
                      placeholder="Ej. Av. Gran Mariscal, Edif. Sucre, Apto 3B"
                      value={formData.delivery_address}
                      onChange={(e) => {
                        setFormData({ ...formData, delivery_address: e.target.value });
                        setErrorMsg(null);
                      }}
                      className="aura-reg-input"
                    />
                  </div>

                  <div className="aura-reg-field">
                    <label className="aura-reg-label">Rubros de interés</label>
                    <div className="aura-reg-cats">
                      {AVAILABLE_CATEGORIES.map((cat) => {
                        const Icon = cat.icon;
                        const selected = formData.preferred_categories.includes(cat.id);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => toggleCategory(cat.id)}
                            className={`aura-reg-cat ${selected ? 'aura-reg-cat--active' : ''}`}
                          >
                            <Icon size={15} />
                            <span>{cat.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.6rem',
                      padding: '0.75rem 0.85rem',
                      borderRadius: 12,
                      background: '#f7f6f2',
                      border: '1px solid rgba(47, 55, 64, 0.1)',
                      fontSize: '0.78rem',
                      lineHeight: 1.5,
                      color: '#4c5662',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => {
                        setAcceptedTerms(e.target.checked);
                        setErrorMsg(null);
                      }}
                      style={{
                        marginTop: 2,
                        width: 16,
                        height: 16,
                        accentColor: '#2fa89b',
                        flexShrink: 0,
                        cursor: 'pointer',
                      }}
                    />
                    <span>
                      Declaro ser mayor de 18 años y acepto los{' '}
                      <Link
                        href="/terminos"
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: '#1b69a1', fontWeight: 700, textDecoration: 'underline' }}
                      >
                        Términos y Condiciones
                      </Link>{' '}
                      y la{' '}
                      <Link
                        href="/privacidad"
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: '#1b69a1', fontWeight: 700, textDecoration: 'underline' }}
                      >
                        Política de Privacidad
                      </Link>{' '}
                      de Aura.
                    </span>
                  </label>
                </div>
              )}

              <div className="aura-reg-nav">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={handlePrevStep}
                    className="aura-reg-btn aura-reg-btn--secondary"
                  >
                    <ArrowLeft size={14} />
                    <span>Atrás</span>
                  </button>
                ) : (
                  <Link href="/login" className="aura-reg-text-link">
                    Ya tengo cuenta
                  </Link>
                )}

                {step < 3 ? (
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="aura-reg-btn aura-reg-btn--primary"
                  >
                    <span>Siguiente</span>
                    <ArrowRight size={14} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleFinalRegister}
                    disabled={loading || !canSubmitStep3}
                    className="aura-reg-btn aura-reg-btn--primary"
                  >
                    {loading ? (
                      <>
                        <Loader2 size={15} className="aura-reg-spin" />
                        <span>Creando...</span>
                      </>
                    ) : (
                      <>
                        <span>Crear cuenta</span>
                        <ArrowRight size={14} />
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="aura-reg-merchant">
              <span>¿Tienes un comercio?</span>
              <Link href="/negocios/registro">
                <Store size={13} />
                <span>Afiliar tienda</span>
              </Link>
            </div>
          </>
        )}
      </main>

      <footer className="aura-reg-footer">
        <span>Aura · Venezuela</span>
        <span> · </span>
        <Link href="/terminos" style={{ color: 'inherit', textDecoration: 'underline' }}>
          Términos
        </Link>
        <span> · </span>
        <Link href="/privacidad" style={{ color: 'inherit', textDecoration: 'underline' }}>
          Privacidad
        </Link>
      </footer>
    </div>
  );
}
