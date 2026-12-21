'use client';
import { createPortal } from 'react-dom';

import { useState, useEffect, useMemo, useRef } from 'react';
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
  Lock,
  ExternalLink,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import { Product, Store, Reservation } from '@/types';
import {
  GrupoCirculo,
  MiembroCirculo,
  unirseACirculo,
  salirDeCirculo,
  formatearTiempoRestanteCirculo,
  calcularTarifaAuraCirculo,
} from '@/lib/circulos';
import { supabase } from '@/lib/supabase';
import { getAuthHeaders } from '@/lib/clientAuth';
import { buildWhatsAppUrl } from '@/lib/currency';
import { useGameSound } from '@/hooks/useGameSound';
import { useReservations } from '@/store/useReservations';
import QRCodeView from '@/components/QRCodeView';
import './CirculoJoinModal.css';

interface Props {
  producto: Product | null;
  tienda?: Store;
  grupo?: GrupoCirculo;
  miembro?: MiembroCirculo;
  tasa: number;
  onClose: () => void;
  onActualizado: () => void;
}

export default function CirculoJoinModal({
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

  const [grupoLocal, setGrupoLocal] = useState<GrupoCirculo | undefined>(grupo);
  const [miembroLocal, setMiembroLocal] = useState<MiembroCirculo | undefined>(miembro);

  // Estado de desbloqueo de tarifa Aura (SPIDI / Billetera Aura)
  const [spidiLoading, setSpidiLoading] = useState(false);
  const [spidiChecking, setSpidiChecking] = useState(false);
  const [spidiSession, setSpidiSession] = useState<{
    sessionId: string;
    paymentUrl: string;
    paymentQr?: string;
    amountUsd: number;
  } | null>(null);
  const [walletCreditUsd, setWalletCreditUsd] = useState<number>(0);
  const [useWallet, setUseWallet] = useState<boolean>(false);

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
  }, [producto?.id, grupo?.id, miembro?.id, miembro?.status, miembro?.aura_fee_status, opcionesVariante]);

  useEffect(() => {
    setSpidiSession(null);
  }, [producto?.id, grupo?.id]);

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
            .select('full_name, phone, wallet_credit_usd')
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
              ''
          );
          const creditVal = Number(perfil?.wallet_credit_usd || 0);
          setWalletCreditUsd(creditVal);
          setUseWallet(creditVal > 0);
        } else {
          setUsuarioId(null);
          setWalletCreditUsd(0);
          setUseWallet(false);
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

  const checkSpidiRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!producto || !spidiSession?.sessionId) return;
    const trigger = () => checkSpidiRef.current();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') trigger();
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'aura_last_paid_session' && e.newValue) trigger();
    };

    let broadcastChan: BroadcastChannel | null = null;
    try {
      broadcastChan = new BroadcastChannel('aura_payment_channel');
      broadcastChan.onmessage = (event) => {
        if (event?.data?.type === 'PAYMENT_COMPLETED') trigger();
      };
    } catch {}

    window.addEventListener('focus', trigger);
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibility);
    const interval = setInterval(trigger, 4000);

    return () => {
      if (broadcastChan) {
        try {
          broadcastChan.close();
        } catch {}
      }
      window.removeEventListener('focus', trigger);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(interval);
    };
  }, [producto, spidiSession?.sessionId]);

  const metaUnidades = Math.max(2, Number(grupoLocal?.target_units || producto?.wholesale_min_units || 6));
  const unidadesActuales = Number(grupoLocal?.current_units || 0);
  const unidadesMiasActuales =
    miembroLocal?.status === 'JOINED' ? Number(miembroLocal.units_requested || 0) : 0;
  const unidadesDeOtros = Math.max(0, unidadesActuales - unidadesMiasActuales);
  const cupoMaximoParaMi = Math.max(1, metaUnidades - unidadesDeOtros);

  const faltantes = Math.max(0, metaUnidades - unidadesActuales);
  const porcentaje = Math.min(100, Math.round((unidadesActuales / metaUnidades) * 100));
  const tiempoRestante = formatearTiempoRestanteCirculo(grupoLocal?.expires_at);
  const participantes = grupoLocal?.participantes || [];

  const precioRegular = Number(producto?.regular_price_usd || producto?.price || 10);
  const precioMayorista = Number(
    grupoLocal?.wholesale_price_usd ||
      producto?.wholesale_price_usd ||
      producto?.aura_price_usd ||
      producto?.price ||
      10
  );
  const ahorroPorUnidad = Math.max(0, precioRegular - precioMayorista);
  const unidadesClamped = Math.min(unidades, cupoMaximoParaMi);
  const totalMiPedidoUsd = Number((precioMayorista * unidadesClamped).toFixed(2));
  const totalMiPedidoVes = Math.round(totalMiPedidoUsd * (tasa || 1));

  const estaDesbloqueada = grupoLocal?.status === 'UNLOCKED' && Boolean(miembroLocal?.pin_code);
  const subtotalMayoristaConfirmado = Number(
    (precioMayorista * (miembroLocal?.units_requested || unidadesClamped)).toFixed(2)
  );
  const tarifaAuraUsd =
    miembroLocal?.unlock_fee_usd !== null && miembroLocal?.unlock_fee_usd !== undefined
      ? Number(miembroLocal.unlock_fee_usd)
      : calcularTarifaAuraCirculo(subtotalMayoristaConfirmado);
  const tarifaAuraVes = Math.round(tarifaAuraUsd * (tasa || 1));
  const requierePagoAura =
    estaDesbloqueada && tarifaAuraUsd > 0 && miembroLocal?.aura_fee_status !== 'paid';
  const pinLiberado = estaDesbloqueada && !requierePagoAura;
  const yaParticipa = Boolean(miembroLocal && miembroLocal.status === 'JOINED');
  const completaLaMetaAhora = unidadesDeOtros + unidadesClamped >= metaUnidades;

  const nombreTienda = tienda?.name || 'Comercio Mayorista Aura';
  const zonaTienda = tienda?.zone || tienda?.address || 'Cumaná, Sucre';
  const whatsappTienda = String(tienda?.owner_whatsapp || tienda?.whatsapp || '').replace(/\D/g, '');

  const enlaceDirectoCirculo =
    typeof window !== 'undefined' && grupoLocal?.id
      ? `${window.location.origin}/?circulo=${grupoLocal.id}`
      : typeof window !== 'undefined'
      ? window.location.origin
      : '';

  const manejarUnirse = async () => {
    if (!usuarioId || !producto) return;
    playTap();
    setEnviando(true);
    setErrorMsg(null);
    setConfirmandoSalida(false);

    const resultado = await unirseACirculo({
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
      setErrorMsg(resultado.error || 'No se pudo procesar tu cupo en el círculo.');
      return;
    }

    setGrupoLocal(resultado.grupo);
    setMiembroLocal(resultado.miembro);
    onActualizado();

    const feeResultado =
      resultado.miembro.unlock_fee_usd !== null && resultado.miembro.unlock_fee_usd !== undefined
        ? Number(resultado.miembro.unlock_fee_usd)
        : calcularTarifaAuraCirculo(Number((precioMayorista * resultado.miembro.units_requested).toFixed(2)));
    const pinYaPagado = feeResultado <= 0 || resultado.miembro.aura_fee_status === 'paid';

    if (resultado.grupo.status === 'UNLOCKED' && resultado.miembro.pin_code && pinYaPagado) {
      playUnlockSuccess();
      const totalFinal = Number((precioMayorista * resultado.miembro.units_requested).toFixed(2));
      const reservaNueva: Reservation = {
        id: resultado.miembro.reservation_id || `circulo-${Date.now()}`,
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
        aura_fee_mode: 'circulos',
        current_step: 'OPTION_A_TICKET',
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        created_at: new Date().toISOString(),
      };
      setActiveReservation(reservaNueva);
    } else {
      playUnlockSuccess();
    }
  };

  const marcarTarifaPagadaLocal = (feeUsd: number) => {
    if (!grupoLocal || !miembroLocal || !usuarioId || !producto) return;
    playUnlockSuccess();
    const actualizado: MiembroCirculo = {
      ...miembroLocal,
      aura_fee_status: 'paid',
      reservation_status: 'confirmed',
      unlock_fee_usd: feeUsd,
    };
    setMiembroLocal(actualizado);
    setSpidiSession(null);

    const totalFinal = Number((precioMayorista * miembroLocal.units_requested).toFixed(2));
    const reservaConfirmada: Reservation = {
      id: miembroLocal.reservation_id || `circulo-${Date.now()}`,
      user_id: usuarioId,
      pin: miembroLocal.pin_code || '0000',
      pin_code: miembroLocal.pin_code || '0000',
      store_id: grupoLocal.store_id,
      store_name: nombreTienda,
      store_whatsapp: whatsappTienda,
      store_address: zonaTienda,
      product_id: producto.id,
      product_name: producto.name,
      product_image: producto.imageUrl || producto.image_url,
      selected_size:
        miembroLocal.selected_variant && miembroLocal.selected_variant !== 'Estándar'
          ? `${miembroLocal.selected_variant} • ${miembroLocal.units_requested} uds al mayor`
          : `${miembroLocal.units_requested} uds al mayor`,
      price_usd: totalFinal,
      total_price: totalFinal,
      unlock_fee_usd: feeUsd,
      store_pay_balance_usd: totalFinal,
      price_ves: Math.round(totalFinal * (tasa || 1)),
      tasa,
      customer_name: nombreCliente,
      customer_phone: telefonoCliente,
      status: 'confirmed',
      payment_type: 'reserva_3h',
      aura_fee_mode: 'circulos',
      aura_fee_status: 'paid',
      current_step: 'OPTION_A_TICKET',
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      created_at: new Date().toISOString(),
    };
    setActiveReservation(reservaConfirmada);
    onActualizado();
  };

  const iniciarPagoSpidiCirculo = async () => {
    if (!miembroLocal?.pin_code || !producto || spidiLoading) return;
    playTap();
    setSpidiLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/spidi/checkout', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          reservationId: miembroLocal.reservation_id,
          pin: miembroLocal.pin_code,
          phase: 'aura_fee',
          productName: producto.name,
          useWallet,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudo abrir la pasarela de pago.');
      }
      if (data.paidWithWalletOnly) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('aura_wallet_updated'));
        }
        marcarTarifaPagadaLocal(Number(data.walletAppliedUsd || tarifaAuraUsd));
        return;
      }
      setSpidiSession({
        sessionId: data.sessionId,
        paymentUrl: data.paymentUrl,
        paymentQr: data.paymentQr,
        amountUsd: Number(data.amountUsd || tarifaAuraUsd),
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al iniciar SPIDI.');
    } finally {
      setSpidiLoading(false);
    }
  };

  const verificarEstadoSpidiCirculo = async (silent = false) => {
    if (!spidiSession?.sessionId || spidiChecking) return;
    if (!silent) setSpidiChecking(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/spidi/status?sessionId=${encodeURIComponent(spidiSession.sessionId)}`,
        { headers, cache: 'no-store' }
      );
      const data = await res.json();
      if (data?.isPaid) {
        if (useWallet && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('aura_wallet_updated'));
        }
        marcarTarifaPagadaLocal(spidiSession.amountUsd || tarifaAuraUsd);
      } else if (!silent) {
        setErrorMsg('Aún no recibimos la confirmación del pago. Intenta de nuevo en unos segundos.');
      }
    } catch {
      if (!silent) setErrorMsg('No se pudo verificar el estado del pago.');
    } finally {
      if (!silent) setSpidiChecking(false);
    }
  };

  useEffect(() => {
    checkSpidiRef.current = () => {
      if (requierePagoAura) verificarEstadoSpidiCirculo(true);
    };
  });

  const manejarSalir = async () => {
    if (!grupoLocal || !usuarioId) return;
    playTap();
    setEnviando(true);
    const ok = await salirDeCirculo(grupoLocal.id, usuarioId);
    setEnviando(false);

    if (ok) {
      setMiembroLocal(undefined);
      setConfirmandoSalida(false);
      onActualizado();
      onClose();
    } else {
      setErrorMsg('No se pudo salir del círculo en este momento.');
    }
  };

  if (!producto) return null;

  const textoInvitacion = `¡Únete a mi Círculo en Aura! "${producto.name}" en ${nombreTienda} a $${precioMayorista.toFixed(2)} c/u (normal $${precioRegular.toFixed(2)}). Faltan ${faltantes} ud(s). Entra aquí: ${enlaceDirectoCirculo}`;

  const copiarInvitacion = () => {
    playTap();
    navigator.clipboard.writeText(enlaceDirectoCirculo || textoInvitacion);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  };

  return typeof document !== 'undefined' ? createPortal((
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

          {/* ESTADO A1: CIRCULO COMPLETA — PENDIENTE TARIFA AURA 3% */}
          {requierePagoAura && miembroLocal?.pin_code ? (
            <div className="aura-mmodal-stack aura-mmodal-stack--center">
              <span className="aura-mmodal-badge aura-mmodal-badge--amber">
                <Lock size={12} />
                Meta completada · Libera tu PIN
              </span>

              {errorMsg && <div className="aura-mmodal-error">{errorMsg}</div>}

              <div className="aura-mmodal-pay">
                <div className="aura-mmodal-pay__rows">
                  <div className="aura-mmodal-pay__row">
                    <span>Tu pedido ({miembroLocal.units_requested} uds en tienda)</span>
                    <strong>${subtotalMayoristaConfirmado.toFixed(2)} USD</strong>
                  </div>
                  <div className="aura-mmodal-pay__row aura-mmodal-pay__row--fee">
                    <span>Tarifa servicio Aura (3%)</span>
                    <span className="aura-mmodal-pay__fee-val">
                      ${tarifaAuraUsd.toFixed(2)} USD · Bs. {tarifaAuraVes.toLocaleString('es-VE')}
                    </span>
                  </div>
                </div>
                <p className="aura-mmodal-pay__note">
                  La tienda recibe el 100% de su precio mayorista en caja. Paga el 3% de servicio a Aura para liberar tu QR y PIN de retiro.
                </p>

                {walletCreditUsd > 0 && !spidiSession && (
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      fontSize: '0.8rem',
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: 'rgba(16, 185, 129, 0.08)',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={useWallet}
                        disabled={spidiLoading}
                        onChange={(e) => {
                          playTap();
                          setUseWallet(e.target.checked);
                        }}
                      />
                      <Wallet size={14} />
                      <span>
                        Usar Billetera Aura (<strong>${walletCreditUsd.toFixed(2)}</strong>)
                      </span>
                    </span>
                    {useWallet && (
                      <strong style={{ color: '#059669' }}>
                        {walletCreditUsd >= tarifaAuraUsd
                          ? 'Cubre 100%'
                          : `-$${Math.min(walletCreditUsd, Math.max(0, tarifaAuraUsd - 0.5)).toFixed(2)}`}
                      </strong>
                    )}
                  </label>
                )}

                {spidiSession ? (
                  <div className="aura-mmodal-spidi-box">
                    {spidiSession.paymentQr && (
                      <img
                        src={spidiSession.paymentQr}
                        alt="QR Pago SPIDI"
                        className="aura-mmodal-spidi-qr"
                      />
                    )}
                    <a
                      href={spidiSession.paymentUrl}
                      target="_blank"
                      className="aura-mmodal-btn aura-mmodal-btn--whatsapp"
                    >
                      <ExternalLink size={15} />
                      <span>Abrir pasarela SPIDI</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => verificarEstadoSpidiCirculo(false)}
                      disabled={spidiChecking}
                      className="aura-mmodal-btn aura-mmodal-btn--secondary"
                    >
                      {spidiChecking ? (
                        <Loader2 size={14} className="aura-mmodal-spin" />
                      ) : (
                        <RefreshCw size={14} />
                      )}
                      <span>Ya pagué · Verificar</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={iniciarPagoSpidiCirculo}
                    disabled={spidiLoading}
                    className="aura-mmodal-btn aura-mmodal-btn--whatsapp"
                  >
                    {spidiLoading ? (
                      <Loader2 size={15} className="aura-mmodal-spin" />
                    ) : (
                      <Zap size={15} />
                    )}
                    <span>
                      {spidiLoading
                        ? 'Procesando pago...'
                        : useWallet && walletCreditUsd >= tarifaAuraUsd
                        ? `Desbloquear PIN con Billetera ($${tarifaAuraUsd.toFixed(2)})`
                        : `Pagar $${(
                            useWallet
                              ? Math.max(0.5, tarifaAuraUsd - Math.min(walletCreditUsd, Math.max(0, tarifaAuraUsd - 0.5)))
                              : tarifaAuraUsd
                          ).toFixed(2)} USD con SPIDI`}
                    </span>
                  </button>
                )}
              </div>
            </div>
          ) : pinLiberado && miembroLocal?.pin_code ? (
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

              {(() => {
                const waUrl = buildWhatsAppUrl(
                  whatsappTienda,
                  `Hola ${nombreTienda}, nuestro Círculo en Aura completó la meta para "${producto.name}" (${miembroLocal.units_requested} uds${
                    miembroLocal.selected_variant && miembroLocal.selected_variant !== 'Estándar'
                      ? `, ${miembroLocal.selected_variant}`
                      : ''
                  }). Mi PIN es #${miembroLocal.pin_code}.`
                );
                if (!waUrl) return null;
                return (
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="aura-mmodal-btn aura-mmodal-btn--whatsapp"
                  >
                    <MessageCircle size={15} />
                    <span>Avisar por WhatsApp</span>
                  </a>
                );
              })()}

              <button
                type="button"
                onClick={onClose}
                className="aura-mmodal-btn aura-mmodal-btn--secondary"
              >
                Listo · Ver en Reservas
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
                  <span className="aura-mmodal-prices__label">En Círculo</span>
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
                    <span>
                      Pagas $0 hoy · Al completarse {metaUnidades} uds liberas tu PIN con tarifa Aura (3%, mín. $0.50) y pagas el mayorista en {nombreTienda}.
                    </span>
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
                            : 'Completar Círculo y generar PIN'}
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
  ), document.body) : null;
}
