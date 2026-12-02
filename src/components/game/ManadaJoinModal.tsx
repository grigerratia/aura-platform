'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Users,
  CheckCircle2,
  Share2,
  Copy,
  Check,
  Store as StoreIcon,
  MapPin,
  Clock,
  Sparkles,
  Loader2,
  LogOut,
  UserPlus,
  LogIn,
  Minus,
  Plus,
  ShieldCheck,
  MessageCircle,
  Zap,
} from 'lucide-react';
import { Product, Store, Reservation } from '@/types';
import {
  GrupoManada,
  MiembroManada,
  unirseAManada,
  salirDeManada,
  formatearTiempoRestanteManada,
} from '@/lib/manadas';
import { supabase } from '@/lib/supabase';
import { useGameSound } from '@/hooks/useGameSound';
import { useReservations } from '@/store/useReservations';
import QRCodeView from '@/components/QRCodeView';

interface Props {
  producto: Product | null;
  tienda?: Store;
  grupo?: GrupoManada;
  miembro?: MiembroManada;
  tasa: number;
  onClose: () => void;
  onActualizado: () => void;
}

export default function ManadaJoinModal({
  producto,
  tienda,
  grupo,
  miembro,
  tasa,
  onClose,
  onActualizado,
}: Props) {
  const { playTap, playUnlockSuccess } = useGameSound();
  const { setActiveReservation } = useReservations();

  const [usuarioId, setUsuarioId] = useState<string | null>(null);
  const [nombreCliente, setNombreCliente] = useState<string>('');
  const [telefonoCliente, setTelefonoCliente] = useState<string>('');
  const [cargandoAuth, setCargandoAuth] = useState<boolean>(true);

  const [unidades, setUnidades] = useState<number>(1);
  const [varianteSeleccionada, setVarianteSeleccionada] = useState<string>('Estándar');
  const [enviando, setEnviando] = useState<boolean>(false);
  const [copiado, setCopiado] = useState<boolean>(false);
  const [confirmandoSalida, setConfirmandoSalida] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [grupoLocal, setGrupoLocal] = useState<GrupoManada | undefined>(grupo);
  const [miembroLocal, setMiembroLocal] = useState<MiembroManada | undefined>(miembro);

  // Opciones reales de tallas / variantes del producto
  const opcionesVariante = useMemo(() => {
    if (!producto) return [];
    const primeraVariante = producto.variants?.[0]?.options || [];
    if (primeraVariante.length > 0) return primeraVariante;
    if (producto.sizes && producto.sizes.length > 0) return producto.sizes;
    return [];
  }, [producto]);

  const etiquetaVariante = producto?.variants?.[0]?.label || 'Talla / Opción';

  useEffect(() => {
    setGrupoLocal(grupo);
    setMiembroLocal(miembro);
    setConfirmandoSalida(false);
    setErrorMsg(null);
    if (miembro?.units_requested) {
      setUnidades(miembro.units_requested);
    } else {
      setUnidades(1);
    }
    if (miembro?.selected_variant) {
      setVarianteSeleccionada(miembro.selected_variant);
    } else if (opcionesVariante.length > 0) {
      setVarianteSeleccionada(opcionesVariante[0]);
    } else {
      setVarianteSeleccionada('Estándar');
    }
  }, [producto?.id, grupo, miembro, opcionesVariante]);

  useEffect(() => {
    if (!producto) return;
    let activo = true;

    const cargarUsuario = async () => {
      setCargandoAuth(true);
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!activo) return;
        if (user) {
          setUsuarioId(user.id);
          const { data: perfil } = await supabase
            .from('profiles')
            .select('full_name, phone')
            .eq('id', user.id)
            .maybeSingle();

          if (!activo) return;
          setNombreCliente(
            perfil?.full_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'Cliente Aura'
          );
          setTelefonoCliente(
            perfil?.phone || user.user_metadata?.phone || localStorage.getItem('aura_customer_phone') || ''
          );
        } else {
          setUsuarioId(null);
        }
      } catch {
        setUsuarioId(null);
      } finally {
        if (activo) setCargandoAuth(false);
      }
    };

    cargarUsuario();
    return () => {
      activo = false;
    };
  }, [producto]);

  if (!producto) return null;

  const metaUnidades = Math.max(2, Number(grupoLocal?.target_units || producto.wholesale_min_units || 6));
  const unidadesActuales = Number(grupoLocal?.current_units || 0);
  const unidadesMiasActuales = miembroLocal?.status === 'JOINED' ? Number(miembroLocal.units_requested || 0) : 0;
  const unidadesDeOtros = Math.max(0, unidadesActuales - unidadesMiasActuales);
  const cupoMaximoParaMi = Math.max(1, metaUnidades - unidadesDeOtros);

  const faltantes = Math.max(0, metaUnidades - unidadesActuales);
  const porcentaje = Math.min(100, Math.round((unidadesActuales / metaUnidades) * 100));
  const tiempoRestante = formatearTiempoRestanteManada(grupoLocal?.expires_at);
  const participantes = grupoLocal?.participantes || [];

  const precioRegular = Number(producto.regular_price_usd || producto.price || 10);
  const precioMayorista = Number(
    grupoLocal?.wholesale_price_usd || producto.wholesale_price_usd || producto.aura_price_usd || producto.price || 10
  );
  const ahorroPorUnidad = Math.max(0, precioRegular - precioMayorista);
  const unidadesClamped = Math.min(unidades, cupoMaximoParaMi);
  const totalMiPedidoUsd = Number((precioMayorista * unidadesClamped).toFixed(2));
  const totalMiPedidoVes = Math.round(totalMiPedidoUsd * (tasa || 1));

  const estaDesbloqueada = grupoLocal?.status === 'UNLOCKED' && Boolean(miembroLocal?.pin_code);
  const yaParticipa = Boolean(miembroLocal && miembroLocal.status === 'JOINED');
  const completaLaMetaAhora = unidadesDeOtros + unidadesClamped >= metaUnidades;

  const nombreTienda = tienda?.name || 'Comercio Mayorista Aura';
  const zonaTienda = tienda?.zone || tienda?.address || 'Cumaná, Sucre';
  const whatsappTienda = String(tienda?.owner_whatsapp || tienda?.whatsapp || '').replace(/\D/g, '');

  const enlaceDirectoManada =
    typeof window !== 'undefined' && grupoLocal?.id
      ? `${window.location.origin}/?manada=${grupoLocal.id}`
      : typeof window !== 'undefined'
      ? window.location.origin
      : '';

  const manejarUnirse = async () => {
    if (!usuarioId) return;
    playTap();
    setEnviando(true);
    setErrorMsg(null);
    setConfirmandoSalida(false);

    const resultado = await unirseAManada({
      producto,
      tienda,
      usuarioId,
      nombreCliente,
      telefonoCliente,
      unidades: unidadesClamped,
      varianteSeleccionada,
      tasaBcv: tasa,
    });

    setEnviando(false);

    if (!resultado.exito || !resultado.grupo || !resultado.miembro) {
      setErrorMsg(resultado.error || 'No se pudo procesar tu cupo en la manada.');
      return;
    }

    setGrupoLocal(resultado.grupo);
    setMiembroLocal(resultado.miembro);
    onActualizado();

    if (resultado.grupo.status === 'UNLOCKED' && resultado.miembro.pin_code) {
      playUnlockSuccess();
      const totalFinal = Number((precioMayorista * resultado.miembro.units_requested).toFixed(2));
      const reservaNueva: Reservation = {
        id: resultado.miembro.reservation_id || `manada-${Date.now()}`,
        user_id: usuarioId,
        pin: resultado.miembro.pin_code,
        pin_code: resultado.miembro.pin_code,
        store_id: resultado.grupo.store_id,
        store_name: nombreTienda,
        store_whatsapp: whatsappTienda,
        store_address: zonaTienda,
        product_id: producto.id,
        product_name: producto.name,
        product_image: producto.imageUrl || producto.image_url,
        selected_size:
          varianteSeleccionada !== 'Estándar'
            ? `${varianteSeleccionada} • ${resultado.miembro.units_requested} uds al mayor`
            : `${resultado.miembro.units_requested} uds al mayor`,
        price_usd: totalFinal,
        total_price: totalFinal,
        unlock_fee_usd: 0,
        store_pay_balance_usd: totalFinal,
        price_ves: Math.round(totalFinal * (tasa || 1)),
        tasa,
        customer_name: nombreCliente,
        customer_phone: telefonoCliente,
        status: 'confirmed',
        payment_type: 'reserva_3h',
        aura_fee_mode: 'manadas',
        current_step: 'OPTION_A_TICKET',
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        created_at: new Date().toISOString(),
      };
      setActiveReservation(reservaNueva);
    } else {
      playUnlockSuccess();
    }
  };

  const manejarSalir = async () => {
    if (!grupoLocal || !usuarioId) return;
    playTap();
    setEnviando(true);
    const ok = await salirDeManada(grupoLocal.id, usuarioId);
    setEnviando(false);

    if (ok) {
      setMiembroLocal(undefined);
      setConfirmandoSalida(false);
      onActualizado();
      onClose();
    } else {
      setErrorMsg('No se pudo salir de la manada en este momento.');
    }
  };

  const textoInvitacion = `¡Únete a mi Manada en Aura Cumaná! Estamos sacando "${producto.name}" en ${nombreTienda} a $${precioMayorista.toFixed(2)} c/u (precio normal $${precioRegular.toFixed(2)}). Solo faltan ${faltantes} unidad(es). Entra directo aquí: ${enlaceDirectoManada}`;

  const copiarInvitacion = () => {
    playTap();
    navigator.clipboard.writeText(enlaceDirectoManada || textoInvitacion);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 select-none overflow-y-auto">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/85 backdrop-blur-md"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ type: 'spring', damping: 28, stiffness: 300 }}
          className="relative w-full max-w-lg bg-[#040913]/95 border border-violet-500/30 rounded-3xl shadow-[0_25px_60px_rgba(0,0,0,0.9)] p-5 sm:p-6 max-h-[90vh] overflow-y-auto z-10 my-auto space-y-4"
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-violet-400/60 to-transparent" />

          <button
            type="button"
            onClick={() => {
              playTap();
              onClose();
            }}
            className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white bg-slate-900/80 rounded-full transition cursor-pointer"
          >
            <X size={18} />
          </button>

          {/* Encabezado del producto */}
          <div className="flex gap-3.5 items-center pr-8">
            <div className="w-20 h-20 rounded-2xl overflow-hidden bg-slate-950 shrink-0 border border-slate-800 flex items-center justify-center">
              {producto.imageUrl || producto.image_url ? (
                <img
                  src={producto.imageUrl || producto.image_url || ''}
                  alt={producto.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-bold text-violet-400">Aura</span>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 text-xs text-violet-300 font-bold">
                <StoreIcon size={13} className="text-violet-400 shrink-0" />
                <span className="truncate">{nombreTienda}</span>
              </div>
              <h2 className="text-base sm:text-lg font-black text-white leading-tight line-clamp-2">
                {producto.name}
              </h2>
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <span className="flex items-center gap-1 truncate">
                  <MapPin size={11} className="text-emerald-400 shrink-0" />
                  <span className="truncate">{zonaTienda}</span>
                </span>
                {grupoLocal && !estaDesbloqueada && (
                  <span className="flex items-center gap-1 text-amber-300 font-mono shrink-0">
                    <Clock size={11} />
                    <span>{tiempoRestante}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* ESTADO A: MANADA DESBLOQUEADA CON PIN OFICIAL */}
          {estaDesbloqueada && miembroLocal?.pin_code ? (
            <div className="space-y-4 text-center pt-1">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 text-[#00ffb2] text-xs font-black uppercase tracking-wider border border-emerald-500/30">
                <Sparkles size={13} />
                <span>¡Meta Alcanzada! Precio Mayorista Desbloqueado</span>
              </div>

              <div className="bg-[#030812] border border-emerald-500/40 rounded-2xl p-5 space-y-3">
                <div className="flex justify-center">
                  <QRCodeView value={miembroLocal.pin_code} size={140} />
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-widest text-slate-400 block">
                    Tu PIN Mayorista en Caja ({miembroLocal.units_requested} uds
                    {miembroLocal.selected_variant && miembroLocal.selected_variant !== 'Estándar'
                      ? ` • ${miembroLocal.selected_variant}`
                      : ''}
                    ):
                  </span>
                  <span className="font-mono text-3xl font-black text-[#00ffb2] tracking-widest">
                    #{miembroLocal.pin_code}
                  </span>
                </div>
                <div className="text-xs text-slate-300">
                  Total en caja:{' '}
                  <strong className="text-white">
                    ${(precioMayorista * miembroLocal.units_requested).toFixed(2)} USD
                  </strong>{' '}
                  <span className="text-emerald-400 font-mono">
                    (Bs. {Math.round(precioMayorista * miembroLocal.units_requested * (tasa || 1)).toLocaleString('es-VE')})
                  </span>
                </div>
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-amber-300">
                  <Clock size={12} />
                  <span>Tienes 24 horas para retirar y pagar en {nombreTienda}</span>
                </div>
              </div>

              {whatsappTienda && (
                <a
                  href={`https://wa.me/${whatsappTienda.startsWith('58') ? whatsappTienda : `58${whatsappTienda}`}?text=${encodeURIComponent(
                    `Hola ${nombreTienda}, nuestra Manada en Aura completó la meta mayorista para "${producto.name}" (${miembroLocal.units_requested} uds${miembroLocal.selected_variant && miembroLocal.selected_variant !== 'Estándar' ? `, ${miembroLocal.selected_variant}` : ''}). Mi PIN es #${miembroLocal.pin_code}.`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition"
                >
                  <MessageCircle size={15} />
                  <span>Avisar a la Tienda por WhatsApp</span>
                </a>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 font-bold text-xs cursor-pointer transition"
              >
                Listo • Ver en Mis Pases
              </button>
            </div>
          ) : (
            /* ESTADO B: SALA ACTIVA DE LA MANADA (ESTILO PINDUODUO) */
            <div className="space-y-4">
              {/* Progreso Real + Participantes en la Sala */}
              <div className="bg-[#050b16] border border-violet-500/25 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-violet-300 flex items-center gap-1.5">
                    <Users size={14} />
                    {unidadesActuales === 0
                      ? 'Sé el primero en abrir esta Manada'
                      : `${participantes.length} comprador(es) en esta sala`}
                  </span>
                  <span className="font-mono font-black text-white">
                    {unidadesActuales} / {metaUnidades} uds
                  </span>
                </div>

                <div className="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-gradient-to-r from-violet-600 via-indigo-500 to-cyan-400 transition-all duration-500"
                    style={{ width: `${porcentaje}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    {faltantes === 0
                      ? '¡Meta completada!'
                      : faltantes === 1
                      ? '¡Solo falta 1 unidad para desbloquear!'
                      : `Faltan ${faltantes} unidades para precio mayorista`}
                  </span>
                  <span className="text-emerald-400 font-semibold">
                    {ahorroPorUnidad > 0 ? `Ahorras $${ahorroPorUnidad.toFixed(2)}/ud` : 'Precio Mayor'}
                  </span>
                </div>

                {/* Prueba Social: Avatares reales de los participantes */}
                {participantes.length > 0 && (
                  <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-1.5">
                    {participantes.map((p) => {
                      const esMio = usuarioId && p.user_id === usuarioId;
                      return (
                        <div
                          key={p.id}
                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[10px] border ${
                            esMio
                              ? 'bg-emerald-950/50 border-emerald-500/40 text-[#00ffb2]'
                              : 'bg-slate-900/90 border-slate-800 text-slate-300'
                          }`}
                        >
                          <span className="w-4 h-4 rounded-full bg-violet-600/40 text-violet-200 font-bold text-[9px] flex items-center justify-center">
                            {p.iniciales}
                          </span>
                          <span className="font-semibold">{esMio ? 'Tú' : p.nombreCorto}</span>
                          <span className="font-mono text-slate-400">×{p.units_requested}</span>
                        </div>
                      );
                    })}
                    {faltantes > 0 && (
                      <div className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] border border-dashed border-violet-500/40 text-violet-300">
                        <span>+{faltantes} cupo(s) libres</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Comparativa de Precio */}
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3">
                  <span className="text-[10px] uppercase text-slate-500 font-bold block">Precio al Detal</span>
                  <span className="text-base font-bold text-slate-400 line-through">
                    ${precioRegular.toFixed(2)} USD
                  </span>
                </div>
                <div className="bg-violet-950/30 border border-violet-500/40 rounded-2xl p-3">
                  <span className="text-[10px] uppercase text-violet-300 font-bold block">Precio en Manada</span>
                  <span className="text-lg font-black text-white">
                    ${precioMayorista.toFixed(2)}{' '}
                    <span className="text-[10px] text-violet-300">USD/ud</span>
                  </span>
                </div>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs">
                  {errorMsg}
                </div>
              )}

              {/* Control de Acceso */}
              {!usuarioId && !cargandoAuth ? (
                <div className="bg-[#050b16] border border-slate-800 rounded-2xl p-4 text-center space-y-3">
                  <p className="text-xs text-slate-300">
                    Inicia sesión para apartar tu cupo mayorista y recibir tu PIN automáticamente al llenarse la manada.
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <Link
                      href="/registro"
                      onClick={onClose}
                      className="bg-violet-500 hover:bg-violet-400 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-1.5 transition"
                    >
                      <UserPlus size={14} />
                      <span>Crear Cuenta</span>
                    </Link>
                    <Link
                      href="/login"
                      onClick={onClose}
                      className="bg-slate-900 hover:bg-slate-800 text-slate-200 font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-1.5 border border-slate-800 transition"
                    >
                      <LogIn size={14} />
                      <span>Iniciar Sesión</span>
                    </Link>
                  </div>
                </div>
              ) : (
                <>
                  {/* Selector de Variantes / Tallas (si el producto tiene) */}
                  {opcionesVariante.length > 0 && (
                    <div className="bg-[#050b16] border border-slate-800 rounded-2xl p-3.5 space-y-2">
                      <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider block">
                        Elige tu {etiquetaVariante}:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {opcionesVariante.map((op) => (
                          <button
                            key={op}
                            type="button"
                            onClick={() => {
                              playTap();
                              setVarianteSeleccionada(op);
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                              varianteSeleccionada === op
                                ? 'bg-violet-500 text-white shadow-sm'
                                : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800'
                            }`}
                          >
                            {op}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Selector de Unidades (limitado exactamente a los cupos libres) */}
                  <div className="bg-[#050b16] border border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-bold text-white block">
                        ¿Cuántas unidades quieres?{' '}
                        <span className="text-[10px] text-slate-400 font-normal">
                          (máx. {cupoMaximoParaMi})
                        </span>
                      </span>
                      <span className="text-[11px] text-slate-400">
                        Total al desbloquear:{' '}
                        <strong className="text-[#00ffb2]">${totalMiPedidoUsd.toFixed(2)} USD</strong>{' '}
                        (Bs. {totalMiPedidoVes.toLocaleString('es-VE')})
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={unidadesClamped <= 1}
                        onClick={() => {
                          playTap();
                          setUnidades((u) => Math.max(1, u - 1));
                        }}
                        className="w-8 h-8 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center cursor-pointer disabled:opacity-40"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="w-8 text-center font-mono text-base font-black text-white">
                        {unidadesClamped}
                      </span>
                      <button
                        type="button"
                        disabled={unidadesClamped >= cupoMaximoParaMi}
                        onClick={() => {
                          playTap();
                          setUnidades((u) => Math.min(cupoMaximoParaMi, u + 1));
                        }}
                        className="w-8 h-8 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center cursor-pointer disabled:opacity-40"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Invitación viral con enlace directo a ESTA Manada */}
                  {yaParticipa && grupoLocal?.id && (
                    <div className="p-3.5 rounded-2xl bg-emerald-950/30 border border-emerald-500/30 text-xs text-emerald-200 space-y-2.5">
                      <div className="flex items-center gap-2 font-bold text-[#00ffb2]">
                        <CheckCircle2 size={15} />
                        <span>
                          Tu cupo está asegurado ({miembroLocal?.units_requested} ud
                          {miembroLocal?.selected_variant && miembroLocal.selected_variant !== 'Estándar'
                            ? ` • ${miembroLocal.selected_variant}`
                            : ''}
                          )
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        Comparte el enlace directo de esta sala por WhatsApp. Quien entre caerá directo en tu Manada para completar las <strong>{faltantes}</strong> unidades restantes.
                      </p>
                      <div className="flex gap-2">
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(textoInvitacion)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 transition"
                        >
                          <Share2 size={13} />
                          <span>Invitar por WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={copiarInvitacion}
                          className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          {copiado ? <Check size={13} className="text-[#00ffb2]" /> : <Copy size={13} />}
                          <span>{copiado ? 'Enlace copiado' : 'Copiar link'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Nota de Protección */}
                  <div className="flex items-center gap-2 text-[11px] text-slate-400 px-1">
                    <ShieldCheck size={15} className="text-violet-400 shrink-0" />
                    <span>
                      Pagas $0 hoy. Solo pagas en {nombreTienda} cuando la sala llegue a {metaUnidades} unidades (respaldado por tu Reputación Aura).
                    </span>
                  </div>

                  {/* Botón Principal */}
                  <button
                    type="button"
                    disabled={enviando || cargandoAuth}
                    onClick={manejarUnirse}
                    className={`w-full py-3.5 px-5 rounded-2xl font-black text-xs sm:text-sm shadow-lg flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer disabled:opacity-50 ${
                      completaLaMetaAhora
                        ? 'bg-gradient-to-r from-emerald-500 via-[#00ffb2] to-teal-400 text-slate-950 shadow-emerald-500/25'
                        : 'bg-gradient-to-r from-violet-600 via-indigo-500 to-cyan-500 text-white shadow-violet-600/25 hover:brightness-110'
                    }`}
                  >
                    {enviando ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>Procesando tu cupo...</span>
                      </>
                    ) : completaLaMetaAhora ? (
                      <>
                        <Zap size={16} />
                        <span>
                          {unidadesDeOtros === 0
                            ? `Desbloquear Lote Completo (${unidadesClamped} uds al mayor)`
                            : `¡Completar Manada y Generar PIN Ahora!`}
                        </span>
                      </>
                    ) : (
                      <>
                        <Users size={16} />
                        <span>
                          {yaParticipa
                            ? `Actualizar mi cupo a ${unidadesClamped} ud(s)`
                            : `Unirme con ${unidadesClamped} unidad(es) ($0 hoy)`}
                        </span>
                      </>
                    )}
                  </button>

                  {/* Salida sin confirm() nativo del navegador */}
                  {yaParticipa && (
                    <div className="pt-0.5">
                      {!confirmandoSalida ? (
                        <button
                          type="button"
                          disabled={enviando}
                          onClick={() => {
                            playTap();
                            setConfirmandoSalida(true);
                          }}
                          className="w-full py-2 text-xs text-slate-400 hover:text-rose-400 flex items-center justify-center gap-1.5 transition cursor-pointer"
                        >
                          <LogOut size={13} />
                          <span>Liberar mi cupo y salir de esta manada</span>
                        </button>
                      ) : (
                        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-rose-950/40 border border-rose-500/35 text-xs">
                          <span className="text-rose-200 font-medium pl-1">¿Liberar tu cupo?</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmandoSalida(false)}
                              className="px-3 py-1.5 rounded-lg bg-slate-900 text-slate-300 font-semibold cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={enviando}
                              onClick={manejarSalir}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                            >
                              Sí, salir
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
