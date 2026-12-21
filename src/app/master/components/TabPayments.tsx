'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Search,
  RefreshCw,
  Copy,
  Check,
  X,
  Wallet,
  Loader2,
  Receipt,
  AlertTriangle,
} from 'lucide-react';
import { useFeedback } from '@/components/ui/FeedbackProvider';

interface OperationRow {
  id: string;
  pin: string;
  channel: 'spidi' | 'circulo' | 'free_3h';
  paymentType: string;
  productName: string;
  storeName: string;
  userId: string | null;
  customerName: string;
  customerPhone: string | null;
  totalUsd: number;
  spidiPaidUsd: number;
  auraFeeUsd: number;
  isPaid: boolean;
  isRefunded?: boolean;
  accreditationFailed?: boolean;
  accreditationError?: string | null;
  supersededIncident?: boolean;
  spidiStatus: string;
  paymentMethod: string | null;
  bankRef: string | null;
  rawStatus: string;
  statusGroup: 'completed' | 'cancelled' | 'active';
  createdAt: string;
}

export default function TabPayments({ onRefresh }: { onRefresh?: () => void }) {
  const { confirm } = useFeedback();
  const [operations, setOperations] = useState<OperationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState<'all' | 'spidi' | 'free_3h' | 'circulo'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'active' | 'cancelled'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal de reembolso a billetera (solo excepciones)
  const [refundOp, setRefundOp] = useState<OperationRow | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');

  const showFeedback = (type: 'ok' | 'err', text: string) => setFeedback({ type, text });

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 4500);
    return () => clearTimeout(t);
  }, [feedback]);

  const fetchOperations = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/master/operations', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'No se pudieron cargar las operaciones.');
      setOperations(Array.isArray(data?.operations) ? data.operations : []);
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error consultando operaciones.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOperations();
  }, [fetchOperations]);

  const summary = useMemo(() => {
    let spidiOps = 0;
    let feesCollected = 0;
    let gmvCompleted = 0;
    let free3h = 0;
    let splitAlerts = 0;

    for (const op of operations) {
      if (op.channel === 'spidi') spidiOps += 1;
      if (op.channel === 'free_3h') free3h += 1;
      if (op.isPaid && !op.isRefunded && op.auraFeeUsd > 0) feesCollected += op.auraFeeUsd;
      if (op.statusGroup === 'completed') gmvCompleted += op.totalUsd;
      if (op.accreditationFailed || op.supersededIncident) splitAlerts += 1;
    }

    return { spidiOps, feesCollected, gmvCompleted, free3h, splitAlerts };
  }, [operations]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return operations.filter((op) => {
      if (channelFilter !== 'all' && op.channel !== channelFilter) return false;
      if (statusFilter !== 'all' && op.statusGroup !== statusFilter) return false;
      if (!q) return true;
      const hay = `${op.pin} ${op.productName} ${op.storeName} ${op.customerName} ${op.customerPhone || ''} ${op.bankRef || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [operations, search, channelFilter, statusFilter]);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleCancelOperation = async (op: OperationRow) => {
    const ok = await confirm({
      title: `¿Cancelar reserva #${op.pin}?`,
      message: op.isPaid
        ? `Esta operación (${op.productName}) ya registra pago SPIDI ($${op.spidiPaidUsd.toFixed(2)} USD). Cancelar aquí NO revierte el banco automáticamente; deberás emitir un reembolso a billetera si corresponde.`
        : `Se cancelará la reserva de ${op.customerName} (${op.productName}) y se liberará cualquier saldo retenido en billetera.`,
      confirmText: 'Sí, cancelar reserva',
      cancelText: 'Volver',
      danger: true,
    });
    if (!ok) return;

    setBusyId(op.id);
    try {
      const res = await fetch('/api/master/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel_reservation', reservationId: op.id }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'No se pudo cancelar.');
      showFeedback('ok', `Reserva #${op.pin} cancelada.`);
      await fetchOperations();
      onRefresh?.();
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error cancelando reserva.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundOp || !refundOp.userId) return;
    setBusyId(refundOp.id);
    try {
      const res = await fetch('/api/master/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'refund_to_wallet',
          reservationId: refundOp.id,
          userId: refundOp.userId,
          amountUsd: Number(refundAmount),
          reason: refundReason,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'No se pudo reembolsar.');
      showFeedback(
        'ok',
        `Reembolso de $${Number(refundAmount).toFixed(2)} abonado a la billetera de ${refundOp.customerName}.`
      );
      setRefundOp(null);
      setRefundAmount('');
      setRefundReason('');
      await fetchOperations();
      onRefresh?.();
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error emitiendo reembolso.');
    } finally {
      setBusyId(null);
    }
  };

  const channelLabel = (c: OperationRow['channel']) => {
    if (c === 'spidi') return 'SPIDI';
    if (c === 'circulo') return 'Círculo';
    return 'Retiro 3h';
  };

  const statusLabel = (op: OperationRow) => {
    if (op.statusGroup === 'completed') return { text: 'Entregada', tone: 'ok' };
    if (op.statusGroup === 'cancelled') return { text: 'Cancelada', tone: 'muted' };
    if (op.isPaid) return { text: 'Pagada · Por retirar', tone: 'ok' };
    return { text: 'Activa en tienda', tone: 'warn' };
  };

  return (
    <div className="aura-master-stores">
      <div className="aura-master-pagehead">
        <div>
          <h2 className="aura-master-pagehead__title">Operaciones y SPIDI</h2>
          <p className="aura-master-pagehead__sub">
            Registro automático de reservas y pagos. Los retiros 3h se cierran en caja y los pagos SPIDI se confirman por webhook.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchOperations}
          disabled={loading}
          className="aura-master-btn"
        >
          <RefreshCw size={13} className={loading ? 'ui-spin' : ''} />
          <span>Actualizar</span>
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`aura-settings__notice aura-settings__notice--${feedback.type}`}
        >
          <span>{feedback.text}</span>
        </div>
      )}

      {/* KPIs reales */}
      <div className="aura-master-kpi-grid">
        <div className="aura-master-kpi">
          <span className="aura-master-kpi__k">Tarifas Aura cobradas</span>
          <strong className="aura-master-kpi__v">${summary.feesCollected.toFixed(2)} USD</strong>
          <span className="aura-master-kpi__sub">{summary.spidiOps} operaciones SPIDI</span>
        </div>
        <div className="aura-master-kpi">
          <span className="aura-master-kpi__k">GMV concretado</span>
          <strong className="aura-master-kpi__v">${summary.gmvCompleted.toFixed(2)} USD</strong>
          <span className="aura-master-kpi__sub">Compras entregadas en caja</span>
        </div>
        <div className="aura-master-kpi">
          <span className="aura-master-kpi__k">Retiros 3h gratis</span>
          <strong className="aura-master-kpi__v">{summary.free3h}</strong>
          <span className="aura-master-kpi__sub">Sin cobro de tarifa Aura</span>
        </div>
        <div className="aura-master-kpi">
          <span className="aura-master-kpi__k">Total en registro</span>
          <strong className="aura-master-kpi__v">{operations.length}</strong>
          <span className="aura-master-kpi__sub">
            {summary.splitAlerts > 0
              ? `${summary.splitAlerts} alerta(s) de dispersión SPIDI`
              : 'Últimas 500 operaciones'}
          </span>
        </div>
      </div>

      {/* Tabla principal */}
      <div className="aura-master-box">
        <div className="aura-master-box__head aura-master-box__head--wrap">
          <div className="aura-master-toolbar">
            <div className="aura-master-search">
              <Search size={14} />
              <input
                type="text"
                placeholder="Buscar PIN, producto, tienda, cliente o ref..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="aura-master-tabs">
              {([
                ['all', 'Todas'],
                ['spidi', 'SPIDI'],
                ['free_3h', 'Retiro 3h'],
                ['circulo', 'Circulos'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setChannelFilter(key)}
                  className={`aura-master-btn ${
                    channelFilter === key ? 'aura-master-btn--active' : ''
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="aura-master-tabs">
            {([
              ['all', 'Todos los estados'],
              ['completed', 'Entregadas'],
              ['active', 'Activas'],
              ['cancelled', 'Canceladas'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`aura-master-btn ${
                  statusFilter === key ? 'aura-master-btn--active' : ''
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <p className="aura-master-box__empty">Cargando operaciones...</p>
        ) : filtered.length === 0 ? (
          <p className="aura-master-box__empty">
            No hay operaciones que coincidan con el filtro actual.
          </p>
        ) : (
          <div className="aura-master-table-wrap">
            <table className="aura-master-table">
              <thead>
                <tr>
                  <th>PIN / Fecha</th>
                  <th>Modalidad</th>
                  <th>Producto y tienda</th>
                  <th>Comprador</th>
                  <th>Monto / Tarifa</th>
                  <th>Referencia</th>
                  <th>Estado</th>
                  <th>Soporte</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((op) => {
                  const st = statusLabel(op);
                  return (
                    <tr key={op.id}>
                      <td>
                        <strong>#{op.pin}</strong>
                        <span className="aura-master-table__sub">
                          {new Date(op.createdAt).toLocaleString('es-VE', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`aura-settings__tag ${
                            op.channel === 'spidi'
                              ? 'aura-settings__tag--ok'
                              : op.channel === 'circulo'
                              ? 'aura-settings__tag--warn'
                              : 'aura-settings__tag--muted'
                          }`}
                        >
                          {channelLabel(op.channel)}
                        </span>
                      </td>
                      <td>
                        <strong>{op.productName}</strong>
                        <span className="aura-master-table__sub">{op.storeName}</span>
                      </td>
                      <td>
                        <strong>{op.customerName}</strong>
                        <span className="aura-master-table__sub">
                          {op.customerPhone || 'Sin teléfono'}
                        </span>
                      </td>
                      <td>
                        <strong>${op.totalUsd.toFixed(2)}</strong>
                        <span className="aura-master-table__sub">
                          {op.auraFeeUsd > 0
                            ? `Tarifa Aura: $${op.auraFeeUsd.toFixed(2)}`
                            : 'Sin tarifa Aura'}
                        </span>
                      </td>
                      <td>
                        {op.bankRef ? (
                          <button
                            type="button"
                            onClick={() => handleCopy(op.id, op.bankRef!)}
                            className="aura-master-btn"
                            title="Copiar referencia"
                          >
                            {copiedId === op.id ? <Check size={11} /> : <Copy size={11} />}
                            <span>{op.bankRef.slice(0, 12)}</span>
                          </button>
                        ) : (
                          <span className="aura-master-table__sub">
                            {op.channel === 'free_3h' ? 'Pago en caja' : '—'}
                          </span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span className={`aura-settings__tag aura-settings__tag--${st.tone}`}>
                            {st.text}
                          </span>
                          {op.accreditationFailed && (
                            <span
                              className="aura-settings__tag aura-settings__tag--err"
                              title={op.accreditationError || 'SPIDI reportó fallo al acreditar al comercio'}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              <AlertTriangle size={11} />
                              Fallo Split Comercio
                            </span>
                          )}
                          {op.supersededIncident && (
                            <span
                              className="aura-settings__tag aura-settings__tag--warn"
                              title="Se recibió pago sobre una sesión SPIDI que había sido reemplazada. Auditar conciliación."
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              <AlertTriangle size={11} />
                              Sesión reemplazada
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="aura-master-cell-actions">
                          {op.userId && op.channel !== 'free_3h' && !op.isRefunded && (
                            <button
                              type="button"
                              onClick={() => {
                                setRefundOp(op);
                                setRefundAmount(
                                  (op.spidiPaidUsd > 0 ? op.spidiPaidUsd : op.auraFeeUsd || 1).toFixed(2)
                                );
                                setRefundReason('');
                              }}
                              className="aura-master-btn"
                              title="Abonar reembolso a la billetera del comprador"
                            >
                              <Wallet size={12} />
                              <span>Reembolso</span>
                            </button>
                          )}
                          {op.statusGroup === 'active' && (
                            <button
                              type="button"
                              disabled={busyId === op.id}
                              onClick={() => handleCancelOperation(op)}
                              className="aura-master-btn aura-master-btn--err"
                            >
                              {busyId === op.id ? (
                                <Loader2 size={12} className="ui-spin" />
                              ) : (
                                <X size={12} />
                              )}
                              <span>Cancelar</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de reembolso a billetera */}
      {refundOp && (
        <div className="aura-dash-modal-bg" onClick={() => setRefundOp(null)}>
          <div className="aura-dash-modal" onClick={(e) => e.stopPropagation()}>
            <div className="aura-dash-modal__head">
              <div>
                <h3 className="aura-dash-modal__title">
                  <Receipt size={15} style={{ display: 'inline', marginRight: 6 }} />
                  Reembolso a billetera · #{refundOp.pin}
                </h3>
                <p className="aura-dash-modal__sub">
                  {refundOp.customerName} · {refundOp.productName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRefundOp(null)}
                className="aura-master-btn"
              >
                <X size={14} />
              </button>
            </div>

            <form onSubmit={handleConfirmRefund} className="aura-master-modal-form">
              <div className="aura-settings__field">
                <label className="aura-settings__label">Monto a abonar (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.10"
                  required
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className="aura-dash-input"
                />
              </div>

              <div className="aura-settings__field">
                <label className="aura-settings__label">Motivo auditable</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Tienda sin stock al llegar el cliente"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="aura-dash-input"
                />
              </div>

              <div className="aura-settings__actions">
                <button
                  type="button"
                  onClick={() => setRefundOp(null)}
                  className="aura-master-btn"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyId === refundOp.id}
                  className="aura-master-btn aura-master-btn--ok"
                >
                  {busyId === refundOp.id ? <Loader2 size={13} className="ui-spin" /> : <Check size={13} />}
                  <span>Abonar a billetera</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
