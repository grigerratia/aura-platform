'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import {
  Flag,
  CheckCircle2,
  XCircle,
  Ban,
  RefreshCw,
  ExternalLink,
  AlertTriangle,
  Store,
  Package,
} from 'lucide-react';

interface ContentReport {
  id: string;
  target_type: 'product' | 'store';
  target_id: string;
  target_name: string | null;
  store_id: string | null;
  reason: string;
  details: string | null;
  reporter_contact: string | null;
  status: 'OPEN' | 'REVIEWED' | 'RESOLVED' | 'DISMISSED';
  admin_notes: string | null;
  created_at: string;
  resolved_at: string | null;
  stores?: {
    id: string;
    name: string;
    slug: string;
    city?: string;
    zone?: string;
    verification_status?: string;
  } | null;
}

const REASON_LABELS: Record<string, string> = {
  wrong_price_or_stock: 'Precio o stock engañoso',
  prohibited_item: 'Artículo prohibido / falsificado',
  fake_or_scam: 'Posible estafa o tienda falsa',
  offensive_content: 'Contenido ofensivo / inapropiado',
  other: 'Otro motivo',
};

const STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  OPEN: { label: 'Abierto', tone: 'ui-mtag--coral' },
  REVIEWED: { label: 'En revisión', tone: 'ui-mtag--sun' },
  RESOLVED: { label: 'Resuelto', tone: 'ui-mtag--aurora' },
  DISMISSED: { label: 'Descartado', tone: 'ui-mtag--soft' },
};

