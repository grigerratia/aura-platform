'use client';

import { useState, useEffect } from 'react';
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
} from 'lucide-react';
import { Product, Store, Reservation } from '@/types';
import { GrupoManada, MiembroManada, unirseAManada, salirDeManada } from '@/lib/manadas';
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
  const [enviando, setEnviando] = useState<boolean>(false);
  const [copiado, setCopiado] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [grupoLocal, setGrupoLocal] = useState<GrupoManada | undefined>(grupo);
  const [miembroLocal, setMiembroLocal] = useState<MiembroManada | undefined>(miembro);

  useEffect(() => {
    setGrupoLocal(grupo);
    setMiembroLocal(miembro);
    if (miembro?.units_requested) {
      setUnidades(miembro.units_requested);
    } else {
      setUnidades(1);
    }
    setErrorMsg(null);
  }, [producto?.id, grupo, miembro]);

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
  const faltantes = Math.max(0, metaUnidades - unidadesActuales);
  const porcentaje = Math.min(100, Math.round((unidadesActuales / metaUnidades) * 100));

  const precioRegular = Number(producto.regular_price_usd || producto.price || 10);
  const precioMayorista = Number(
    grupoLocal?.wholesale_price_usd || producto.wholesale_price_usd || producto.aura_price_usd || producto.price || 10
  );
  const ahorroPorUnidad = Math.max(0, precioRegular - precioMayorista);
  const totalMiPedidoUsd = Number((precioMayorista * unidades).toFixed(2));
  const totalMiPedidoVes = Math.round(totalMiPedidoUsd * (tasa || 1));

  const estaDesbloqueada = grupoLocal?.status === 'UNLOCKED' && Boolean(miembroLocal?.pin_code);
  const yaParticipa = Boolean(miembroLocal && miembroLocal.status === 'JOINED');

  const nombreTienda = tienda?.name || 'Comercio Mayorista Aura';
  const zonaTienda = tienda?.zone || tienda?.address || 'Cumaná, Sucre';
  const whatsappTienda = String(tienda?.owner_whatsapp || tienda?.whatsapp || '').replace(/\D/g, '');

  const manejarUnirse = async () => {
    if (!usuarioId) return;
    playTap();
    setEnviando(true);
    setErrorMsg(null);

    const resultado = await unirseAManada({
      producto,
      tienda,
      usuarioId,
      nombreCliente,
      telefonoCliente,
      unidades,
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

    // Si con este cupo se alcanzó la meta y se generó el PIN, sincronizar directo en Mis Pases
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
        selected_size: `${resultado.miembro.units_requested} uds al mayor`,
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
    if (!confirm('¿Deseas liberar tu cupo en esta manada?')) return;

    playTap();
    setEnviando(true);
    const ok = await salirDeManada(grupoLocal.id, usuarioId);
    setEnviando(false);

    if (ok) {
      setMiembroLocal(undefined);
      onActualizado();
      onClose();
    } else {
      setErrorMsg('No se pudo salir de la manada en este momento.');
    }
  };

  const textoInvitacion = `¡Únete a mi Manada en Aura Cumaná! Estamos comprando "${producto.name}" en ${nombreTienda} a precio mayorista ($${precioMayorista.toFixed(2)} c/u en vez de $${precioRegular.toFixed(2)}). Solo faltan ${faltantes} unidades para desbloquearlo: ${typeof window !== 'undefined' ? window.location.origin : ''}`;

  const copiarInvitacion = () => {
    playTap();
    navigator.clipboard.writeText(textoInvitacion);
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
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                <MapPin size={11} className="text-emerald-400 shrink-0" />
                <span className="truncate">{zonaTienda}</span>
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
                    Tu PIN Mayorista en Caja ({miembroLocal.units_requested} uds):
                  </span>
                  <span className="font-mono text-3xl font-black text-[#00ffb2] tracking-widest">
                    #{miembroLocal.pin_code}
                  </span>
                </div>
                <div className="text-xs text-slate-300">
                  Total en caja: <strong className="text-white">${(precioMayorista * miembroLocal.units_requested).toFixed(2)} USD</strong>{' '}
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
                    `Hola ${nombreTienda}, nuestra Manada en Aura completó la meta mayorista para "${producto.name}" (${miembroLocal.units_requested} uds). Mi PIN es #${miembroLocal.pin_code}.`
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
            /* ESTADO B: UNIRSE / VER PROGRESO REAL DE LA MANADA */
            <div className="space-y-4">
              {/* Progreso Real del Grupo */}
              <div className="bg-[#050b16] border border-violet-500/25 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-violet-300 flex items-center gap-1.5">
                    <Users size={14} />
                    {unidadesActuales === 0 ? 'Sé el primero en iniciar esta Manada' : 'Progreso de la Manada'}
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
                    ${precioMayorista.toFixed(2)} <span className="text-[10px] text-violet-300">USD/ud</span>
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
                  {/* Selector de Unidades */}
                  <div className="bg-[#050b16] border border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-bold text-white block">¿Cuántas unidades quieres?</span>
                      <span className="text-[11px] text-slate-400">
                        Total al desbloquear: <strong className="text-[#00ffb2]">${totalMiPedidoUsd.toFixed(2)} USD</strong>{' '}
                        (Bs. {totalMiPedidoVes.toLocaleString('es-VE')})
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          playTap();
                          setUnidades((u) => Math.max(1, u - 1));
                        }}
                        className="w-8 h-8 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center cursor-pointer"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="w-8 text-center font-mono text-base font-black text-white">
                        {unidades}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          playTap();
                          setUnidades((u) => Math.min(metaUnidades, u + 1));
                        }}
                        className="w-8 h-8 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center cursor-pointer"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Estado si ya está unido */}
                  {yaParticipa && (
                    <div className="p-3 rounded-2xl bg-emerald-950/30 border border-emerald-500/30 text-xs text-emerald-200 space-y-2">
                      <div className="flex items-center gap-2 font-bold text-[#00ffb2]">
                        <CheckCircle2 size={15} />
                        <span>Ya estás dentro con {miembroLocal?.units_requested} unidad(es)</span>
                      </div>
                      <p className="text-[11px] text-slate-300">
                        Comparte esta Manada por WhatsApp para completar las {faltantes} unidades restantes más rápido. Al llenarse recibirás tu PIN en <strong>Mis Pases</strong>.
                      </p>
                      <div className="flex gap-2 pt-1">
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(textoInvitacion)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 transition"
                        >
                          <Share2 size={13} />
                          <span>Invitar por WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={copiarInvitacion}
                          className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          {copiado ? <Check size={13} className="text-[#00ffb2]" /> : <Copy size={13} />}
                          <span>{copiado ? 'Copiado' : 'Copiar'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Nota de Cero Riesgo */}
                  <div className="flex items-center gap-2 text-[11px] text-slate-400 px-1">
                    <ShieldCheck size={15} className="text-violet-400 shrink-0" />
                    <span>Pagas $0 ahora. Solo pagas en caja de {nombreTienda} cuando la manada alcance las {metaUnidades} unidades.</span>
                  </div>

                  {/* Botón Principal */}
                  <button
                    type="button"
                    disabled={enviando || cargandoAuth}
                    onClick={manejarUnirse}
                    className="w-full py-3.5 px-5 rounded-2xl font-black text-xs sm:text-sm bg-gradient-to-r from-violet-600 via-indigo-500 to-cyan-500 hover:brightness-110 text-white shadow-lg shadow-violet-600/25 flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer disabled:opacity-50"
                  >
                    {enviando ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>Registrando tu cupo...</span>
                      </>
                    ) : (
                      <>
                        <Users size={16} />
                        <span>
                          {yaParticipa
                            ? `Actualizar mi cupo a ${unidades} ud(s)`
                            : unidades >= faltantes && unidadesActuales > 0
                            ? `¡Completar Manada y Desbloquear Precio!`
                            : unidades >= metaUnidades
                            ? `Llevar lote completo (${unidades} uds al mayor)`
                            : `Unirme con ${unidades} unidad(es) ($0 hoy)`}
                        </span>
                      </>
                    )}
                  </button>

                  {yaParticipa && (
                    <button
                      type="button"
                      disabled={enviando}
                      onClick={manejarSalir}
                      className="w-full py-2 text-xs text-slate-400 hover:text-rose-400 flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <LogOut size={13} />
                      <span>Liberar mi cupo y salir de esta manada</span>
                    </button>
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
