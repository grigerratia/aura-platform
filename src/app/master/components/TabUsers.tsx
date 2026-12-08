'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Search,
  RefreshCw,
  Lock,
  Unlock,
  SlidersHorizontal,
  X,
  Check,
  Loader2,
  Store as StoreIcon,
} from 'lucide-react';
import { resolveAuraLevel } from '@/lib/auraPoints';

interface MasterUserRow {
  id: string;
  full_name: string;
  id_doc: string | null;
  phone: string | null;
  role: 'buyer' | 'merchant';
  owned_stores: string[];
  trust_score: number;
  wallet_credit_usd: number;
  is_blocked: boolean;
  block_reason: string | null;
  blocked_at: string | null;
  created_at: string | null;
  total_orders: number;
  completed_orders: number;
  no_show_count: number;
}

const SUSPEND_REASONS = [
  'Inasistencia reiterada a reservas confirmadas (no-show)',
  'Uso indebido del Megáfono o spam hacia comercios',
  'Sospecha de fraude o suplantación de identidad',
  'Comportamiento abusivo reportado por comercios',
  'Solicitud de cierre temporal por parte del usuario',
];

export default function TabUsers({
  onRefresh,
}: {
  profilesList?: any[];
  onRefresh?: () => void;
}) {
  const [users, setUsers] = useState<MasterUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'blocked'>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'buyer' | 'merchant'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal de suspensión
  const [suspendTarget, setSuspendTarget] = useState<MasterUserRow | null>(null);
  const [presetReason, setPresetReason] = useState(SUSPEND_REASONS[0]);
  const [customReason, setCustomReason] = useState('');

  // Modal de soporte (billetera / puntos)
  const [adjustTarget, setAdjustTarget] = useState<MasterUserRow | null>(null);
  const [adjustKind, setAdjustKind] = useState<'wallet' | 'points'>('wallet');
  const [adjustValue, setAdjustValue] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const showFeedback = (type: 'ok' | 'err', text: string) => setFeedback({ type, text });

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 4500);
    return () => clearTimeout(t);
  }, [feedback]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/master/users', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'No se pudieron cargar los usuarios.');
      setUsers(Array.isArray(data?.users) ? data.users : []);
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error consultando usuarios.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const counts = useMemo(() => {
    let active = 0;
    let blocked = 0;
    let merchants = 0;
    for (const u of users) {
      if (u.is_blocked) blocked += 1;
      else active += 1;
      if (u.role === 'merchant') merchants += 1;
    }
    return { total: users.length, active, blocked, merchants, buyers: users.length - merchants };
  }, [users]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === 'active' && u.is_blocked) return false;
      if (statusFilter === 'blocked' && !u.is_blocked) return false;
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      const hay = `${u.full_name} ${u.id_doc || ''} ${u.phone || ''} ${u.owned_stores.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [users, search, statusFilter, roleFilter]);

  const handleConfirmSuspend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suspendTarget) return;
    setBusyId(suspendTarget.id);
    try {
      const reason = customReason.trim() || presetReason;
      const res = await fetch('/api/master/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set_block',
          userId: suspendTarget.id,
          block: true,
          reason,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'No se pudo suspender.');
      showFeedback('ok', `Cuenta de ${suspendTarget.full_name} suspendida.`);
      setSuspendTarget(null);
      setCustomReason('');
      await loadUsers();
      onRefresh?.();
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error suspendiendo cuenta.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReactivate = async (u: MasterUserRow) => {
    setBusyId(u.id);
    try {
      const res = await fetch('/api/master/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set_block',
          userId: u.id,
          block: false,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'No se pudo reactivar.');
      showFeedback('ok', `Cuenta de ${u.full_name} reactivada.`);
      await loadUsers();
      onRefresh?.();
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error reactivando cuenta.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setBusyId(adjustTarget.id);
    try {
      const payload =
        adjustKind === 'wallet'
          ? {
              action: 'adjust_wallet',
              userId: adjustTarget.id,
              deltaUsd: Number(adjustValue),
              reason: adjustReason,
            }
          : {
              action: 'adjust_points',
              userId: adjustTarget.id,
              deltaPoints: Math.trunc(Number(adjustValue)),
              reason: adjustReason,
            };

      const res = await fetch('/api/master/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'No se pudo aplicar el ajuste.');

      showFeedback(
        'ok',
        adjustKind === 'wallet'
          ? `Billetera de ${adjustTarget.full_name} actualizada a $${Number(data.wallet_credit_usd).toFixed(2)} USD.`
          : `Puntos de ${adjustTarget.full_name} actualizados a ${data.trust_score} pts.`
      );
      setAdjustTarget(null);
      setAdjustValue('');
      setAdjustReason('');
      await loadUsers();
      onRefresh?.();
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error aplicando ajuste.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="aura-master-stores">
      <div className="aura-master-pagehead">
        <div>
          <h2 className="aura-master-pagehead__title">Usuarios y soporte</h2>
          <p className="aura-master-pagehead__sub">
            {counts.buyers} compradores · {counts.merchants} comercios · {counts.blocked} suspendidos.
          </p>
        </div>
        <button
          type="button"
          onClick={loadUsers}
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

      <div className="aura-master-box">
        <div className="aura-master-box__head aura-master-box__head--wrap">
          <div className="aura-master-toolbar">
            <div className="aura-master-search">
              <Search size={14} />
              <input
                type="text"
                placeholder="Buscar nombre, teléfono, cédula o tienda..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="aura-master-tabs">
              {([
                ['all', `Todos (${counts.total})`],
                ['buyer', `Compradores (${counts.buyers})`],
                ['merchant', `Comercios (${counts.merchants})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRoleFilter(key)}
                  className={`aura-master-btn ${
                    roleFilter === key ? 'aura-master-btn--active' : ''
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="aura-master-tabs">
            {([
              ['all', 'Todos'],
              ['active', `Activos (${counts.active})`],
              ['blocked', `Suspendidos (${counts.blocked})`],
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
          <p className="aura-master-box__empty">Cargando usuarios...</p>
        ) : filtered.length === 0 ? (
          <p className="aura-master-box__empty">No hay usuarios con ese criterio.</p>
        ) : (
          <div className="aura-master-table-wrap">
            <table className="aura-master-table">
              <thead>
                <tr>
                  <th>Usuario</th>
                  <th>Rol</th>
                  <th>Contacto</th>
                  <th>Nivel / Puntos</th>
                  <th>Actividad</th>
                  <th>Billetera</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => {
                  const lvl = resolveAuraLevel(u.trust_score);
                  return (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.full_name}</strong>
                        <span className="aura-master-table__sub">
                          {u.id_doc ? `C.I. ${u.id_doc}` : `ID ${u.id.slice(0, 8)}`}
                        </span>
                      </td>
                      <td>
                        {u.role === 'merchant' ? (
                          <span className="aura-settings__tag aura-settings__tag--ok">
                            <StoreIcon size={11} />
                            {u.owned_stores[0] || 'Comercio'}
                          </span>
                        ) : (
                          <span className="aura-settings__tag aura-settings__tag--muted">
                            Comprador
                          </span>
                        )}
                      </td>
                      <td>{u.phone || '—'}</td>
                      <td>
                        <span
                          className={`aura-settings__tag ${
                            lvl.points >= 100
                              ? 'aura-settings__tag--ok'
                              : 'aura-settings__tag--muted'
                          }`}
                        >
                          {lvl.name} · {lvl.points} pts
                        </span>
                      </td>
                      <td>
                        <strong>{u.completed_orders} compras</strong>
                        <span className="aura-master-table__sub">
                          {u.total_orders} reservas
                          {u.no_show_count > 0 ? ` · ${u.no_show_count} no-show` : ''}
                        </span>
                      </td>
                      <td>
                        <strong>${u.wallet_credit_usd.toFixed(2)}</strong>
                      </td>
                      <td>
                        {u.is_blocked ? (
                          <div>
                            <span className="aura-settings__tag aura-settings__tag--err">
                              Suspendido
                            </span>
                            {u.block_reason && (
                              <span className="aura-master-table__sub" title={u.block_reason}>
                                {u.block_reason.slice(0, 34)}
                                {u.block_reason.length > 34 ? '…' : ''}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="aura-settings__tag aura-settings__tag--ok">
                            Activo
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="aura-master-cell-actions">
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustTarget(u);
                              setAdjustKind('wallet');
                              setAdjustValue('');
                              setAdjustReason('');
                            }}
                            className="aura-master-btn"
                            title="Ajustar saldo de billetera o puntos Aura"
                          >
                            <SlidersHorizontal size={12} />
                            <span>Ajustar</span>
                          </button>

                          {u.is_blocked ? (
                            <button
                              type="button"
                              disabled={busyId === u.id}
                              onClick={() => handleReactivate(u)}
                              className="aura-master-btn aura-master-btn--ok"
                            >
                              {busyId === u.id ? (
                                <Loader2 size={12} className="ui-spin" />
                              ) : (
                                <Unlock size={12} />
                              )}
                              <span>Reactivar</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setSuspendTarget(u);
                                setPresetReason(SUSPEND_REASONS[0]);
                                setCustomReason('');
                              }}
                              className="aura-master-btn aura-master-btn--err"
                            >
                              <Lock size={12} />
                              <span>Suspender</span>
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

      {/* Modal Suspender cuenta */}
      {suspendTarget && (
        <div className="aura-dash-modal-bg" onClick={() => setSuspendTarget(null)}>
          <div className="aura-dash-modal" onClick={(e) => e.stopPropagation()}>
            <div className="aura-dash-modal__head">
              <div>
                <h3 className="aura-dash-modal__title">Suspender cuenta</h3>
                <p className="aura-dash-modal__sub">{suspendTarget.full_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="aura-master-btn"
              >
                <X size={14} />
              </button>
            </div>

            <form onSubmit={handleConfirmSuspend} className="aura-master-modal-form">
              <div className="aura-settings__field">
                <label className="aura-settings__label">Motivo de suspensión</label>
                <select
                  value={presetReason}
                  onChange={(e) => setPresetReason(e.target.value)}
                  className="aura-dash-input"
                >
                  {SUSPEND_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div className="aura-settings__field">
                <label className="aura-settings__label">Detalle adicional (opcional)</label>
                <input
                  type="text"
                  placeholder="Si escribes aquí, reemplaza el motivo estándar..."
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  className="aura-dash-input"
                />
              </div>

              <div className="aura-settings__actions">
                <button
                  type="button"
                  onClick={() => setSuspendTarget(null)}
                  className="aura-master-btn"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyId === suspendTarget.id}
                  className="aura-master-btn aura-master-btn--err"
                >
                  {busyId === suspendTarget.id ? (
                    <Loader2 size={13} className="ui-spin" />
                  ) : (
                    <Lock size={13} />
                  )}
                  <span>Confirmar suspensión</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Soporte: Ajuste de Billetera o Puntos */}
      {adjustTarget && (
        <div className="aura-dash-modal-bg" onClick={() => setAdjustTarget(null)}>
          <div className="aura-dash-modal" onClick={(e) => e.stopPropagation()}>
            <div className="aura-dash-modal__head">
              <div>
                <h3 className="aura-dash-modal__title">Ajuste de soporte</h3>
                <p className="aura-dash-modal__sub">
                  {adjustTarget.full_name} · Saldo: ${adjustTarget.wallet_credit_usd.toFixed(2)} ·{' '}
                  {adjustTarget.trust_score} pts
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="aura-master-btn"
              >
                <X size={14} />
              </button>
            </div>

            <form onSubmit={handleConfirmAdjust} className="aura-master-modal-form">
              <div className="aura-master-tabs">
                <button
                  type="button"
                  onClick={() => setAdjustKind('wallet')}
                  className={`aura-master-btn ${
                    adjustKind === 'wallet' ? 'aura-master-btn--active' : ''
                  }`}
                >
                  Billetera (USD)
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustKind('points')}
                  className={`aura-master-btn ${
                    adjustKind === 'points' ? 'aura-master-btn--active' : ''
                  }`}
                >
                  Puntos Aura
                </button>
              </div>

              <div className="aura-settings__field">
                <label className="aura-settings__label">
                  {adjustKind === 'wallet'
                    ? 'Variación en USD (positivo abona, negativo descuenta)'
                    : 'Variación en puntos (positivo suma, negativo resta)'}
                </label>
                <input
                  type="number"
                  step={adjustKind === 'wallet' ? '0.01' : '1'}
                  required
                  placeholder={adjustKind === 'wallet' ? 'Ej: 2.50 o -1.00' : 'Ej: 25 o -20'}
                  value={adjustValue}
                  onChange={(e) => setAdjustValue(e.target.value)}
                  className="aura-dash-input"
                />
              </div>

              <div className="aura-settings__field">
                <label className="aura-settings__label">Motivo auditable</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Compensación por incidencia en retiro"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="aura-dash-input"
                />
              </div>

              <div className="aura-settings__actions">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="aura-master-btn"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyId === adjustTarget.id}
                  className="aura-master-btn aura-master-btn--ok"
                >
                  {busyId === adjustTarget.id ? (
                    <Loader2 size={13} className="ui-spin" />
                  ) : (
                    <Check size={13} />
                  )}
                  <span>Guardar ajuste</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
