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
import './ManadaJoinModal.css';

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

  const opcionesVariante = useMemo(() => {
    if (!producto) return [];
    const primeraVariante = producto.variants?.[0]?.options || [];
    if (primeraVariante.length > 0) return primeraVariante;
    if (producto.sizes && producto.sizes.length > 0) return producto.sizes;
    return [];
  }, [producto]);

  const etiquetaVariante = producto?.variants?.[0]?.label || 'Opción';

  useEffect(() => {
    setGrupoLocal(grupo);
    setMiembroLocal(miembro);
    setConfirmandoSalida(false);
    setErrorMsg(null);
    setUnidades(miembro?.units_requested || 1);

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
        const {
          data: { user },
        } = await supabase.auth.getUser();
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
            perfil?.full_name ||
              user.user_metadata?.full_name ||
              user.email?.split('@')[0] ||
              'Cliente Aura'
          );
          setTelefonoCliente(
            perfil?.phone ||
              user.user_metadata?.phone ||
              localStorage.getItem('aura_customer_phone') ||
              ''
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
  const unidadesMiasActuales =
    miembroLocal?.status === 'JOINED' ? Number(miembroLocal.units_requested || 0) : 0;
  const unidadesDeOtros = Math.max(0, unidadesActuales - unidadesMiasActuales);
  const cupoMaximoParaMi = Math.max(1, metaUnidades - unidadesDeOtros);

  const faltantes = Math.max(0, metaUnidades - unidadesActuales);
  const porcentaje = Math.min(100, Math.round((unidadesActuales / metaUnidades) * 100));
  const tiempoRestante = formatearTiempoRestanteManada(grupoLocal?.expires_at);
  const participantes = grupoLocal?.participantes || [];

  const precioRegular = Number(producto.regular_price_usd || producto.price || 10);
  const precioMayorista = Number(
    grupoLocal?.wholesale_price_usd ||
      producto.wholesale_price_usd ||
      producto.aura_price_usd ||
      producto.price ||
      10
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

  const textoInvitacion = `¡Únete a mi Manada en Aura Cumaná! "${producto.name}" en ${nombreTienda} a $${precioMayorista.toFixed(2)} c/u (normal $${precioRegular.toFixed(2)}). Faltan ${faltantes} ud(s). Entra aquí: ${enlaceDirectoManada}`;

  const copiarInvitacion = () => {
    playTap();
    navigator.clipboard.writeText(enlaceDirectoManada || textoInvitacion);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  };

  return (
    <AnimatePresence>
      <div className="aura-mmodal-wrap">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="aura-mmodal-backdrop"
        />

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ type: 'spring', damping: 28, stiffness: 320 }}
          className="aura-mmodal"
        >
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => {
              playTap();
              onClose();
            }}
            className="aura-mmodal__close"
          >
            <X size={16} />
          </button>

          {/* Encabezado del producto */}
          <div className="aura-mmodal-product">
            <div className="aura-mmodal-product__media">
              {producto.imageUrl || producto.image_url ? (
                <img
                  src={producto.imageUrl || producto.image_url || ''}
                  alt={producto.name}
                  className="aura-mmodal-product__img"
                />
              ) : (
                <span className="aura-mmodal-product__placeholder">Aura</span>
              )}
            </div>

            <div className="aura-mmodal-product__info">
              <div className="aura-mmodal-product__store">
                <StoreIcon size={13} className="aura-mmodal-icon--violet" />
                <span>{nombreTienda}</span>
              </div>
              <h2 className="aura-mmodal-product__title">{producto.name}</h2>
              <div className="aura-mmodal-product__meta">
                <span className="aura-mmodal-product__meta-item">
                  <MapPin size={11} className="aura-mmodal-icon--emerald" />
                  <span>{zonaTienda}</span>
                </span>
                {grupoLocal && !estaDesbloqueada && (
                  <span className="aura-mmodal-product__meta-item aura-mmodal-product__meta-item--time">
                    <Clock size={11} />
                    <span>{tiempoRestante}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* ESTADO A: MANADA DESBLOQUEADA */}
          {estaDesbloqueada && miembroLocal?.pin_code ? (
            <div className="aura-mmodal-stack aura-mmodal-stack--center">
              <span className="aura-mmodal-badge">
                <Sparkles size={12} />
                Precio mayorista desbloqueado
              </span>

              <div className="aura-mmodal-qr">
                <QRCodeView value={miembroLocal.pin_code} size={136} />
                <div>
                  <span className="aura-mmodal-qr__pin-label">
                    PIN mayorista ({miembroLocal.units_requested} ud
                    {miembroLocal.selected_variant && miembroLocal.selected_variant !== 'Estándar'
                      ? ` · ${miembroLocal.selected_variant}`
                      : ''}
                    )
                  </span>
                  <span className="aura-mmodal-qr__pin">#{miembroLocal.pin_code}</span>
                </div>
                <div className="aura-mmodal-qr__total">
                  Total en caja:{' '}
                  <strong>${(precioMayorista * miembroLocal.units_requested).toFixed(2)} USD</strong>{' '}
                  <span className="aura-mmodal-qr__ves">
                    (Bs.{' '}
                    {Math.round(
                      precioMayorista * miembroLocal.units_requested * (tasa || 1)
                    ).toLocaleString('es-VE')}
                    )
                  </span>
                </div>
                <div className="aura-mmodal-qr__expiry">
                  <Clock size={12} />
                  <span>Válido 24h en {nombreTienda}</span>
                </div>
              </div>

              {whatsappTienda && (
                <a
                  href={`https://wa.me/${
                    whatsappTienda.startsWith('58') ? whatsappTienda : `58${whatsappTienda}`
                  }?text=${encodeURIComponent(
                    `Hola ${nombreTienda}, nuestra Manada en Aura completó la meta para "${producto.name}" (${miembroLocal.units_requested} uds${
                      miembroLocal.selected_variant && miembroLocal.selected_variant !== 'Estándar'
                        ? `, ${miembroLocal.selected_variant}`
                        : ''
                    }). Mi PIN es #${miembroLocal.pin_code}.`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="aura-mmodal-btn aura-mmodal-btn--whatsapp"
                >
                  <MessageCircle size={15} />
                  <span>Avisar por WhatsApp</span>
                </a>
              )}

              <button
                type="button"
                onClick={onClose}
                className="aura-mmodal-btn aura-mmodal-btn--secondary"
              >
                Listo · Ver en Mis Pases
              </button>
            </div>
          ) : (
            /* ESTADO B: SALA ACTIVA */
            <div className="aura-mmodal-stack">
              {/* Progreso + Participantes */}
              <div className="aura-mmodal-progress-card">
                <div className="aura-mmodal-progress-card__head">
                  <span className="aura-mmodal-progress-card__title">
                    <Users size={14} />
                    {unidadesActuales === 0
                      ? 'Sala nueva'
                      : `${participantes.length} en esta sala`}
                  </span>
                  <span className="aura-mmodal-progress-card__count">
                    {unidadesActuales} / {metaUnidades} uds
                  </span>
                </div>

                <div className="aura-mmodal-progress-card__bar">
                  <div
                    className="aura-mmodal-progress-card__fill"
                    style={{ width: `${porcentaje}%` }}
                  />
                </div>

                <div className="aura-mmodal-progress-card__foot">
                  <span>
                    {faltantes === 0
                      ? 'Meta completada'
                      : faltantes === 1
                      ? 'Falta 1 unidad'
                      : `Faltan ${faltantes} unidades`}
                  </span>
                  <span className="aura-mmodal-progress-card__save">
                    {ahorroPorUnidad > 0 ? `Ahorras $${ahorroPorUnidad.toFixed(2)}/ud` : 'Al mayor'}
                  </span>
                </div>

                {participantes.length > 0 && (
                  <div className="aura-mmodal-progress-card__members">
                    {participantes.map((p) => {
                      const esMio = Boolean(usuarioId && p.user_id === usuarioId);
                      return (
                        <span
                          key={p.id}
                          className={`aura-mmodal-member ${esMio ? 'aura-mmodal-member--me' : ''}`}
                        >
                          <span className="aura-mmodal-member__avatar">{p.iniciales}</span>
                          <span>{esMio ? 'Tú' : p.nombreCorto}</span>
                          <span className="aura-mmodal-member__qty">×{p.units_requested}</span>
                        </span>
                      );
                    })}
                    {faltantes > 0 && (
                      <span className="aura-mmodal-slots">+{faltantes} libre(s)</span>
                    )}
                  </div>
                )}
              </div>

              {/* Comparativa de precios */}
              <div className="aura-mmodal-prices">
                <div className="aura-mmodal-prices__box">
                  <span className="aura-mmodal-prices__label">Detal</span>
                  <span className="aura-mmodal-prices__old">${precioRegular.toFixed(2)} USD</span>
                </div>
                <div className="aura-mmodal-prices__box aura-mmodal-prices__box--violet">
                  <span className="aura-mmodal-prices__label">En Manada</span>
                  <span className="aura-mmodal-prices__val">
                    ${precioMayorista.toFixed(2)}{' '}
                    <span className="aura-mmodal-prices__unit">/ud</span>
                  </span>
                </div>
              </div>

              {errorMsg && <div className="aura-mmodal-error">{errorMsg}</div>}

              {!usuarioId && !cargandoAuth ? (
                <div className="aura-mmodal-auth">
                  <p className="aura-mmodal-auth__text">
                    Inicia sesión para apartar tu cupo y recibir tu PIN al llenarse la sala.
                  </p>
                  <div className="aura-mmodal-auth__actions">
                    <Link
                      href="/registro"
                      onClick={onClose}
                      className="aura-mmodal-btn aura-mmodal-btn--violet aura-mmodal-btn--sm"
                    >
                      <UserPlus size={14} />
                      <span>Crear cuenta</span>
                    </Link>
                    <Link
                      href="/login"
                      onClick={onClose}
                      className="aura-mmodal-btn aura-mmodal-btn--secondary aura-mmodal-btn--sm"
                    >
                      <LogIn size={14} />
                      <span>Entrar</span>
                    </Link>
                  </div>
                </div>
              ) : (
                <>
                  {opcionesVariante.length > 0 && (
                    <div className="aura-mmodal-section">
                      <span className="aura-mmodal-section__label">{etiquetaVariante}</span>
                      <div className="aura-mmodal-pills">
                        {opcionesVariante.map((op) => (
                          <button
                            key={op}
                            type="button"
                            onClick={() => {
                              playTap();
                              setVarianteSeleccionada(op);
                            }}
                            className={`aura-mmodal-pill ${
                              varianteSeleccionada === op ? 'aura-mmodal-pill--active' : ''
                            }`}
                          >
                            {op}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Cantidad */}
                  <div className="aura-mmodal-qty">
                    <div className="aura-mmodal-qty__info">
                      <span className="aura-mmodal-qty__title">
                        Unidades <span className="aura-mmodal-qty__max">(máx. {cupoMaximoParaMi})</span>
                      </span>
                      <span className="aura-mmodal-qty__sub">
                        Total: <strong>${totalMiPedidoUsd.toFixed(2)} USD</strong> (Bs.{' '}
                        {totalMiPedidoVes.toLocaleString('es-VE')})
                      </span>
                    </div>

                    <div className="aura-mmodal-qty__controls">
                      <button
                        type="button"
                        aria-label="Restar unidad"
                        disabled={unidadesClamped <= 1}
                        onClick={() => {
                          playTap();
                          setUnidades((u) => Math.max(1, u - 1));
                        }}
                        className="aura-mmodal-qty__step-btn"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="aura-mmodal-qty__num">{unidadesClamped}</span>
                      <button
                        type="button"
                        aria-label="Sumar unidad"
                        disabled={unidadesClamped >= cupoMaximoParaMi}
                        onClick={() => {
                          playTap();
                          setUnidades((u) => Math.min(cupoMaximoParaMi, u + 1));
                        }}
                        className="aura-mmodal-qty__step-btn"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Invitar por enlace directo */}
                  {yaParticipa && grupoLocal?.id && (
                    <div className="aura-mmodal-share">
                      <span className="aura-mmodal-share__head">
                        <CheckCircle2 size={14} />
                        Cupo asegurado ({miembroLocal?.units_requested} ud
                        {miembroLocal?.selected_variant &&
                        miembroLocal.selected_variant !== 'Estándar'
                          ? ` · ${miembroLocal.selected_variant}`
                          : ''}
                        )
                      </span>
                      <p className="aura-mmodal-share__text">
                        Invita a tus contactos para completar las {faltantes} unidad(es) restantes.
                      </p>
                      <div className="aura-mmodal-share__actions">
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(textoInvitacion)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="aura-mmodal-btn aura-mmodal-btn--whatsapp aura-mmodal-btn--sm"
                        >
                          <Share2 size={13} />
                          <span>WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={copiarInvitacion}
                          className="aura-mmodal-btn aura-mmodal-btn--secondary aura-mmodal-btn--sm aura-mmodal-btn--auto"
                        >
                          {copiado ? (
                            <Check size={13} className="aura-mmodal-icon--emerald" />
                          ) : (
                            <Copy size={13} />
                          )}
                          <span>{copiado ? 'Copiado' : 'Link'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="aura-mmodal-note">
                    <ShieldCheck size={14} className="aura-mmodal-icon--violet" />
                    <span>Pagas $0 hoy · Liquidación en {nombreTienda} al completar {metaUnidades} uds.</span>
                  </div>

                  <button
                    type="button"
                    disabled={enviando || cargandoAuth}
                    onClick={manejarUnirse}
                    className={`aura-mmodal-btn ${
                      completaLaMetaAhora ? 'aura-mmodal-btn--emerald' : 'aura-mmodal-btn--violet'
                    }`}
                  >
                    {enviando ? (
                      <>
                        <Loader2 size={15} className="aura-mmodal-spin" />
                        <span>Procesando...</span>
                      </>
                    ) : completaLaMetaAhora ? (
                      <>
                        <Zap size={15} />
                        <span>
                          {unidadesDeOtros === 0
                            ? `Desbloquear lote (${unidadesClamped} uds)`
                            : 'Completar Manada y generar PIN'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Users size={15} />
                        <span>
                          {yaParticipa
                            ? `Actualizar cupo (${unidadesClamped} ud)`
                            : `Unirme con ${unidadesClamped} ud ($0 hoy)`}
                        </span>
                      </>
                    )}
                  </button>

                  {yaParticipa && (
                    !confirmandoSalida ? (
                      <button
                        type="button"
                        disabled={enviando}
                        onClick={() => {
                          playTap();
                          setConfirmandoSalida(true);
                        }}
                        className="aura-mmodal-btn aura-mmodal-btn--ghost"
                      >
                        <LogOut size={13} />
                        <span>Liberar mi cupo</span>
                      </button>
                    ) : (
                      <div className="aura-mmodal-leave-confirm">
                        <span className="aura-mmodal-leave-confirm__text">¿Liberar tu cupo?</span>
                        <div className="aura-mmodal-leave-confirm__btns">
                          <button
                            type="button"
                            onClick={() => setConfirmandoSalida(false)}
                            className="aura-mmodal-btn aura-mmodal-btn--secondary aura-mmodal-btn--sm aura-mmodal-btn--auto"
                          >
                            No
                          </button>
                          <button
                            type="button"
                            disabled={enviando}
                            onClick={manejarSalir}
                            className="aura-mmodal-btn aura-mmodal-btn--danger aura-mmodal-btn--sm aura-mmodal-btn--auto"
                          >
                            Sí, salir
                          </button>
                        </div>
                      </div>
                    )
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
