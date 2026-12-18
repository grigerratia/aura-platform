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
  ShieldCheck,
  PauseCircle,
  ExternalLink,
  Search,
  Landmark,
} from 'lucide-react';
import { storeAcceptsCashea } from '@/lib/currency';
import { getStoreStatusInfo, isStoreVerified } from '@/lib/storeStatus';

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
  const [statusOverrides, setStatusOverrides] = useState<
    Record<string, { is_verified: boolean; verification_status: string }>
  >({});
  const [spidiOverrides, setSpidiOverrides] = useState<Record<string, string>>({});
  const [spidiModalStore, setSpidiModalStore] = useState<any | null>(null);
  const [spidiMode, setSpidiMode] = useState<'auto' | 'manual'>('auto');
  const [spidiForm, setSpidiForm] = useState({
    identification: '',
    contact_email: '',
    contact_phone: '',
    bank_code: '',
    payment_phone_or_cnta: '',
    user_type: 'comercial' as 'comercial' | 'personal',
    manual_rcv: '',
  });
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'verified' | 'pending' | 'suspended'>('all');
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

  const mergedStores = storesList.map((s) => {
    const ov = statusOverrides[s.id];
    const spidiRcv = spidiOverrides[s.id];
    return {
      ...s,
      ...(ov || {}),
      ...(spidiRcv ? { spidi_recipient_agreement_id: spidiRcv } : {}),
    };
  });

  const unverifiedStores = mergedStores.filter((s) => {
    const st = getStoreStatusInfo(s);
    return st.key === 'pending' || st.key === 'draft';
  });

  const filteredStores = mergedStores.filter((s) => {
    const st = getStoreStatusInfo(s);
    if (statusFilter === 'verified' && st.key !== 'verified') return false;
    if (statusFilter === 'pending' && st.key !== 'pending' && st.key !== 'draft') return false;
    if (statusFilter === 'suspended' && st.key !== 'suspended') return false;

    const q = query.trim().toLowerCase();
    if (!q) return true;
    const hay = `${s.name || ''} ${s.slug || ''} ${s.city || ''} ${s.zone || ''} ${s.rif || ''} ${s.owner_whatsapp || ''}`.toLowerCase();
    return hay.includes(q);
  });

  const handleSetVerification = async (
    store: any,
    nextStatus: 'VERIFIED' | 'DRAFT_UNVERIFIED' | 'SUSPENDED'
  ) => {
    setBusyId(`verify-${store.id}`);
    try {
      const res = await fetch('/api/master/store-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set_store_verification',
          storeId: store.id,
          status: nextStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No se pudo cambiar el estado.');
      }

      setStatusOverrides((prev) => ({
        ...prev,
        [store.id]: {
          is_verified: Boolean(data.is_verified),
          verification_status: data.verification_status,
        },
      }));

      if (nextStatus === 'VERIFIED') {
        showFeedback('ok', `${store.name} verificada y publicada en portada.`);
      } else if (nextStatus === 'SUSPENDED') {
        showFeedback('ok', `${store.name} pausada y retirada de portada.`);
      } else {
        showFeedback('ok', `${store.name} devuelta a borrador sin publicar.`);
      }
      onRefresh?.();
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error actualizando estado.');
    } finally {
      setBusyId(null);
    }
  };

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
      showFeedback(
        'ok',
        decision === 'approve' ? 'Solicitud aprobada y aplicada.' : 'Solicitud rechazada.'
      );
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

  const openSpidiModal = (store: any) => {
    const pm =
      store?.pago_movil_info && typeof store.pago_movil_info === 'object'
        ? store.pago_movil_info
        : {};
    const bankMatch = String(pm.bank || '').match(/\b(0\d{3}|\d{3,4})\b/);
    setSpidiForm({
      identification: String(store.rif || store.rif_or_id_number || pm.id_doc || ''),
      contact_email: '',
      contact_phone: String(store.owner_whatsapp || pm.phone || ''),
      bank_code: bankMatch ? bankMatch[1] : '',
      payment_phone_or_cnta: String(pm.phone || store.owner_whatsapp || ''),
      user_type: 'comercial',
      manual_rcv: String(store.spidi_recipient_agreement_id || ''),
    });
    setSpidiMode(store.spidi_recipient_agreement_id ? 'manual' : 'auto');
    setSpidiModalStore(store);
  };

  const handleSubmitSpidiPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spidiModalStore) return;
    setBusyId(`spidi-${spidiModalStore.id}`);
    try {
      if (spidiMode === 'manual') {
        const res = await fetch('/api/spidi/partner', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            storeId: spidiModalStore.id,
            recipientAgreementId: spidiForm.manual_rcv.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'No se pudo vincular el receptor SPIDI.');
        }
        setSpidiOverrides((prev) => ({
          ...prev,
          [spidiModalStore.id]: data.recipientAgreementId,
        }));
        showFeedback(
          'ok',
          `${spidiModalStore.name} vinculada a receptor ${data.recipientAgreementId}.`
        );
      } else {
        const res = await fetch('/api/spidi/partner', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            storeId: spidiModalStore.id,
            identification: spidiForm.identification.trim() || undefined,
            contact_email: spidiForm.contact_email.trim() || undefined,
            contact_phone: spidiForm.contact_phone.trim() || undefined,
            bank_code: spidiForm.bank_code.trim() || undefined,
            payment_phone_or_cnta: spidiForm.payment_phone_or_cnta.trim() || undefined,
            user_type: spidiForm.user_type,
            forceRecreate: Boolean(spidiModalStore.spidi_recipient_agreement_id),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'No se pudo registrar el comercio en SPIDI.');
        }
        const rcv = data?.data?.recipientAgreementId;
        if (rcv) {
          setSpidiOverrides((prev) => ({ ...prev, [spidiModalStore.id]: rcv }));
        }
        showFeedback(
          'ok',
          `${spidiModalStore.name} registrada en SPIDI Split (${rcv || 'OK'}).`
        );
      }
      setSpidiModalStore(null);
      onRefresh?.();
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error configurando SPIDI.');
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

      {/* 1. Bandeja de verificación de tiendas nuevas (bloqueadas en portada hasta aprobar) */}
      <div className="aura-master-box">
        <div className="aura-master-box__head">
          <h3 className="aura-master-box__title">
            <ShieldCheck size={17} />
            Tiendas por verificar ({unverifiedStores.length})
          </h3>
        </div>

        {unverifiedStores.length === 0 ? (
          <p className="aura-master-box__empty">
            Todas las tiendas registradas ya están verificadas o gestionadas.
          </p>
        ) : (
          <div className="aura-master-req-list">
            {unverifiedStores.map((s) => {
              const st = getStoreStatusInfo(s);
              const isBusy = busyId === `verify-${s.id}`;
              return (
                <div key={s.id} className="aura-master-req">
                  <div className="aura-master-req__info">
                    <div className="aura-master-req__top">
                      <strong>{s.name}</strong>
                      <span className={`aura-settings__tag aura-settings__tag--${st.tone}`}>
                        {st.label}
                      </span>
                      {(s.rif || s.rif_or_id_number) && (
                        <span className="aura-master-table__sub">
                          RIF: {s.rif || s.rif_or_id_number}
                        </span>
                      )}
                    </div>
                    <p className="aura-master-req__detail">
                      {s.city || 'Cumaná'}
                      {s.zone ? ` · ${s.zone}` : ''}
                      {s.owner_whatsapp ? ` · WhatsApp: ${s.owner_whatsapp}` : ''}
                      {s.instagram_handle ? ` · ${s.instagram_handle}` : ''}
                    </p>
                    {s.storefront_photo_url && (
                      <a
                        href={s.storefront_photo_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="aura-master-link"
                      >
                        <ExternalLink size={12} />
                        <span>Ver foto de fachada</span>
                      </a>
                    )}
                  </div>

                  <div className="aura-master-req__actions">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSetVerification(s, 'VERIFIED')}
                      className="aura-master-btn aura-master-btn--ok"
                    >
                      {isBusy ? <Loader2 size={13} className="ui-spin" /> : <Check size={13} />}
                      <span>Verificar y publicar</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSetVerification(s, 'SUSPENDED')}
                      className="aura-master-btn aura-master-btn--err"
                    >
                      <X size={13} />
                      <span>Pausar</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Bandeja de solicitudes de cambio (Cashea, Ubicación, WhatsApp) */}
      {pendingRequests.length > 0 && (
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
                    placeholder="Nota opcional para el comercio..."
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
        </div>
      )}

      {/* 3. Directorio de tiendas con filtros, verificación y Cashea */}
      <div className="aura-master-box">
        <div className="aura-master-box__head aura-master-box__head--wrap">
          <h3 className="aura-master-box__title">
            <List size={17} />
            Directorio de tiendas ({filteredStores.length})
          </h3>

          <div className="aura-master-toolbar">
            <div className="aura-master-search">
              <Search size={14} />
              <input
                type="text"
                placeholder="Buscar tienda, RIF, zona..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div className="aura-master-tabs">
              {([
                ['all', 'Todas'],
                ['verified', 'Verificadas'],
                ['pending', 'Pendientes'],
                ['suspended', 'Pausadas'],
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
        </div>

        <div className="aura-master-table-wrap">
          <table className="aura-master-table">
            <thead>
              <tr>
                <th>Tienda</th>
                <th>Estado</th>
                <th>SPIDI Split</th>
                <th>Ciudad / Zona</th>
                <th>WhatsApp</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filteredStores.map((s: any) => {
                const st = getStoreStatusInfo(s);
                const verified = isStoreVerified(s);
                const casheaOn =
                  casheaOverrides[s.id] !== undefined
                    ? casheaOverrides[s.id]
                    : storeAcceptsCashea(s);
                const busyVerify = busyId === `verify-${s.id}`;
                const busyCashea = busyId === `cashea-${s.id}`;

                return (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.name}</strong>
                      <span className="aura-master-table__sub">
                        /{s.slug}
                        {s.rif || s.rif_or_id_number ? ` · ${s.rif || s.rif_or_id_number}` : ''}
                      </span>
                    </td>
                    <td>
                      <span className={`aura-settings__tag aura-settings__tag--${st.tone}`}>
                        {st.label}
                      </span>
                    </td>
                    <td>
                      {s.spidi_recipient_agreement_id ? (
                        <span
                          className="aura-settings__tag aura-settings__tag--ok"
                          title={s.spidi_recipient_agreement_id}
                        >
                          Activo · {String(s.spidi_recipient_agreement_id).slice(0, 12)}
                        </span>
                      ) : (
                        <span className="aura-settings__tag aura-settings__tag--warn">
                          Sin receptor
                        </span>
                      )}
                    </td>
                    <td>
                      {s.city || 'Cumaná'}
                      {s.zone ? ` · ${s.zone}` : ''}
                    </td>
                    <td>{s.owner_whatsapp || '—'}</td>
                    <td>
                      <div className="aura-master-cell-actions">
                        {verified ? (
                          <button
                            type="button"
                            disabled={busyVerify}
                            onClick={() => handleSetVerification(s, 'SUSPENDED')}
                            className="aura-master-btn aura-master-btn--err"
                            title="Retirar temporalmente del catálogo público"
                          >
                            {busyVerify ? (
                              <Loader2 size={12} className="ui-spin" />
                            ) : (
                              <PauseCircle size={12} />
                            )}
                            <span>Pausar</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyVerify}
                            onClick={() => handleSetVerification(s, 'VERIFIED')}
                            className="aura-master-btn aura-master-btn--ok"
                          >
                            {busyVerify ? (
                              <Loader2 size={12} className="ui-spin" />
                            ) : (
                              <ShieldCheck size={12} />
                            )}
                            <span>Verificar</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busyCashea}
                          onClick={() => handleToggleCasheaDirect(s, casheaOn)}
                          className={`aura-master-btn ${casheaOn ? 'aura-master-btn--ok' : ''}`}
                        >
                          {busyCashea ? (
                            <Loader2 size={12} className="ui-spin" />
                          ) : (
                            <CreditCard size={12} />
                          )}
                          <span>{casheaOn ? 'Cashea' : '+ Cashea'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={busyId === `spidi-${s.id}`}
                          onClick={() => openSpidiModal(s)}
                          className={`aura-master-btn ${
                            s.spidi_recipient_agreement_id ? 'aura-master-btn--ok' : ''
                          }`}
                          title="Configurar o vincular receptor SPIDI Split (rcv_...)"
                        >
                          {busyId === `spidi-${s.id}` ? (
                            <Loader2 size={12} className="ui-spin" />
                          ) : (
                            <Landmark size={12} />
                          )}
                          <span>{s.spidi_recipient_agreement_id ? 'SPIDI' : '+ SPIDI'}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de configuración SPIDI Split (Partner Onboarding / Vínculo rcv_) */}
      {spidiModalStore && (
        <div className="aura-dash-modal-bg" onClick={() => setSpidiModalStore(null)}>
          <div className="aura-dash-modal" onClick={(e) => e.stopPropagation()}>
            <div className="aura-dash-modal__head">
              <div>
                <h3 className="aura-dash-modal__title">
                  <Landmark size={15} style={{ display: 'inline', marginRight: 6 }} />
                  SPIDI Split · {spidiModalStore.name}
                </h3>
                <p className="aura-dash-modal__sub">
                  {spidiModalStore.spidi_recipient_agreement_id
                    ? `Receptor actual: ${spidiModalStore.spidi_recipient_agreement_id}`
                    : 'Sin receptor rcv_... asignado. Configura el split para pagos 7 días.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSpidiModalStore(null)}
                className="aura-master-btn"
              >
                <X size={14} />
              </button>
            </div>

            <div className="aura-master-tabs" style={{ marginBottom: 14 }}>
              <button
                type="button"
                onClick={() => setSpidiMode('auto')}
                className={`aura-master-btn ${spidiMode === 'auto' ? 'aura-master-btn--active' : ''}`}
              >
                Registrar en API SPIDI
              </button>
              <button
                type="button"
                onClick={() => setSpidiMode('manual')}
                className={`aura-master-btn ${spidiMode === 'manual' ? 'aura-master-btn--active' : ''}`}
              >
                Vincular rcv_... manual
              </button>
            </div>

            <form onSubmit={handleSubmitSpidiPartner} className="aura-master-modal-form">
              {spidiMode === 'manual' ? (
                <div className="aura-settings__field">
                  <label className="aura-settings__label">ID de Receptor SPIDI (rcv_...)</label>
                  <input
                    type="text"
                    required
                    placeholder="rcv_01J..."
                    value={spidiForm.manual_rcv}
                    onChange={(e) => setSpidiForm({ ...spidiForm, manual_rcv: e.target.value })}
                    className="aura-dash-input"
                  />
                </div>
              ) : (
                <>
                  <div className="aura-settings__field">
                    <label className="aura-settings__label">RIF / Cédula del comercio</label>
                    <input
                      type="text"
                      required
                      placeholder="J123456789 o V12345678"
                      value={spidiForm.identification}
                      onChange={(e) =>
                        setSpidiForm({ ...spidiForm, identification: e.target.value })
                      }
                      className="aura-dash-input"
                    />
                  </div>
                  <div className="aura-settings__field">
                    <label className="aura-settings__label">
                      Correo de contacto (opcional si el dueño ya tiene correo en Auth)
                    </label>
                    <input
                      type="email"
                      placeholder="admin@comercio.com"
                      value={spidiForm.contact_email}
                      onChange={(e) =>
                        setSpidiForm({ ...spidiForm, contact_email: e.target.value })
                      }
                      className="aura-dash-input"
                    />
                  </div>
                  <div className="aura-settings__field">
                    <label className="aura-settings__label">Código de banco (4 dígitos)</label>
                    <input
                      type="text"
                      required
                      placeholder="0102, 0105, 0134..."
                      value={spidiForm.bank_code}
                      onChange={(e) => setSpidiForm({ ...spidiForm, bank_code: e.target.value })}
                      className="aura-dash-input"
                    />
                  </div>
                  <div className="aura-settings__field">
                    <label className="aura-settings__label">Teléfono Pago Móvil / Cuenta destino</label>
                    <input
                      type="text"
                      required
                      placeholder="04121234567"
                      value={spidiForm.payment_phone_or_cnta}
                      onChange={(e) =>
                        setSpidiForm({ ...spidiForm, payment_phone_or_cnta: e.target.value })
                      }
                      className="aura-dash-input"
                    />
                  </div>
                  <div className="aura-settings__field">
                    <label className="aura-settings__label">Tipo de cuenta</label>
                    <select
                      value={spidiForm.user_type}
                      onChange={(e) =>
                        setSpidiForm({
                          ...spidiForm,
                          user_type: e.target.value === 'personal' ? 'personal' : 'comercial',
                        })
                      }
                      className="aura-dash-input"
                    >
                      <option value="comercial">Comercial (Jurídica)</option>
                      <option value="personal">Personal (Natural)</option>
                    </select>
                  </div>
                </>
              )}

              <div className="aura-settings__actions">
                <button
                  type="button"
                  onClick={() => setSpidiModalStore(null)}
                  className="aura-master-btn"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyId === `spidi-${spidiModalStore.id}`}
                  className="aura-master-btn aura-master-btn--ok"
                >
                  {busyId === `spidi-${spidiModalStore.id}` ? (
                    <Loader2 size={13} className="ui-spin" />
                  ) : (
                    <Check size={13} />
                  )}
                  <span>{spidiMode === 'manual' ? 'Guardar receptor' : 'Activar SPIDI'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
