'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  List,
  CreditCard,
  Check,
  X,
  Clock,
  RefreshCw,
  MapPin,
  Phone,
  Loader2,
} from 'lucide-react';
import { storeAcceptsCashea } from '@/lib/currency';

interface StoreRequestItem {
  id: string;
  store_id: string;
  request_type: 'cashea' | 'location' | 'whatsapp';
  payload: Record<string, any>;
  status: 'pending' | 'approved' | 'rejected';
  admin_note?: string | null;
  created_at: string;
  stores?: {
    id: string;
    name: string;
    slug: string;
    city?: string;
    zone?: string;
    address?: string;
    owner_whatsapp?: string;
    badges?: string[];
  };
}

interface Props {
  storesList: any[];
  onRefresh?: () => void;
}

export default function TabStores({ storesList = [], onRefresh }: Props) {
  const [requests, setRequests] = useState<StoreRequestItem[]>([]);
  const [loadingReqs, setLoadingReqs] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notesByReq, setNotesByReq] = useState<Record<string, string>>({});
  const [casheaOverrides, setCasheaOverrides] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const showFeedback = (type: 'ok' | 'err', text: string) => setFeedback({ type, text });

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 4500);
    return () => clearTimeout(t);
  }, [feedback]);

  const fetchRequests = useCallback(async () => {
    setLoadingReqs(true);
    try {
      const res = await fetch('/api/master/store-requests', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.requests)) {
        setRequests(data.requests);
      }
    } catch {
      // silencioso
    } finally {
      setLoadingReqs(false);
    }
  }, []);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const handleDecision = async (reqId: string, decision: 'approve' | 'reject') => {
    setBusyId(reqId);
    try {
      const res = await fetch('/api/master/store-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: reqId,
          decision,
          admin_note: notesByReq[reqId] || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No se pudo procesar.');
      }
      showFeedback('ok', decision === 'approve' ? 'Solicitud aprobada y aplicada.' : 'Solicitud rechazada.');
      await fetchRequests();
      onRefresh?.();
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error al procesar solicitud.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleCasheaDirect = async (store: any, currentEnabled: boolean) => {
    const nextEnabled = !currentEnabled;
    setBusyId(`cashea-${store.id}`);
    try {
      const res = await fetch('/api/master/store-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'toggle_cashea_direct',
          storeId: store.id,
          enable: nextEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No se pudo actualizar Cashea.');
      }
      setCasheaOverrides((prev) => ({ ...prev, [store.id]: nextEnabled }));
      showFeedback('ok', `${store.name}: Cashea ${nextEnabled ? 'activado' : 'desactivado'}.`);
      onRefresh?.();
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error actualizando Cashea.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingRequests = requests.filter((r) => r.status === 'pending');

  const describeRequest = (r: StoreRequestItem) => {
    if (r.request_type === 'cashea') {
      return r.payload?.evidence_note
        ? `Activar Cashea · Nota: ${r.payload.evidence_note}`
        : 'Activar señal de Cashea en tienda';
    }
    if (r.request_type === 'whatsapp') {
      return `Nuevo WhatsApp: ${r.payload?.owner_whatsapp || '—'}`;
    }
    if (r.request_type === 'location') {
      const parts = [r.payload?.city, r.payload?.zone, r.payload?.address].filter(Boolean);
      const gps =
        r.payload?.latitude && r.payload?.longitude
          ? ` (${r.payload.latitude}, ${r.payload.longitude})`
          : '';
      return `${parts.join(' · ')}${gps}`;
    }
    return JSON.stringify(r.payload);
  };

  return (
    <div className="aura-master-stores">
      {feedback && (
        <div
          role="status"
          className={`aura-settings__notice aura-settings__notice--${feedback.type}`}
        >
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. Bandeja de solicitudes pendientes */}
      <div className="aura-master-box">
        <div className="aura-master-box__head">
          <h3 className="aura-master-box__title">
            <Clock size={17} />
            Solicitudes de cambio ({pendingRequests.length} pendientes)
          </h3>
          <button
            type="button"
            onClick={fetchRequests}
            disabled={loadingReqs}
            className="aura-master-btn"
          >
            <RefreshCw size={13} className={loadingReqs ? 'ui-spin' : ''} />
            <span>Actualizar</span>
          </button>
        </div>

        {pendingRequests.length === 0 ? (
          <p className="aura-master-box__empty">
            No hay solicitudes pendientes de Cashea, ubicación o WhatsApp.
          </p>
        ) : (
          <div className="aura-master-req-list">
            {pendingRequests.map((r) => (
              <div key={r.id} className="aura-master-req">
                <div className="aura-master-req__info">
                  <div className="aura-master-req__top">
                    <strong>{r.stores?.name || 'Tienda'}</strong>
                    <span className="aura-master-req__type">
                      {r.request_type === 'cashea' && <CreditCard size={12} />}
                      {r.request_type === 'location' && <MapPin size={12} />}
                      {r.request_type === 'whatsapp' && <Phone size={12} />}
                      <span>
                        {r.request_type === 'cashea'
                          ? 'Cashea'
                          : r.request_type === 'location'
                          ? 'Ubicación'
                          : 'WhatsApp'}
                      </span>
                    </span>
                  </div>
                  <p className="aura-master-req__detail">{describeRequest(r)}</p>
                  <input
                    type="text"
                    placeholder="Nota opcional para el comercio (ej: motivo de rechazo)..."
                    value={notesByReq[r.id] || ''}
                    onChange={(e) =>
                      setNotesByReq((prev) => ({ ...prev, [r.id]: e.target.value }))
                    }
                    className="aura-master-input"
                  />
                </div>

                <div className="aura-master-req__actions">
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => handleDecision(r.id, 'approve')}
                    className="aura-master-btn aura-master-btn--ok"
                  >
                    {busyId === r.id ? <Loader2 size={13} className="ui-spin" /> : <Check size={13} />}
                    <span>Aprobar</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => handleDecision(r.id, 'reject')}
                    className="aura-master-btn aura-master-btn--err"
                  >
                    <X size={13} />
                    <span>Rechazar</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Directorio de tiendas con control directo de Cashea */}
      <div className="aura-master-box">
        <div className="aura-master-box__head">
          <h3 className="aura-master-box__title">
            <List size={17} />
            Directorio de tiendas ({storesList.length})
          </h3>
        </div>

        <div className="aura-master-table-wrap">
          <table className="aura-master-table">
            <thead>
              <tr>
                <th>Tienda</th>
                <th>Ciudad / Zona</th>
                <th>WhatsApp</th>
                <th>Cashea</th>
              </tr>
            </thead>
            <tbody>
              {storesList.map((s: any) => {
                const casheaOn =
                  casheaOverrides[s.id] !== undefined
                    ? casheaOverrides[s.id]
                    : storeAcceptsCashea(s);
                const isBusy = busyId === `cashea-${s.id}`;
                return (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.name}</strong>
                      <span className="aura-master-table__sub">/{s.slug}</span>
                    </td>
                    <td>
                      {s.city || 'Cumaná'}
                      {s.zone ? ` · ${s.zone}` : ''}
                    </td>
                    <td>{s.owner_whatsapp || '—'}</td>
                    <td>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleCasheaDirect(s, casheaOn)}
                        className={`aura-master-btn ${
                          casheaOn ? 'aura-master-btn--ok' : ''
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 size={12} className="ui-spin" />
                        ) : (
                          <CreditCard size={12} />
                        )}
                        <span>{casheaOn ? 'Cashea activo' : 'Activar Cashea'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