export default function TabReports({ onRefresh }: { onRefresh?: () => void }) {
  const { toast, confirm } = useFeedback();
  const [reports, setReports] = useState<ContentReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [filter, setFilter] = useState<'OPEN' | 'ALL'>('OPEN');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/master/reports', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Error cargando reportes');
      setReports(Array.isArray(data.reports) ? data.reports : []);
      setNeedsMigration(Boolean(data.needsMigration));
    } catch (err: any) {
      toast.error(err?.message || 'No se pudieron cargar los reportes.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleUpdateStatus = async (
    report: ContentReport,
    status: 'RESOLVED' | 'DISMISSED' | 'OPEN',
    suspendStore = false
  ) => {
    if (suspendStore) {
      const ok = await confirm({
        title: '¿Suspender tienda reportada?',
        message: `Esto marcará el reporte como resuelto y suspenderá inmediatamente la vitrina "${
          report.stores?.name || report.target_name || 'seleccionada'
        }" del catálogo público.`,
        confirmText: 'Sí, suspender tienda',
        danger: true,
      });
      if (!ok) return;
    }

    setBusyId(report.id);
    try {
      const res = await fetch('/api/master/reports', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportId: report.id,
          status,
          suspendStore,
          storeId: report.store_id || report.stores?.id || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Error actualizando reporte');
      toast.success(
        suspendStore
          ? 'Reporte resuelto y tienda suspendida.'
          : status === 'RESOLVED'
          ? 'Reporte marcado como resuelto.'
          : status === 'DISMISSED'
          ? 'Reporte descartado.'
          : 'Reporte reabierto.'
      );
      await loadReports();
      onRefresh?.();
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo actualizar el reporte.');
    } finally {
      setBusyId(null);
    }
  };

  const openCount = reports.filter((r) => r.status === 'OPEN').length;
  const visibleReports =
    filter === 'OPEN' ? reports.filter((r) => r.status === 'OPEN') : reports;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: '#2f3740' }}>
            Moderación y Reportes
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#6c7682' }}>
            Reportes enviados por usuarios sobre productos o tiendas (política UGC de Google Play).
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            onClick={() => setFilter('OPEN')}
            className={`ui-btn ui-btn--sm ${filter === 'OPEN' ? 'ui-btn--celestial' : 'ui-btn--soft'}`}
          >
            Abiertos ({openCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('ALL')}
            className={`ui-btn ui-btn--sm ${filter === 'ALL' ? 'ui-btn--celestial' : 'ui-btn--soft'}`}
          >
            Todos ({reports.length})
          </button>
          <button
            type="button"
            onClick={loadReports}
            disabled={loading}
            className="ui-btn ui-btn--sm ui-btn--soft"
            aria-label="Actualizar"
          >
            <RefreshCw size={14} className={loading ? 'ui-spin' : ''} />
          </button>
        </div>
      </header>

      {needsMigration && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '1rem 1.15rem',
            borderRadius: 14,
            background: '#fef3e2',
            border: '1px solid rgba(242, 151, 24, 0.35)',
            color: '#a86106',
            fontSize: '0.85rem',
          }}
        >
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Migración SQL pendiente:</strong> ejecuta{' '}
            <code>supabase/migrations/20261221_aura_content_reports.sql</code> en el SQL Editor de
            Supabase para activar la tabla <code>content_reports</code>.
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ padding: '2.5rem', textAlign: 'center', color: '#6c7682', fontSize: '0.9rem' }}>
          Cargando reportes...
        </div>
      ) : visibleReports.length === 0 ? (
        <div
          style={{
            padding: '2.5rem 1.5rem',
            textAlign: 'center',
            background: '#ffffff',
            border: '1px solid rgba(47, 55, 64, 0.08)',
            borderRadius: 16,
            color: '#6c7682',
          }}
        >
          <Flag size={26} style={{ margin: '0 auto 8px', opacity: 0.45 }} />
          <p style={{ margin: 0, fontWeight: 700, color: '#2f3740' }}>
            {filter === 'OPEN' ? 'Sin reportes abiertos' : 'Aún no hay reportes registrados'}
          </p>
          <p style={{ margin: '4px 0 0', fontSize: '0.82rem' }}>
            Cuando un usuario reporte un producto o tienda aparecerá aquí para tu revisión.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {visibleReports.map((r) => {
            const st = STATUS_LABELS[r.status] || STATUS_LABELS.OPEN;
            const isBusy = busyId === r.id;
            const targetHref =
              r.target_type === 'product'
                ? `/producto/${encodeURIComponent(r.target_id)}${r.store_id ? `?store=${encodeURIComponent(r.store_id)}` : ''}`
                : r.stores?.slug
                ? `/${r.stores.slug}`
                : null;

            return (
              <div
                key={r.id}
                style={{
                  background: '#ffffff',
                  border: '1px solid rgba(47, 55, 64, 0.1)',
                  borderRadius: 16,
                  padding: '1.15rem 1.25rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className={`ui-mtag ${st.tone}`}>{st.label}</span>
                      <span
                        className="ui-mtag ui-mtag--soft"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        {r.target_type === 'product' ? <Package size={11} /> : <Store size={11} />}
                        {r.target_type === 'product' ? 'Producto' : 'Tienda'}
                      </span>
                      <strong style={{ fontSize: '0.92rem', color: '#2f3740' }}>
                        {REASON_LABELS[r.reason] || r.reason}
                      </strong>
                    </div>

                    <div style={{ fontSize: '0.85rem', color: '#4c5662' }}>
                      <strong>Objetivo:</strong> {r.target_name || r.target_id}
                      {r.stores?.name ? ` · Tienda: ${r.stores.name}` : ''}
                    </div>
                  </div>

                  <div style={{ fontSize: '0.76rem', color: '#8f98a3' }}>
                    {new Date(r.created_at).toLocaleString('es-VE')}
                  </div>
                </div>

                {r.details && (
                  <p
                    style={{
                      margin: 0,
                      padding: '0.65rem 0.85rem',
                      borderRadius: 10,
                      background: '#f7f6f2',
                      fontSize: '0.84rem',
                      color: '#2f3740',
                      lineHeight: 1.5,
                    }}
                  >
                    {r.details}
                  </p>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.65rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: '0.78rem', color: '#6c7682' }}>
                    {r.reporter_contact && <span>Contacto: {r.reporter_contact}</span>}
                    {targetHref && (
                      <Link
                        href={targetHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          color: '#1b69a1',
                          fontWeight: 700,
                        }}
                      >
                        <span>Ver publicación</span>
                        <ExternalLink size={12} />
                      </Link>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {r.status === 'OPEN' ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateStatus(r, 'RESOLVED')}
                          className="ui-btn ui-btn--sm ui-btn--aurora"
                        >
                          <CheckCircle2 size={13} />
                          <span>Resolver</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateStatus(r, 'DISMISSED')}
                          className="ui-btn ui-btn--sm ui-btn--soft"
                        >
                          <XCircle size={13} />
                          <span>Descartar</span>
                        </button>
                        {(r.store_id || r.stores?.id) &&
                          r.stores?.verification_status !== 'SUSPENDED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleUpdateStatus(r, 'RESOLVED', true)}
                              className="ui-btn ui-btn--sm"
                              style={{
                                background: '#fdecec',
                                color: '#a83c45',
                                border: '1px solid rgba(168, 60, 69, 0.2)',
                              }}
                            >
                              <Ban size={13} />
                              <span>Suspender tienda</span>
                            </button>
                          )}
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateStatus(r, 'OPEN')}
                        className="ui-btn ui-btn--sm ui-btn--soft"
                      >
                        Reabrir
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
