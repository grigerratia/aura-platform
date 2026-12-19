'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Save,
  ShieldCheck,
  Lock,
  CreditCard,
  MapPin,
  Phone,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Send,
} from 'lucide-react';
import { Store } from '@/types';
import { supabase } from '@/lib/supabase';
import { storeAcceptsCashea } from '@/lib/currency';
import {
  VENEZUELA_CITIES,
  getZonesForCity,
  normalizeLegacyZone,
} from '@/lib/venezuelaLocations';
import { getStoreStatusInfo } from '@/lib/storeStatus';

const BASIC_PAYMENT_OPTIONS = [
  'Pago Móvil',
  'Punto de Venta',
  'Efectivo USD',
  'Delivery Local',
];

interface StoreChangeRequestRow {
  id: string;
  request_type: 'cashea' | 'location' | 'whatsapp';
  payload: Record<string, any>;
  status: 'pending' | 'approved' | 'rejected';
  admin_note?: string | null;
  created_at: string;
}

interface Props {
  store: Store;
  onStoreUpdated: (nextStore: Store) => void;
}

export default function StoreSettingsPanel({ store, onStoreUpdated }: Props) {
  // 1. Campos operativos editables libremente
  const [schedule, setSchedule] = useState(store.schedule || '');
  const [description, setDescription] = useState(store.description || '');
  const [referencePoint, setReferencePoint] = useState(store.reference_point || '');
  const [instagram, setInstagram] = useState(store.instagram_handle || '');
  const [cashierPin, setCashierPin] = useState(store.cashier_access_pin || '');
  const [basicBadges, setBasicBadges] = useState<string[]>(() =>
    (store.badges || []).filter((b) => BASIC_PAYMENT_OPTIONS.includes(b))
  );
  const [savingBasic, setSavingBasic] = useState(false);

  // 2. Solicitudes con validación (Cashea, WhatsApp, Ubicación)
  const [requests, setRequests] = useState<StoreChangeRequestRow[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [submittingReq, setSubmittingReq] = useState<string | null>(null);

  const [casheaNote, setCasheaNote] = useState('');
  const [newWhatsapp, setNewWhatsapp] = useState(String(store.owner_whatsapp || ''));
  const [newCity, setNewCity] = useState(store.city || 'Cumaná');
  const [newZone, setNewZone] = useState(store.zone || '');
  const [newAddress, setNewAddress] = useState(store.address || '');
  const [newLat, setNewLat] = useState(
    store.latitude !== undefined && store.latitude !== null ? String(store.latitude) : ''
  );
  const [newLng, setNewLng] = useState(
    store.longitude !== undefined && store.longitude !== null ? String(store.longitude) : ''
  );

  const acceptsCashea = storeAcceptsCashea(store);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const showFeedback = (type: 'ok' | 'err', text: string) => setFeedback({ type, text });

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 4500);
    return () => clearTimeout(t);
  }, [feedback]);

  const getAuthHeaders = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }
    return headers;
  };

  const onStoreUpdatedRef = useRef(onStoreUpdated);
  useEffect(() => {
    onStoreUpdatedRef.current = onStoreUpdated;
  }, [onStoreUpdated]);

  const loadSettingsData = useCallback(async () => {
    setLoadingRequests(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/merchant/store-settings?storeId=${encodeURIComponent(store.id)}`, {
        headers,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.store) {
        onStoreUpdatedRef.current(data.store as Store);
      }
      if (Array.isArray(data?.requests)) {
        setRequests(data.requests);
      }
    } catch {
      // silencioso
    } finally {
      setLoadingRequests(false);
    }
  }, [store.id]);

  useEffect(() => {
    loadSettingsData();
  }, [loadSettingsData]);

  const toggleBasicBadge = (label: string) => {
    setBasicBadges((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const handleSaveBasic = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBasic(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/merchant/store-settings', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          storeId: store.id,
          action: 'update_basic',
          schedule,
          description,
          reference_point: referencePoint,
          instagram_handle: instagram,
          cashier_access_pin: cashierPin,
          basic_badges: basicBadges,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No se pudo guardar.');
      }
      onStoreUpdated(data.store as Store);
      showFeedback('ok', 'Información operativa actualizada.');
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error al guardar.');
    } finally {
      setSavingBasic(false);
    }
  };

  const handleDisableCashea = async () => {
    setSubmittingReq('cashea-off');
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/merchant/store-settings', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          storeId: store.id,
          action: 'disable_cashea',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No se pudo desactivar Cashea.');
      }
      onStoreUpdated(data.store as Store);
      showFeedback('ok', 'Cashea desactivado en tu vitrina.');
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error actualizando Cashea.');
    } finally {
      setSubmittingReq(null);
    }
  };

  const submitSensitiveRequest = async (
    requestType: 'cashea' | 'location' | 'whatsapp',
    payload: Record<string, any>,
    successMsg: string
  ) => {
    setSubmittingReq(requestType);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/merchant/store-settings', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          storeId: store.id,
          action: 'request_sensitive',
          request_type: requestType,
          payload,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No se pudo enviar la solicitud.');
      }
      showFeedback('ok', successMsg);
      if (requestType === 'cashea') setCasheaNote('');
      await loadSettingsData();
    } catch (err: any) {
      showFeedback('err', err?.message || 'Error enviando solicitud.');
    } finally {
      setSubmittingReq(null);
    }
  };

  const pendingByType = (type: 'cashea' | 'location' | 'whatsapp') =>
    requests.find((r) => r.request_type === type && r.status === 'pending');

  const requestTypeLabel = (type: string) => {
    if (type === 'cashea') return 'Activación de Cashea';
    if (type === 'location') return 'Cambio de ubicación';
    if (type === 'whatsapp') return 'Cambio de WhatsApp';
    return type;
  };

  return (
    <div className="aura-settings">
      <div className="aura-settings__head">
        <h2 className="aura-settings__title">Configuración de tienda</h2>
        <p className="aura-settings__sub">
          Actualiza tus datos operativos al instante. Los cambios de Cashea, ubicación y WhatsApp pasan por verificación rápida para proteger a los compradores.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`aura-settings__notice aura-settings__notice--${feedback.type}`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. OPERACIÓN DIARIA (EDITABLE LIBREMENTE) */}
      <form onSubmit={handleSaveBasic} className="aura-settings__card">
        <div className="aura-settings__card-head">
          <h3 className="aura-settings__card-title">Información operativa</h3>
          <span className="aura-settings__tag aura-settings__tag--ok">Guardado inmediato</span>
        </div>

        <div className="aura-settings__grid-2">
          <div className="aura-settings__field">
            <label className="aura-settings__label">Horario de atención</label>
            <input
              type="text"
              placeholder="Lun a Sáb · 8:30 AM - 6:00 PM"
              value={schedule}
              onChange={(e) => setSchedule(e.target.value)}
              className="aura-dash-input"
            />
          </div>

          <div className="aura-settings__field">
            <label className="aura-settings__label">Instagram comercial</label>
            <input
              type="text"
              placeholder="@tutiendacumana"
              value={instagram}
              onChange={(e) => setInstagram(e.target.value)}
              className="aura-dash-input"
            />
          </div>
        </div>

        <div className="aura-settings__grid-2">
          <div className="aura-settings__field">
            <label className="aura-settings__label">Punto de referencia</label>
            <input
              type="text"
              placeholder="Frente a la plaza / al lado de..."
              value={referencePoint}
              onChange={(e) => setReferencePoint(e.target.value)}
              className="aura-dash-input"
            />
          </div>

          <div className="aura-settings__field">
            <label className="aura-settings__label">PIN de mostrador (4-6 dígitos)</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="Ej: 4821"
              value={cashierPin}
              onChange={(e) => setCashierPin(e.target.value.replace(/\D/g, ''))}
              className="aura-dash-input"
            />
          </div>
        </div>

        <div className="aura-settings__field">
          <label className="aura-settings__label">Descripción de tu vitrina</label>
          <textarea
            rows={2}
            placeholder="Qué vendes, garantías o detalles útiles para el cliente..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="aura-dash-input"
          />
        </div>

        <div className="aura-settings__field">
          <label className="aura-settings__label">Métodos y servicios en caja</label>
          <div className="aura-settings__checks">
            {BASIC_PAYMENT_OPTIONS.map((opt) => (
              <label key={opt} className="aura-settings__check">
                <input
                  type="checkbox"
                  checked={basicBadges.includes(opt)}
                  onChange={() => toggleBasicBadge(opt)}
                />
                <span>{opt}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="aura-settings__actions">
          <button
            type="submit"
            disabled={savingBasic}
            className="aura-dash-btn aura-dash-btn--primary"
          >
            {savingBasic ? <Loader2 size={15} className="ui-spin" /> : <Save size={15} />}
            <span>Guardar cambios operativos</span>
          </button>
        </div>
      </form>

      {/* 2. CAMBIOS VERIFICABLES (CASHEA, WHATSAPP Y UBICACIÓN) */}
      <div className="aura-settings__card">
        <div className="aura-settings__card-head">
          <h3 className="aura-settings__card-title">Datos verificados por Aura</h3>
          <span className="aura-settings__tag aura-settings__tag--warn">Requiere aprobación</span>
        </div>

        {/* Bloque Cashea */}
        <div className="aura-settings__subblock">
          <div className="aura-settings__subhead">
            <span className="aura-settings__subhead-l">
              <CreditCard size={15} />
              <strong>Acepta Cashea en caja</strong>
            </span>
            <span
              className={`aura-settings__tag ${
                acceptsCashea ? 'aura-settings__tag--ok' : 'aura-settings__tag--muted'
              }`}
            >
              {acceptsCashea ? 'Activo en vitrina' : 'Inactivo'}
            </span>
          </div>

          {acceptsCashea ? (
            <div className="aura-settings__inline-row">
              <p className="aura-settings__hint">
                Tus productos ya muestran la señal de Cashea en Explorar y Rebajas. Si dejaste de aceptarlo, desactívalo aquí de inmediato.
              </p>
              <button
                type="button"
                disabled={submittingReq === 'cashea-off'}
                onClick={handleDisableCashea}
                className="aura-dash-btn aura-dash-btn--secondary"
              >
                {submittingReq === 'cashea-off' ? (
                  <Loader2 size={14} className="ui-spin" />
                ) : (
                  <span>Desactivar Cashea</span>
                )}
              </button>
            </div>
          ) : pendingByType('cashea') ? (
            <p className="aura-settings__pending">
              <Clock size={14} />
              Solicitud de Cashea en revisión por el equipo Aura.
            </p>
          ) : (
            <div className="aura-settings__req-row">
              <input
                type="text"
                placeholder="Nombre de tu comercio en Cashea o nota de verificación..."
                value={casheaNote}
                onChange={(e) => setCasheaNote(e.target.value)}
                className="aura-dash-input"
              />
              <button
                type="button"
                disabled={submittingReq === 'cashea'}
                onClick={() =>
                  submitSensitiveRequest(
                    'cashea',
                    { accepts_cashea: true, evidence_note: casheaNote },
                    'Solicitud de Cashea enviada para verificación.'
                  )
                }
                className="aura-dash-btn aura-dash-btn--primary"
              >
                {submittingReq === 'cashea' ? (
                  <Loader2 size={14} className="ui-spin" />
                ) : (
                  <Send size={14} />
                )}
                <span>Solicitar activación</span>
              </button>
            </div>
          )}
        </div>

        {/* Bloque WhatsApp */}
        <div className="aura-settings__subblock">
          <div className="aura-settings__subhead">
            <span className="aura-settings__subhead-l">
              <Phone size={15} />
              <strong>WhatsApp comercial</strong>
            </span>
            <span className="aura-settings__hint-inline">
              Actual: {store.owner_whatsapp || 'Sin registrar'}
            </span>
          </div>

          {pendingByType('whatsapp') ? (
            <p className="aura-settings__pending">
              <Clock size={14} />
              Solicitud de nuevo WhatsApp ({pendingByType('whatsapp')?.payload?.owner_whatsapp}) en revisión.
            </p>
          ) : (
            <div className="aura-settings__req-row">
              <input
                type="text"
                inputMode="tel"
                placeholder="584121234567"
                value={newWhatsapp}
                onChange={(e) => setNewWhatsapp(e.target.value)}
                className="aura-dash-input"
              />
              <button
                type="button"
                disabled={submittingReq === 'whatsapp'}
                onClick={() =>
                  submitSensitiveRequest(
                    'whatsapp',
                    { owner_whatsapp: newWhatsapp },
                    'Solicitud de cambio de WhatsApp enviada.'
                  )
                }
                className="aura-dash-btn aura-dash-btn--secondary"
              >
                {submittingReq === 'whatsapp' ? (
                  <Loader2 size={14} className="ui-spin" />
                ) : (
                  <Send size={14} />
                )}
                <span>Solicitar cambio</span>
              </button>
            </div>
          )}
        </div>

        {/* Bloque Ubicación */}
        <div className="aura-settings__subblock">
          <div className="aura-settings__subhead">
            <span className="aura-settings__subhead-l">
              <MapPin size={15} />
              <strong>Ubicación física y GPS</strong>
            </span>
            <span className="aura-settings__hint-inline">
              {store.city || 'Cumaná'} · {store.zone || 'Sin zona'}
            </span>
          </div>

          {pendingByType('location') ? (
            <p className="aura-settings__pending">
              <Clock size={14} />
              Solicitud de cambio de ubicación ({pendingByType('location')?.payload?.zone || pendingByType('location')?.payload?.address}) en revisión.
            </p>
          ) : (
            <div className="aura-settings__loc-form">
              <div className="aura-settings__grid-2">
                <select
                  value={newCity || 'Cumaná'}
                  onChange={(e) => {
                    const nextCity = e.target.value;
                    const nextZones = getZonesForCity(nextCity);
                    setNewCity(nextCity);
                    setNewZone(nextZones[0] || '');
                  }}
                  className="aura-dash-input"
                >
                  {VENEZUELA_CITIES.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.state})
                    </option>
                  ))}
                </select>
                <select
                  value={normalizeLegacyZone(newZone)}
                  onChange={(e) => setNewZone(e.target.value)}
                  className="aura-dash-input"
                >
                  {(() => {
                    const base = getZonesForCity(newCity || 'Cumaná');
                    const cur = normalizeLegacyZone(newZone);
                    const opts = cur && !base.includes(cur) ? [cur, ...base] : base;
                    return opts.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ));
                  })()}
                </select>
              </div>
              <input
                type="text"
                placeholder="Dirección física exacta para retiro"
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                className="aura-dash-input"
              />
              <div className="aura-settings__grid-2">
                <input
                  type="text"
                  placeholder="Latitud GPS (opcional)"
                  value={newLat}
                  onChange={(e) => setNewLat(e.target.value)}
                  className="aura-dash-input"
                />
                <input
                  type="text"
                  placeholder="Longitud GPS (opcional)"
                  value={newLng}
                  onChange={(e) => setNewLng(e.target.value)}
                  className="aura-dash-input"
                />
              </div>
              <div className="aura-settings__actions">
                <button
                  type="button"
                  disabled={submittingReq === 'location'}
                  onClick={() =>
                    submitSensitiveRequest(
                      'location',
                      {
                        city: newCity,
                        zone: newZone,
                        address: newAddress,
                        latitude: newLat,
                        longitude: newLng,
                      },
                      'Solicitud de cambio de ubicación enviada.'
                    )
                  }
                  className="aura-dash-btn aura-dash-btn--secondary"
                >
                  {submittingReq === 'location' ? (
                    <Loader2 size={14} className="ui-spin" />
                  ) : (
                    <Send size={14} />
                  )}
                  <span>Solicitar cambio de ubicación</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Historial reciente de solicitudes */}
        {!loadingRequests && requests.length > 0 && (
          <div className="aura-settings__history">
            <span className="aura-settings__label">Historial de solicitudes</span>
            <ul className="aura-settings__req-list">
              {requests.slice(0, 5).map((r) => (
                <li key={r.id} className="aura-settings__req-item">
                  <div>
                    <strong>{requestTypeLabel(r.request_type)}</strong>
                    {r.admin_note && (
                      <span className="aura-settings__req-note"> · {r.admin_note}</span>
                    )}
                  </div>
                  <span
                    className={`aura-settings__tag ${
                      r.status === 'approved'
                        ? 'aura-settings__tag--ok'
                        : r.status === 'rejected'
                        ? 'aura-settings__tag--err'
                        : 'aura-settings__tag--warn'
                    }`}
                  >
                    {r.status === 'approved' ? (
                      <>
                        <CheckCircle2 size={11} /> Aprobada
                      </>
                    ) : r.status === 'rejected' ? (
                      <>
                        <AlertCircle size={11} /> Rechazada
                      </>
                    ) : (
                      <>
                        <Clock size={11} /> En revisión
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 3. IDENTIDAD PROTEGIDA (SOLO LECTURA) */}
      <div className="aura-settings__card aura-settings__card--readonly">
        <div className="aura-settings__card-head">
          <h3 className="aura-settings__card-title">
            <Lock size={14} />
            Identidad y reputación protegidas
          </h3>
          <span className="aura-settings__tag aura-settings__tag--muted">Solo lectura</span>
        </div>

        <div className="aura-settings__readonly-grid">
          <div>
            <span className="aura-settings__ro-k">Nombre comercial</span>
            <span className="aura-settings__ro-v">{store.name}</span>
          </div>
          <div>
            <span className="aura-settings__ro-k">Enlace (slug)</span>
            <span className="aura-settings__ro-v">/{store.slug}</span>
          </div>
          <div>
            <span className="aura-settings__ro-k">RIF / Documento</span>
            <span className="aura-settings__ro-v">
              {store.rif || store.rif_or_id_number || 'Registrado'}
            </span>
          </div>
          <div>
            <span className="aura-settings__ro-k">Estado</span>
            <span className="aura-settings__ro-v">
              <ShieldCheck size={13} style={{ display: 'inline', verticalAlign: '-2px' }} />{' '}
              {getStoreStatusInfo(store).label}
            </span>
          </div>
          <div>
            <span className="aura-settings__ro-k">Calificación</span>
            <span className="aura-settings__ro-v">
              {Number(store.rating ?? 5).toFixed(1)} ({store.reviews_count ?? 0} reseñas)
            </span>
          </div>
          <div>
            <span className="aura-settings__ro-k">Plan</span>
            <span className="aura-settings__ro-v">{store.plan_tier || 'Fundador'}</span>
          </div>
        </div>

        <p className="aura-settings__hint">
          Estos datos protegen la confianza del comprador y no pueden alterarse desde el panel. Para corregir nombre legal o RIF, contacta a soporte Aura.
        </p>
      </div>
    </div>
  );
}
