'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import AuraLogo from '@/components/ui/AuraLogo';
import {
  Store, Building2, MapPin, LocateFixed, CreditCard, ShieldCheck,
  CheckCircle2, ArrowRight, ArrowLeft, Loader2, Sparkles,
  Phone, Mail, Lock, User, Clock, Check, HelpCircle,
  Truck, AlertCircle, Smartphone, Banknote, BadgeCheck
} from 'lucide-react';
import { CategoryArchetype, StorePlanTier } from '@/types';
import { AURA_OFFICIAL_CATEGORIES } from '@/lib/categories';
import { getStoreCoordinates } from '@/lib/geoDistance';
import {
  DEFAULT_CITY,
  VENEZUELA_CITIES,
  detectUserCityFromBrowser,
  getZonesForCity,
} from '@/lib/venezuelaLocations';

export default function BusinessRegisterPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [loading, setLoading] = useState(false);
  const [detectingCity, setDetectingCity] = useState(false);
  const [detectedCoords, setDetectedCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successPendingConfirm, setSuccessPendingConfirm] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    // Paso 1: Identidad
    store_name: '',
    rif: '',
    category_archetype: 'RETAIL_STANDARD' as CategoryArchetype,
    category_name: 'Moda',
    category_label: 'Moda',
    subcategory: 'Calzado',
    slug: '',
    description: '',

    // Paso 2: Ubicación
    city: DEFAULT_CITY,
    zone: getZonesForCity(DEFAULT_CITY)[0],
    address: '',
    reference_point: '',
    schedule: 'Lunes a Sábado de 8:30 AM a 5:30 PM',

    // Paso 3: Métodos de Pago & Operatividad (Cashea requiere verificación posterior en Master)
    accepts_cashea: false,
    accepts_pos: true,
    accepts_pago_movil: true,
    accepts_usd_cash: true,
    accepts_zelle: false,
    has_delivery: false,
    // Pago móvil para reservas directas
    pm_bank: '0102 Banco de Venezuela',
    pm_phone: '',
    pm_id: '',

    // Paso 4: Representante, Acceso & Plan
    owner_name: '',
    owner_id_doc: '',
    owner_whatsapp: '',
    email: '',
    password: '',
    confirmPassword: '',
    plan_tier: 'VITRINA_20' as StorePlanTier,
  });

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setCurrentUser(user);
        setFormData((prev) => ({
          ...prev,
          email: user.email || prev.email,
          owner_name: user.user_metadata?.full_name || prev.owner_name,
          owner_whatsapp: user.user_metadata?.phone || prev.owner_whatsapp
        }));
      }
    });

    let active = true;
    detectUserCityFromBrowser().then((detected) => {
      if (!active || !detected?.city) return;
      const zones = getZonesForCity(detected.city);
      setDetectedCoords({ latitude: detected.latitude, longitude: detected.longitude });
      setFormData((prev) => ({
        ...prev,
        city: detected.city,
        zone: zones[0] || prev.zone,
      }));
    });
    return () => {
      active = false;
    };
  }, []);

  // Generar slug automático al tipear el nombre
  const handleStoreNameChange = (name: string) => {
    const generatedSlug = name
      .toLowerCase()
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    setFormData(prev => ({
      ...prev,
      store_name: name,
      slug: generatedSlug
    }));
  };

  const handleNextStep = () => {
    setErrorMsg(null);
    if (step === 1) {
      if (!formData.store_name.trim()) return setErrorMsg('Por favor ingresa el nombre comercial de tu tienda.');
      if (!formData.slug.trim()) return setErrorMsg('Por favor define el enlace público (slug) para tu vitrina.');
    } else if (step === 2) {
      if (!formData.address.trim()) return setErrorMsg('Por favor ingresa la dirección física de la tienda para los retiros.');
    } else if (step === 3) {
      // Validaciones opcionales de pagos
    }
    setStep((prev) => Math.min(prev + 1, 4) as any);
  };

  const handlePrevStep = () => {
    setErrorMsg(null);
    setStep((prev) => Math.max(prev - 1, 1) as any);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!formData.owner_name.trim()) return setErrorMsg('Ingresa el nombre del responsable.');
    if (!formData.owner_whatsapp.trim()) return setErrorMsg('Ingresa el número de WhatsApp comercial.');
    if (!acceptedTerms) {
      return setErrorMsg('Debes aceptar los Términos y Condiciones, el Acuerdo Comercial y la Política de Privacidad.');
    }

    if (!currentUser) {
      if (!formData.email.trim()) return setErrorMsg('Ingresa el correo electrónico.');
      if (!formData.password || formData.password.length < 6) {
        return setErrorMsg('La contraseña debe tener al menos 6 caracteres.');
      }
    }

    setLoading(true);

    try {
      // 1. Limpieza de números de teléfono y validación previa de slug único
      const cleanPhone = formData.owner_whatsapp.replace(/\D/g, '');
      const slugLimpio = formData.slug.trim().toLowerCase();

      const RESERVED_SLUGS = new Set([
        'negocios',
        'master',
        'mostrador',
        'api',
        'login',
        'registro',
        'perfil',
        'producto',
        'pago-exitoso',
        'pago-fallido',
        'admin',
        'privacidad',
        'terminos',
        'offline',
        'recuperar',
        'auth',
      ]);
      if (!slugLimpio || slugLimpio.length < 3 || RESERVED_SLUGS.has(slugLimpio)) {
        throw new Error('Ese enlace público (slug) está reservado o es demasiado corto. Elige uno distinto.');
      }

      const { data: slugExistente } = await supabase
        .from('stores')
        .select('id')
        .eq('slug', slugLimpio)
        .maybeSingle();

      if (slugExistente) {
        throw new Error('Ese enlace público (slug) ya está en uso por otra tienda. Elige uno diferente.');
      }

      // 2. Obtener o crear usuario en Supabase Auth
      let userId = '';
      let hasActiveSession = false;

      if (currentUser) {
        userId = currentUser.id;
        hasActiveSession = true;
      } else {
        if (formData.password.length < 6) {
          throw new Error('La contraseña debe tener al menos 6 caracteres.');
        }
        if (formData.password !== formData.confirmPassword) {
          throw new Error('Las contraseñas no coinciden. Verifica ambos campos.');
        }
        const emailRedirectTo =
          typeof window !== 'undefined'
            ? `${window.location.origin}/auth/callback?next=/negocios/dashboard`
            : undefined;
        const { data: authData, error: authError } = await supabase.auth.signUp({
          email: formData.email.trim(),
          password: formData.password,
          options: {
            emailRedirectTo,
            data: {
              full_name: formData.owner_name.trim(),
              phone: cleanPhone,
              role: 'owner',
              terms_accepted_at: new Date().toISOString(),
            }
          }
        });

        if (authError) {
          if (
            authError.message.toLowerCase().includes('already registered') ||
            authError.message.toLowerCase().includes('already exists') ||
            authError.message.toLowerCase().includes('registered')
          ) {
            const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
              email: formData.email.trim(),
              password: formData.password
            });
            if (signInError) {
              throw new Error(`Este correo ya está registrado. Por favor verifica tu contraseña: ${signInError.message}`);
            }
            userId = signInData.user.id;
            hasActiveSession = !!signInData.session;
          } else {
            throw authError;
          }
        } else {
          if (!authData.user) {
            throw new Error('No se pudo crear la cuenta de usuario. Por favor intenta nuevamente.');
          }
          userId = authData.user.id;
          hasActiveSession = !!authData.session;
        }
      }

      // 3. Crear la Tienda guardando ubicación, insignias y datos de Pago Móvil en sus columnas reales
      // Nota: 'Acepta Cashea' nunca se auto-asigna en registro; se solicita en Configuración tras verificar la tienda.
      const insigniasTienda: string[] = [];
      if (formData.accepts_pos) insigniasTienda.push('Punto de Venta');
      if (formData.accepts_pago_movil) insigniasTienda.push('Pago Móvil');
      if (formData.accepts_usd_cash) insigniasTienda.push('Efectivo USD');
      if (formData.has_delivery) insigniasTienda.push('Delivery Local');

      const datosPagoMovil = formData.pm_phone.trim()
        ? {
            bank: formData.pm_bank.trim(),
            phone: formData.pm_phone.replace(/\D/g, ''),
            id_doc: formData.pm_id.trim(),
          }
        : {};

      const descripcionTienda =
        formData.description.trim() ||
        `Vitrina comercial de ${formData.store_name.trim()} en ${formData.zone}, ${formData.city}.`;

      const pinMostradorInicial = String(Math.floor(1000 + Math.random() * 9000));
      const coords =
        detectedCoords ||
        getStoreCoordinates({
          city: formData.city,
          zone: formData.zone,
          name: formData.store_name,
        });

      const storePayload = {
        name: formData.store_name.trim(),
        slug: slugLimpio,
        owner_id: userId,
        owner_whatsapp: cleanPhone || null,
        description: descripcionTienda,
        category: formData.category_name,
        city: formData.city,
        zone: formData.zone,
        address: formData.address.trim(),
        reference_point: formData.reference_point.trim() || null,
        schedule: formData.schedule.trim(),
        rif: formData.rif.trim() || null,
        badges: insigniasTienda,
        pago_movil_info: datosPagoMovil,
        has_delivery: Boolean(formData.has_delivery),
        latitude: coords.latitude,
        longitude: coords.longitude,
        rating: 5.0,
        reviews_count: 0,
        plan_tier: formData.plan_tier,
        subscription_status: 'TRIAL',
        verification_status: 'DRAFT_UNVERIFIED',
        cashier_access_pin: pinMostradorInicial,
        rif_or_id_number: formData.rif.trim() || formData.owner_id_doc.trim() || null
      };

      let newStore: any = null;
      const { data: insertedStore, error: storeError } = await supabase
        .from('stores')
        .insert([storePayload])
        .select('id, name, slug')
        .single();

      if (storeError) {
        console.warn('Fallo inserción completa, reintentando con campos mínimos:', storeError);
        const minimalStorePayload = {
          name: formData.store_name.trim(),
          slug: slugLimpio,
          owner_id: userId,
          owner_whatsapp: cleanPhone || null,
          description: descripcionTienda,
          category: formData.category_name,
          city: formData.city,
          zone: formData.zone,
        };

        const retryResult = await supabase
          .from('stores')
          .insert([minimalStorePayload])
          .select('id, name, slug')
          .single();

        if (retryResult.error) {
          throw new Error('Error al registrar la tienda: ' + retryResult.error.message);
        }
        newStore = retryResult.data;
      } else {
        newStore = insertedStore;
      }

      // 4. Crear o actualizar el perfil en `profiles`
      const { error: profileError } = await supabase
        .from('profiles')
        .upsert({
          id: userId,
          role: 'owner',
          full_name: formData.owner_name.trim(),
          phone: cleanPhone,
          store_id: newStore.id,
          wallet_credit_usd: 0
        });

      if (profileError) {
        console.warn('Aviso en perfiles:', profileError);
      }

      // 5. Verificar si el usuario ya tiene sesión activa
      if (hasActiveSession) {
        router.push('/negocios/dashboard');
      } else {
        setSuccessPendingConfirm(true);
      }
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message || 'Ocurrió un error inesperado al afiliar el comercio.');
    } finally {
      setLoading(false);
    }
  };

  // Pantalla de Confirmación de Correo (si Supabase la tiene activada)
  if (successPendingConfirm) {
    return (
      <div className="aura-payres aura-light aura-breg">
        <div className="max-w-lg w-full bg-white border border-[#2f3740]/12 rounded-3xl p-8 shadow-md text-center space-y-6">
          <div className="w-16 h-16 bg-gradient-to-tr from-[#399ee6] to-[#2fa89b] rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-teal-500/20">
            <CheckCircle2 size={36} className="text-[#2f3740]" />
          </div>

          <div>
            <span className="text-[#1b7369] text-xs font-black uppercase tracking-wider">¡Registro Completado!</span>
            <h1 className="text-2xl font-black text-[#2f3740] mt-1">Tu comercio ha sido afiliado a Aura</h1>
            <p className="text-[#6c7682] text-sm mt-2">
              Se ha creado tu tienda <strong>{formData.store_name}</strong> con 15 días gratis de Vitrina Activa.
            </p>
          </div>

          <div className="bg-[#efede7] p-5 rounded-2xl border border-[#2f3740]/15 text-left text-xs space-y-2">
            <p className="font-bold text-[#a86106] flex items-center gap-1.5">
              <Mail size={16} /> Verificación de Correo en Supabase
            </p>
            <p className="text-[#4c5662] leading-relaxed">
              Si tu proyecto de Supabase tiene activa la confirmación de email, revisa la bandeja de entrada de <strong>{formData.email}</strong> para activar tu cuenta.
            </p>
            <div className="pt-2 border-t border-[#2f3740]/15 text-[11px] text-[#6c7682]">
              Si no ves el correo en 2 minutos, revisa tu carpeta de Spam o Promociones antes de iniciar sesión.
            </div>
          </div>

          <div className="space-y-3">
            <Link
              href="/negocios"
              className="w-full bg-[#399ee6] hover:bg-[#278cd4] text-[#2f3740] font-black py-4 rounded-xl flex items-center justify-center gap-2 transition"
            >
              <span>Ir a Iniciar Sesión en Aura Business</span>
              <ArrowRight size={18} />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="aura-breg aura-light justify-between">
      
      {/* HEADER DE AFILIACIÓN */}
      <header className="aura-breg-header">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 group" aria-label="Aura">
            <AuraLogo variant="horizontal" height={26} />
            <span className="text-[10px] font-bold text-[#1b7369] uppercase bg-[#e6f5f3] border border-[#2fa89b]/30 px-2 py-0.5 rounded-md">
              Business Venezuela
            </span>
          </Link>

          <div className="flex items-center gap-3 text-xs">
            <span className="text-[#6c7682] hidden sm:inline">¿Ya tienes cuenta de negocio?</span>
            <Link
              href="/negocios"
              className="font-bold text-[#1b7369] hover:text-[#1b7369] underline underline-offset-4 transition"
            >
              Iniciar Sesión
            </Link>
          </div>
        </div>
      </header>

      {/* CONTENIDO PRINCIPAL */}
      <main className="max-w-4xl mx-auto w-full px-4 py-8 md:py-12 flex-1">
        
        {/* ENCABEZADO Y PROGRESO */}
        <div className="mb-8 text-center max-w-xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#e9f4fc] border border-[#399ee6]/30 text-[#1b69a1] text-xs font-bold uppercase tracking-wider mb-3">
            <Store size={14} className="text-[#1b7369]" />
            Afiliación de Comercio Aliado
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-[#2f3740] tracking-tight">
            Pon tu tienda física en la vitrina digital de Aura
          </h1>
          <p className="text-[#6c7682] text-sm mt-2">
            Llena los datos de tu negocio en 4 simples pasos. Sin comisiones sorpresa, cobras el 100% directo en tu caja.
          </p>

          {/* INDICADOR DE PASOS */}
          <div className="flex items-center justify-center gap-2 sm:gap-3 mt-6">
            {[
              { num: 1, label: 'Identidad' },
              { num: 2, label: 'Ubicación' },
              { num: 3, label: 'Métodos de cobro' },
              { num: 4, label: 'Acceso & Plan' }
            ].map((s) => (
              <div key={s.num} className="flex items-center gap-2">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs transition ${
                    step === s.num
                      ? 'bg-[#399ee6] text-white ring-4 ring-teal-500/20'
                      : step > s.num
                      ? 'bg-[#2fa89b] text-white'
                      : 'bg-[#efede7] text-[#6c7682]'
                  }`}
                >
                  {step > s.num ? <Check size={14} /> : s.num}
                </div>
                <span className={`text-xs font-bold hidden sm:inline ${step === s.num ? 'text-white' : 'text-[#6c7682]'}`}>
                  {s.label}
                </span>
                {s.num < 4 && <div className="w-4 sm:w-8 h-[2px] bg-[#efede7]" />}
              </div>
            ))}
          </div>
        </div>

        {/* MENSAJE DE ERROR */}
        {errorMsg && (
          <div className="mb-6 p-4 bg-[#fcecee] border border-[#e06c75]/35 rounded-2xl flex items-center gap-3 text-[#a83c45] text-xs">
            <AlertCircle size={18} className="text-red-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* CONTENEDOR DEL FORMULARIO */}
        <div className="bg-white border border-[#2f3740]/12 rounded-3xl p-6 sm:p-10 shadow-md relative overflow-hidden">
          
          <form onSubmit={step === 4 ? handleSubmit : (e) => { e.preventDefault(); handleNextStep(); }}>
            
            {/* PASO 1: IDENTIDAD COMERCIAL */}
            {step === 1 && (
              <div className="space-y-6 animate-in fade-in duration-200">
                <div className="border-b border-[#2f3740]/12 pb-4">
                  <h2 className="text-xl font-black text-[#2f3740] flex items-center gap-2">
                    <Building2 className="text-[#1b7369]" size={22} />
                    Paso 1: Identidad de tu Negocio
                  </h2>
                  <p className="text-xs text-[#6c7682] mt-1">
                    Información comercial básica que verán los clientes en la vitrina de Aura.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                      Nombre Comercial de la Tienda *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej: Inversiones Calzados Cumaná"
                      value={formData.store_name}
                      onChange={(e) => handleStoreNameChange(e.target.value)}
                      className="w-full p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm outline-none focus:ring-2 focus:ring-teal-500 font-medium"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                      RIF o Documento Fiscal (Opcional)
                    </label>
                    <input
                      type="text"
                      placeholder="Ej: J-40123456-7"
                      value={formData.rif}
                      onChange={(e) => setFormData({ ...formData, rif: e.target.value })}
                      className="w-full p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm outline-none focus:ring-2 focus:ring-teal-500 font-medium"
                    />
                  </div>
                </div>

                {/* Categoría Oficial de Aura (9 Categorías Oficiales) */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                      Categoría Oficial de la Tienda *
                    </label>
                    <span className="text-[11px] text-[#1b7369] font-semibold">9 Categorías Oficiales</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {AURA_OFFICIAL_CATEGORIES.map((cat) => {
                      const IconComponent = cat.icon;
                      const isSelected = formData.category_name === cat.name;
                      return (
                        <button
                          type="button"
                          key={cat.id}
                          onClick={() => setFormData({
                            ...formData,
                            category_archetype: cat.archetype,
                            category_name: cat.name,
                            category_label: cat.name,
                            subcategory: cat.subcategories[0]
                          })}
                          className={`cursor-pointer p-3.5 rounded-2xl text-left transition flex flex-col justify-between relative group ${
                            isSelected
                              ? 'bg-gradient-to-b from-teal-500/20 to-emerald-500/10 text-[#2f3740] shadow-lg shadow-teal-500/10 ring-1 ring-teal-400/40'
                              : 'bg-[#f7f6f2] text-[#6c7682] hover:text-[#2f3740] hover:bg-white ring-1 ring-white/5'
                          }`}
                        >
                          <div className="flex items-center gap-2 mb-2">
                            <div
                              className="w-8 h-8 rounded-xl flex items-center justify-center"
                              style={{ backgroundColor: `${cat.colorHex}22`, color: cat.colorHex }}
                            >
                              <IconComponent size={16} />
                            </div>
                            <span className="font-bold text-xs text-[#2f3740]">{cat.name}</span>
                          </div>
                          <span className="text-[10px] text-[#6c7682] line-clamp-1">{cat.description}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Subcategoría dentro de la categoría seleccionada */}
                  <div className="pt-2">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-[#6c7682] block mb-1.5">
                      Subcategoría Especializada ({formData.category_name})
                    </label>
                    {(() => {
                      const activeCat = AURA_OFFICIAL_CATEGORIES.find(c => c.name === formData.category_name) || AURA_OFFICIAL_CATEGORIES[0];
                      return (
                        <div className="flex flex-wrap gap-1.5">
                          {activeCat.subcategories.map((sub) => (
                            <button
                              type="button"
                              key={sub}
                              onClick={() => setFormData({ ...formData, subcategory: sub })}
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                                formData.subcategory === sub
                                  ? 'bg-teal-500/20 text-[#1b7369] ring-1 ring-teal-400/40'
                                  : 'bg-[#f7f6f2] text-[#6c7682] hover:text-[#2f3740] ring-1 ring-white/5'
                              }`}
                            >
                              {sub}
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Slug de la Vitrina con Live Preview */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                    Enlace Público para tu Vitrina (Slug) *
                  </label>
                  <div className="flex items-center bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl px-4 py-3 text-sm">
                    <span className="text-[#6c7682] font-mono text-xs">aura.lat/</span>
                    <input
                      type="text"
                      required
                      placeholder="tu-tienda"
                      value={formData.slug}
                      onChange={(e) => setFormData({ ...formData, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
                      className="flex-1 bg-transparent border-none outline-none text-[#1b7369] font-mono text-sm font-bold ml-1"
                    />
                  </div>
                  <p className="text-[11px] text-[#6c7682]">
                    Este será el enlace directo que podrás colocar en tu biografía de Instagram o estados de WhatsApp.
                  </p>
                </div>

                {/* Breve descripción */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                    Descripción Corta de la Tienda
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Ej: Calzado deportivo, sandalias y ropa casual para damas y caballeros con la mejor atención de Cumaná."
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    className="w-full p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>
            )}

            {/* PASO 2: UBICACIÓN Y HORARIOS */}
            {step === 2 && (
              <div className="space-y-6 animate-in fade-in duration-200">
                <div className="border-b border-[#2f3740]/12 pb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-black text-[#2f3740] flex items-center gap-2">
                      <MapPin className="text-[#1b7369]" size={22} />
                      Paso 2: Ubicación Física de tu Tienda
                    </h2>
                    <p className="text-xs text-[#6c7682] mt-1">
                      Los compradores de Aura van a retirar directamente en tu local. Indícales tu ciudad y zona.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={detectingCity}
                    onClick={async () => {
                      setDetectingCity(true);
                      const detected = await detectUserCityFromBrowser();
                      setDetectingCity(false);
                      if (detected?.city) {
                        const zones = getZonesForCity(detected.city);
                        setDetectedCoords({
                          latitude: detected.latitude,
                          longitude: detected.longitude,
                        });
                        setFormData((prev) => ({
                          ...prev,
                          city: detected.city,
                          zone: zones[0] || prev.zone,
                        }));
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e6f5f3] border border-[#2fa89b]/30 text-[#1b7369] text-xs font-bold hover:bg-[#d8efec] transition"
                  >
                    <LocateFixed size={13} />
                    <span>{detectingCity ? 'Detectando...' : 'Usar mi ubicación'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Selector de Ciudad */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                      Ciudad *
                    </label>
                    <select
                      value={formData.city}
                      onChange={(e) => {
                        const nextCity = e.target.value;
                        const nextZones = getZonesForCity(nextCity);
                        setDetectedCoords(null);
                        setFormData({
                          ...formData,
                          city: nextCity,
                          zone: nextZones[0] || '',
                        });
                      }}
                      className="w-full p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm font-bold outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      {VENEZUELA_CITIES.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name} ({c.state})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Selector de Zonas */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                      Zona o Sector Comercial en {formData.city} *
                    </label>
                    <select
                      value={formData.zone}
                      onChange={(e) => setFormData({ ...formData, zone: e.target.value })}
                      className="w-full p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm font-bold outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      {getZonesForCity(formData.city).map((z) => (
                        <option key={z} value={z}>{z}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Horario de Atención */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                    Horario de Atención en Tienda *
                  </label>
                  <div className="relative">
                    <Clock size={16} className="absolute left-3.5 top-4 text-[#6c7682]" />
                    <input
                      type="text"
                      required
                      placeholder="Ej: Lunes a Sábado de 8:30 AM a 5:30 PM"
                      value={formData.schedule}
                      onChange={(e) => setFormData({ ...formData, schedule: e.target.value })}
                      className="w-full pl-10 p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm font-medium outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </div>

                {/* Dirección Exacta */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                    Dirección Exacta de la Tienda *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Calle Mariño, Edif. Colonial, Local PB-3"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="w-full p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm font-medium outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                {/* Punto de Referencia */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                    Punto de Referencia Conocido
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: Frente a la Plaza Miranda, diagonal a la farmacia principal"
                    value={formData.reference_point}
                    onChange={(e) => setFormData({ ...formData, reference_point: e.target.value })}
                    className="w-full p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm font-medium outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>
            )}

            {/* PASO 3: MÉTODOS DE PAGO & CASHEA */}
            {step === 3 && (
              <div className="space-y-6 animate-in fade-in duration-200">
                <div className="border-b border-[#2f3740]/12 pb-4">
                  <h2 className="text-xl font-black text-[#2f3740] flex items-center gap-2">
                    <CreditCard className="text-[#1b7369]" size={22} />
                    Paso 3: Métodos de Cobro y Operatividad
                  </h2>
                  <p className="text-xs text-[#6c7682] mt-1">
                    Indica cómo pueden pagarte los clientes al retirar en tu caja física.
                  </p>
                </div>

                {/* Checkboxes de Métodos */}
                <div className="space-y-3">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682] block">
                    Métodos de Pago que Aceptas en tu Tienda
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Acepta Cashea (método de pago en tienda) */}
                    <label className={`cursor-pointer p-4 rounded-2xl border flex items-center gap-3 transition ${
                      formData.accepts_cashea ? 'bg-[#fef3e2] border-amber-500 text-[#2f3740]' : 'bg-[#f7f6f2] border-[#2f3740]/12 text-[#6c7682]'
                    }`}>
                      <input
                        type="checkbox"
                        checked={formData.accepts_cashea}
                        onChange={(e) => setFormData({ ...formData, accepts_cashea: e.target.checked })}
                        className="w-5 h-5 accent-amber-500 rounded"
                      />
                      <div>
                        <span className="font-bold text-sm text-[#a86106] inline-flex items-center gap-1.5">
                          <BadgeCheck size={15} className="text-[#a86106]" />
                          <span>Acepto Cashea</span>
                        </span>
                        <span className="text-[11px] text-[#6c7682] block">Se activa tras verificar tu tienda</span>
                      </div>
                    </label>

                    {/* Punto de Venta */}
                    <label className={`cursor-pointer p-4 rounded-2xl border flex items-center gap-3 transition ${
                      formData.accepts_pos ? 'bg-[#efede7] border-teal-500 text-[#2f3740]' : 'bg-[#f7f6f2] border-[#2f3740]/12 text-[#6c7682]'
                    }`}>
                      <input
                        type="checkbox"
                        checked={formData.accepts_pos}
                        onChange={(e) => setFormData({ ...formData, accepts_pos: e.target.checked })}
                        className="w-5 h-5 accent-teal-500 rounded"
                      />
                      <div>
                        <span className="font-bold text-sm inline-flex items-center gap-1.5 text-[#2f3740]">
                          <CreditCard size={15} className="text-[#1b7369]" />
                          <span>Punto de Venta</span>
                        </span>
                        <span className="text-[11px] text-[#6c7682] block">Tarjetas de Débito y Crédito</span>
                      </div>
                    </label>

                    {/* Pago Móvil en Mostrador */}
                    <label className={`cursor-pointer p-4 rounded-2xl border flex items-center gap-3 transition ${
                      formData.accepts_pago_movil ? 'bg-[#efede7] border-teal-500 text-[#2f3740]' : 'bg-[#f7f6f2] border-[#2f3740]/12 text-[#6c7682]'
                    }`}>
                      <input
                        type="checkbox"
                        checked={formData.accepts_pago_movil}
                        onChange={(e) => setFormData({ ...formData, accepts_pago_movil: e.target.checked })}
                        className="w-5 h-5 accent-teal-500 rounded"
                      />
                      <div>
                        <span className="font-bold text-sm inline-flex items-center gap-1.5 text-[#2f3740]">
                          <Smartphone size={15} className="text-[#1b7369]" />
                          <span>Pago Móvil</span>
                        </span>
                        <span className="text-[11px] text-[#6c7682] block">Transferencias instantáneas</span>
                      </div>
                    </label>

                    {/* Efectivo Divisas */}
                    <label className={`cursor-pointer p-4 rounded-2xl border flex items-center gap-3 transition ${
                      formData.accepts_usd_cash ? 'bg-[#efede7] border-teal-500 text-[#2f3740]' : 'bg-[#f7f6f2] border-[#2f3740]/12 text-[#6c7682]'
                    }`}>
                      <input
                        type="checkbox"
                        checked={formData.accepts_usd_cash}
                        onChange={(e) => setFormData({ ...formData, accepts_usd_cash: e.target.checked })}
                        className="w-5 h-5 accent-teal-500 rounded"
                      />
                      <div>
                        <span className="font-bold text-sm inline-flex items-center gap-1.5 text-[#2f3740]">
                          <Banknote size={15} className="text-[#1b7369]" />
                          <span>Divisas en Efectivo ($ / €)</span>
                        </span>
                        <span className="text-[11px] text-[#6c7682] block">Pagos al momento del retiro</span>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Delivery */}
                <div className="bg-[#f7f6f2] p-4 rounded-2xl border border-[#2f3740]/12 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Truck size={20} className="text-[#1b7369]" />
                    <div>
                      <span className="font-bold text-sm text-[#2f3740] block">¿Ofreces Delivery propio en {formData.city}?</span>
                      <span className="text-xs text-[#6c7682]">Opcional para compradores que soliciten envío local</span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={formData.has_delivery}
                    onChange={(e) => setFormData({ ...formData, has_delivery: e.target.checked })}
                    className="w-6 h-6 accent-teal-500 rounded"
                  />
                </div>

                {/* Datos de Pago Móvil */}
                <div className="bg-[#f7f6f2] p-5 rounded-2xl border border-[#2f3740]/12 space-y-3">
                  <span className="text-xs font-black uppercase tracking-wider text-[#1b7369] block">
                    Datos de Pago Móvil del Comercio (Opcional pero Recomendado)
                  </span>
                  <p className="text-xs text-[#6c7682]">
                    Se utilizan para acelerar la activación de pagos y apartados protegidos en Aura.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      placeholder="Banco (ej: 0102 Bco Venezuela)"
                      value={formData.pm_bank}
                      onChange={(e) => setFormData({ ...formData, pm_bank: e.target.value })}
                      className="p-3 bg-white border border-[#2f3740]/12 rounded-xl text-xs text-[#2f3740] outline-none focus:ring-1 focus:ring-teal-500"
                    />
                    <input
                      type="text"
                      placeholder="Teléfono Pago Móvil"
                      value={formData.pm_phone}
                      onChange={(e) => setFormData({ ...formData, pm_phone: e.target.value })}
                      className="p-3 bg-white border border-[#2f3740]/12 rounded-xl text-xs text-[#2f3740] outline-none focus:ring-1 focus:ring-teal-500"
                    />
                    <input
                      type="text"
                      placeholder="Cédula / RIF"
                      value={formData.pm_id}
                      onChange={(e) => setFormData({ ...formData, pm_id: e.target.value })}
                      className="p-3 bg-white border border-[#2f3740]/12 rounded-xl text-xs text-[#2f3740] outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* PASO 4: DATOS DE ACCESO Y PLAN */}
            {step === 4 && (
              <div className="space-y-6 animate-in fade-in duration-200">
                <div className="border-b border-[#2f3740]/12 pb-4">
                  <h2 className="text-xl font-black text-[#2f3740] flex items-center gap-2">
                    <ShieldCheck className="text-[#1b7369]" size={22} />
                    Paso 4: Cuenta de Acceso y Plan Comercial
                  </h2>
                  <p className="text-xs text-[#6c7682] mt-1">
                    Crea tu usuario para gestionar inventario, confirmar stock y validar QRs.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Nombre del Responsable */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                      Nombre y Apellido del Encargado *
                    </label>
                    <div className="relative">
                      <User size={16} className="absolute left-3.5 top-4 text-[#6c7682]" />
                      <input
                        type="text"
                        required
                        placeholder="Ej: Carlos Silva"
                        value={formData.owner_name}
                        onChange={(e) => setFormData({ ...formData, owner_name: e.target.value })}
                        className="w-full pl-10 p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm font-medium outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>

                  {/* WhatsApp Comercial */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                      WhatsApp Comercial para Reservas *
                    </label>
                    <div className="relative">
                      <Phone size={16} className="absolute left-3.5 top-4 text-[#6c7682]" />
                      <input
                        type="tel"
                        required
                        placeholder="Ej: 04141234567 o 584141234567"
                        value={formData.owner_whatsapp}
                        onChange={(e) => setFormData({ ...formData, owner_whatsapp: e.target.value })}
                        className="w-full pl-10 p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm font-medium outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>
                </div>

                {currentUser ? (
                  <div className="p-4 bg-[#e6f5f3] border border-[#2fa89b]/35 rounded-2xl flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#1b7369] block">
                        Cuenta de Usuario Activa
                      </span>
                      <p className="text-sm font-bold text-[#2f3740] truncate">{currentUser.email}</p>
                      <p className="text-xs text-[#6c7682] mt-0.5">
                        Esta nueva vitrina se asociará automáticamente a tu usuario sin pedir contraseña adicional.
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-bold bg-teal-500/20 text-[#1b7369] border border-teal-500/30 px-3 py-1.5 rounded-xl">
                      Sesión Verificada
                    </span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Correo de Acceso */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                        Correo Electrónico de Acceso *
                      </label>
                      <div className="relative">
                        <Mail size={16} className="absolute left-3.5 top-4 text-[#6c7682]" />
                        <input
                          type="email"
                          required
                          placeholder="tu-tienda@gmail.com"
                          value={formData.email}
                          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                          className="w-full pl-10 p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm font-medium outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                    </div>

                    {/* Contraseña */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                        Contraseña de Acceso (mínimo 6 car.) *
                      </label>
                      <div className="relative">
                        <Lock size={16} className="absolute left-3.5 top-4 text-[#6c7682]" />
                        <input
                          type="password"
                          required
                          minLength={6}
                          autoComplete="new-password"
                          placeholder="••••••••"
                          value={formData.password}
                          onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                          className="w-full pl-10 p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm font-medium outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                    </div>

                    {/* Confirmar Contraseña */}
                    <div className="space-y-1.5 md:col-span-2">
                      <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682]">
                        Confirmar Contraseña *
                      </label>
                      <div className="relative">
                        <Lock size={16} className="absolute left-3.5 top-4 text-[#6c7682]" />
                        <input
                          type="password"
                          required
                          minLength={6}
                          autoComplete="new-password"
                          placeholder="Repite tu contraseña"
                          value={formData.confirmPassword}
                          onChange={(e) =>
                            setFormData({ ...formData, confirmPassword: e.target.value })
                          }
                          className="w-full pl-10 p-3.5 bg-[#f7f6f2] border border-[#2f3740]/12 rounded-xl text-[#2f3740] text-sm font-medium outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      {formData.confirmPassword && (
                        <p
                          className={`text-xs font-semibold ${
                            formData.password === formData.confirmPassword
                              ? 'text-[#1b7369]'
                              : 'text-[#a83c45]'
                          }`}
                        >
                          {formData.password === formData.confirmPassword
                            ? '✓ Las contraseñas coinciden'
                            : 'Las contraseñas no coinciden'}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* SELECTOR DE PLAN B2B */}
                <div className="space-y-3 pt-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#6c7682] block">
                    Selecciona tu Plan Inicial (Comienza con 15 días gratis)
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Plan Vitrina */}
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, plan_tier: 'VITRINA_20' })}
                      className={`cursor-pointer p-4 rounded-2xl border text-left transition flex flex-col justify-between ${
                        formData.plan_tier === 'VITRINA_20'
                          ? 'bg-[#e6f5f3] border-teal-500 text-[#2f3740] ring-2 ring-teal-500/20'
                          : 'bg-[#f7f6f2] border-[#2f3740]/12 text-[#6c7682] hover:border-[#2f3740]/15'
                      }`}
                    >
                      <div>
                        <span className="text-[10px] font-black uppercase text-[#1b7369] bg-[#e6f5f3] px-2 py-0.5 rounded-lg border border-[#2fa89b]/35 inline-block mb-1">
                          Prueba de 15 Días Gratis
                        </span>
                        <h4 className="font-black text-sm text-[#2f3740]">Plan Vitrina</h4>
                        <p className="text-xs text-[#6c7682] mt-1">Hasta 30 productos y reservas con QR.</p>
                      </div>
                      <span className="text-lg font-black text-[#1b7369] mt-3">$20<span className="text-xs text-[#6c7682] font-normal">/mes</span></span>
                    </button>

                    {/* Plan Acelerador */}
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, plan_tier: 'ACELERADOR_45' })}
                      className={`cursor-pointer p-4 rounded-2xl border text-left transition flex flex-col justify-between ${
                        formData.plan_tier === 'ACELERADOR_45'
                          ? 'bg-[#e9f4fc] border-[#399ee6]/40 text-[#2f3740] ring-2 ring-indigo-500/20'
                          : 'bg-[#f7f6f2] border-[#2f3740]/12 text-[#6c7682] hover:border-[#2f3740]/15'
                      }`}
                    >
                      <div>
                        <span className="text-[10px] font-black uppercase text-[#1b69a1] bg-[#e9f4fc] px-2 py-0.5 rounded-lg border border-[#399ee6]/40 inline-block mb-1">
                          Más Popular
                        </span>
                        <h4 className="font-black text-sm text-[#2f3740]">Acelerador</h4>
                        <p className="text-xs text-[#6c7682] mt-1">Inventario ilimitado, Remates Flash y Demanda Perdida.</p>
                      </div>
                      <span className="text-lg font-black text-[#1b69a1] mt-3">$45<span className="text-xs text-[#6c7682] font-normal">/mes</span></span>
                    </button>

                    {/* Plan Dominio */}
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, plan_tier: 'DOMINIO_80' })}
                      className={`cursor-pointer p-4 rounded-2xl border text-left transition flex flex-col justify-between ${
                        formData.plan_tier === 'DOMINIO_80'
                          ? 'bg-[#e6f5f3] border-[#2fa89b]/40 text-[#2f3740] ring-2 ring-purple-500/20'
                          : 'bg-[#f7f6f2] border-[#2f3740]/12 text-[#6c7682] hover:border-[#2f3740]/15'
                      }`}
                    >
                      <div>
                        <span className="text-[10px] font-black uppercase text-[#1b7369] bg-[#e6f5f3] px-2 py-0.5 rounded-lg border border-[#2fa89b]/40 inline-block mb-1">
                          Máximo Alcance
                        </span>
                        <h4 className="font-black text-sm text-[#2f3740]">Dominio</h4>
                        <p className="text-xs text-[#6c7682] mt-1">Multi-sucursal, prioridad y créditos Aura Ads.</p>
                      </div>
                      <span className="text-lg font-black text-[#1b7369] mt-3">$80<span className="text-xs text-[#6c7682] font-normal">/mes</span></span>
                    </button>
                  </div>
                </div>

                {/* TÉRMINOS DE OPERACIÓN Y COMISIONES */}
                <div className="p-4 rounded-2xl bg-[#f7f6f2] border border-[#2f3740]/12 space-y-2 text-xs text-[#4c5662]">
                  <p className="font-bold text-[#2f3740]">Condiciones comerciales de Aura</p>
                  <ul className="space-y-1 text-[11px] text-[#6c7682] list-disc pl-4">
                    <li>
                      <strong className="text-[#2f3740]">Compras en Círculo (Mayorista):</strong> tu tienda fija el precio al mayor y cobra el <strong className="text-[#1b7369]">100% directo en caja</strong>. Aura suma un <strong className="text-[#2f3740]">3% de tarifa de servicio</strong> (mín. $0.50 USD) asumido por cada comprador al desbloquear su PIN.
                    </li>
                    <li>
                      <strong className="text-[#2f3740]">Reservas y apartados en Explorar:</strong> se rigen por el precio publicado y los comprobantes validados en Mostrador.
                    </li>
                  </ul>
                  <label className="flex items-start gap-2.5 pt-2 cursor-pointer text-[11px] text-[#2f3740]">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => {
                        setAcceptedTerms(e.target.checked);
                        setErrorMsg(null);
                      }}
                      required
                      className="mt-0.5 w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
                    />
                    <span>
                      He leído y acepto los{' '}
                      <Link
                        href="/terminos"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#1b69a1] font-bold underline"
                      >
                        Términos y Condiciones (Acuerdo Comercial)
                      </Link>
                      , la{' '}
                      <Link
                        href="/privacidad"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#1b69a1] font-bold underline"
                      >
                        Política de Privacidad
                      </Link>{' '}
                      y el esquema de tarifa al comprador en Círculos (+3%).
                    </span>
                  </label>
                </div>
              </div>
            )}

            {/* BOTONES DE NAVEGACIÓN ENTRE PASOS */}
            <div className="mt-8 pt-6 border-t border-[#2f3740]/12 flex items-center justify-between gap-3">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={handlePrevStep}
                  className="cursor-pointer px-5 py-3 rounded-xl bg-[#efede7] hover:bg-[#e5e2da] text-[#2f3740] font-bold text-xs flex items-center gap-2 transition"
                >
                  <ArrowLeft size={16} /> Anterior
                </button>
              ) : (
                <div />
              )}

              {step < 4 ? (
                <button
                  type="button"
                  onClick={handleNextStep}
                  className="cursor-pointer px-7 py-3.5 rounded-xl bg-[#399ee6] hover:bg-[#278cd4] text-[#2f3740] font-black text-xs flex items-center gap-2 transition shadow-lg shadow-teal-500/20"
                >
                  Continuar <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={loading}
                  className="cursor-pointer px-8 py-4 rounded-xl bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-400 hover:to-emerald-400 text-white font-black text-sm flex items-center gap-2 transition shadow-xl shadow-teal-500/25 active:scale-98 disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      <span>Creando tu Vitrina...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={18} />
                      <span>Afiliar mi Comercio en Aura</span>
                    </>
                  )}
                </button>
              )}
            </div>

          </form>

        </div>

      </main>

      {/* FOOTER */}
      <footer className="border-t border-[#2f3740]/10 py-6 text-center text-xs text-slate-600">
        Aura Venezuela · Vitrinas Físicas y Reserva Inmediata ·{' '}
        <Link href="/terminos" className="underline hover:text-[#2f3740]">
          Términos
        </Link>{' '}
        ·{' '}
        <Link href="/privacidad" className="underline hover:text-[#2f3740]">
          Privacidad
        </Link>
      </footer>

    </div>
  );
}

