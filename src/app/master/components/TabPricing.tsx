'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { SlidersHorizontal, Calendar, Save, RotateCcw, Loader2, Tag } from 'lucide-react';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import {
  DEFAULT_PRICING_CONFIG,
  computeSplitBreakdownWithConfig,
  resolveEffectivePricing,
  type PlatformPricingConfig,
} from '@/lib/pricingConfig';
import './TabPricing.css';

const PREVIEW_TICKETS = [10, 25, 50, 100, 250, 400, 500, 625, 800, 1000];

const CAMPAIGN_PRESETS = [
  {
    label: 'Black Friday (2% · tope $12)',
    name: 'Black Friday',
    ratePct: '2',
    minUsd: '0.50',
    maxUsd: '12',
    circuloPct: '2',
  },
  {
    label: 'Navidad (2.5% · tope $15)',
    name: 'Navidad Aura',
    ratePct: '2.5',
    minUsd: '0.50',
    maxUsd: '15',
    circuloPct: '2',
  },
  {
    label: 'Día de las Madres (2.5% · tope $15)',
    name: 'Día de las Madres',
    ratePct: '2.5',
    minUsd: '0.50',
    maxUsd: '15',
    circuloPct: '2.5',
  },
  {
    label: 'Lanzamiento (1.5% · tope $8)',
    name: 'Promo Lanzamiento',
    ratePct: '1.5',
    minUsd: '0.50',
    maxUsd: '8',
    circuloPct: '1.5',
  },
];

function isoToLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(val: string): string | null {
  if (!val.trim()) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export default function TabPricing() {
  const { toast } = useFeedback();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Campos estándar (en % legible para el administrador)
  const [ratePct, setRatePct] = useState('4');
  const [minUsd, setMinUsd] = useState('0.50');
  const [maxUsd, setMaxUsd] = useState('25');
  const [depositPct, setDepositPct] = useState('30');
  const [circuloPct, setCirculoPct] = useState('3');

  // Campos de campaña temporal
  const [campaignActive, setCampaignActive] = useState(false);
  const [campaignName, setCampaignName] = useState('');
  const [campaignRatePct, setCampaignRatePct] = useState('');
  const [campaignMinUsd, setCampaignMinUsd] = useState('');
  const [campaignMaxUsd, setCampaignMaxUsd] = useState('');
  const [campaignCirculoPct, setCampaignCirculoPct] = useState('');
  const [campaignStartsAt, setCampaignStartsAt] = useState('');
  const [campaignEndsAt, setCampaignEndsAt] = useState('');

  const applyConfigToForm = (cfg: PlatformPricingConfig) => {
    setRatePct(String(Number((cfg.aura_fee_rate * 100).toFixed(2))));
    setMinUsd(String(Number(cfg.aura_fee_min_usd.toFixed(2))));
    setMaxUsd(String(Number(cfg.aura_fee_max_usd.toFixed(2))));
    setDepositPct(String(Number((cfg.store_deposit_rate * 100).toFixed(2))));
    setCirculoPct(String(Number((cfg.circulo_fee_rate * 100).toFixed(2))));

    setCampaignActive(Boolean(cfg.campaign_active));
    setCampaignName(cfg.campaign_name || '');
    setCampaignRatePct(
      cfg.campaign_aura_fee_rate !== null
        ? String(Number((cfg.campaign_aura_fee_rate * 100).toFixed(2)))
        : ''
    );
    setCampaignMinUsd(
      cfg.campaign_aura_fee_min_usd !== null
        ? String(Number(cfg.campaign_aura_fee_min_usd.toFixed(2)))
        : ''
    );
    setCampaignMaxUsd(
      cfg.campaign_aura_fee_max_usd !== null
        ? String(Number(cfg.campaign_aura_fee_max_usd.toFixed(2)))
        : ''
    );
    setCampaignCirculoPct(
      cfg.campaign_circulo_fee_rate !== null
        ? String(Number((cfg.campaign_circulo_fee_rate * 100).toFixed(2)))
        : ''
    );
    setCampaignStartsAt(isoToLocalInput(cfg.campaign_starts_at));
    setCampaignEndsAt(isoToLocalInput(cfg.campaign_ends_at));
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/settings/pricing', { cache: 'no-store' });
        if (res.ok && active) {
          const data = await res.json();
          if (data?.config) applyConfigToForm(data.config);
        }
      } catch {
        toast.error('No se pudo cargar la configuración de tarifas.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [toast]);

  const draftConfig: PlatformPricingConfig = useMemo(() => {
    const parsePct = (val: string, fallback: number) => {
      const n = Number(val);
      return Number.isFinite(n) ? n / 100 : fallback;
    };
    const parseOptPct = (val: string): number | null => {
      if (!val.trim()) return null;
      const n = Number(val);
      return Number.isFinite(n) ? n / 100 : null;
    };
    const parseOptNum = (val: string): number | null => {
      if (!val.trim()) return null;
      const n = Number(val);
      return Number.isFinite(n) ? n : null;
    };

    return {
      aura_fee_rate: parsePct(ratePct, DEFAULT_PRICING_CONFIG.aura_fee_rate),
      aura_fee_min_usd: Number(minUsd) || DEFAULT_PRICING_CONFIG.aura_fee_min_usd,
      aura_fee_max_usd: Number(maxUsd) || DEFAULT_PRICING_CONFIG.aura_fee_max_usd,
      store_deposit_rate: parsePct(depositPct, DEFAULT_PRICING_CONFIG.store_deposit_rate),
      circulo_fee_rate: parsePct(circuloPct, DEFAULT_PRICING_CONFIG.circulo_fee_rate),
      campaign_active: campaignActive,
      campaign_name: campaignName.trim() || null,
      campaign_aura_fee_rate: parseOptPct(campaignRatePct),
      campaign_aura_fee_min_usd: parseOptNum(campaignMinUsd),
      campaign_aura_fee_max_usd: parseOptNum(campaignMaxUsd),
      campaign_circulo_fee_rate: parseOptPct(campaignCirculoPct),
      campaign_starts_at: localInputToIso(campaignStartsAt),
      campaign_ends_at: localInputToIso(campaignEndsAt),
    };
  }, [
    ratePct,
    minUsd,
    maxUsd,
    depositPct,
    circuloPct,
    campaignActive,
    campaignName,
    campaignRatePct,
    campaignMinUsd,
    campaignMaxUsd,
    campaignCirculoPct,
    campaignStartsAt,
    campaignEndsAt,
  ]);

  const effectivePreview = useMemo(() => resolveEffectivePricing(draftConfig), [draftConfig]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/settings/pricing', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draftConfig),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'Error guardando tarifas.');
      }
      applyConfigToForm(data.config);
      toast.success('Tarifas y campañas actualizadas en vivo.');
    } catch (err: any) {
      toast.error(err?.message || 'No se pudieron guardar las tarifas.');
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreDefaults = () => {
    applyConfigToForm(DEFAULT_PRICING_CONFIG);
  };

  if (loading) {
    return (
      <div className="aura-pricing__card">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#475569' }}>
          <Loader2 size={16} className="ui-spin" />
          Cargando configuración de tarifas...
        </span>
      </div>
    );
  }

  return (
    <form className="aura-pricing" onSubmit={handleSave}>
      <div className="aura-pricing__header">
        <div>
          <h2 className="aura-pricing__title">Tarifas y Campañas</h2>
          <p className="aura-pricing__sub">
            Controla el margen de Aura en pagos SPIDI Split y programa descuentos por temporada sin tocar código.
          </p>
        </div>

        <div
          className={`aura-pricing__status ${
            effectivePreview.isCampaignActive ? 'aura-pricing__status--promo' : ''
          }`}
        >
          <Tag size={14} />
          <span>
            {effectivePreview.isCampaignActive
              ? `Vigente: ${effectivePreview.activeCampaignName} (${(effectivePreview.auraFeeRate * 100).toFixed(1)}% · tope $${effectivePreview.auraFeeMaxUsd.toFixed(2)})`
              : `Vigente: Estándar (${(effectivePreview.auraFeeRate * 100).toFixed(1)}% · tope $${effectivePreview.auraFeeMaxUsd.toFixed(2)})`}
          </span>
        </div>
      </div>

      <div className="aura-pricing__grid">
        {/* Tarifa estándar */}
        <section className="aura-pricing__card">
          <div className="aura-pricing__card-head">
            <h3 className="aura-pricing__card-title">
              <SlidersHorizontal size={16} />
              <span>Tarifa estándar</span>
            </h3>
          </div>

          <div className="aura-pricing__fields">
            <div className="aura-pricing__field">
              <label className="aura-pricing__label">Comisión Aura (%)</label>
              <input
                type="number"
                step="0.1"
                min="0.5"
                max="25"
                required
                value={ratePct}
                onChange={(e) => setRatePct(e.target.value)}
                className="aura-pricing__input"
              />
              <span className="aura-pricing__hint">Sumada al precio base en SPIDI</span>
            </div>

            <div className="aura-pricing__field">
              <label className="aura-pricing__label">Inicial Apartado 7d (%)</label>
              <input
                type="number"
                step="1"
                min="10"
                max="80"
                required
                value={depositPct}
                onChange={(e) => setDepositPct(e.target.value)}
                className="aura-pricing__input"
              />
              <span className="aura-pricing__hint">% que recibe la tienda al apartar</span>
            </div>

            <div className="aura-pricing__field">
              <label className="aura-pricing__label">Piso mínimo Aura ($)</label>
              <input
                type="number"
                step="0.1"
                min="0.5"
                max="50"
                required
                value={minUsd}
                onChange={(e) => setMinUsd(e.target.value)}
                className="aura-pricing__input"
              />
              <span className="aura-pricing__hint">Mínimo $0.50 (regla SPIDI)</span>
            </div>

            <div className="aura-pricing__field">
              <label className="aura-pricing__label">Tope máximo Aura ($)</label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                max="500"
                required
                value={maxUsd}
                onChange={(e) => setMaxUsd(e.target.value)}
                className="aura-pricing__input"
              />
              <span className="aura-pricing__hint">Frena el recargo en equipos caros</span>
            </div>

            <div className="aura-pricing__field aura-pricing__field--full">
              <label className="aura-pricing__label">Comisión Circulos (%)</label>
              <input
                type="number"
                step="0.1"
                min="0.5"
                max="15"
                required
                value={circuloPct}
                onChange={(e) => setCirculoPct(e.target.value)}
                className="aura-pricing__input"
              />
              <span className="aura-pricing__hint">Tarifa de desbloqueo en compras grupales</span>
            </div>
          </div>
        </section>

        {/* Campaña temporal */}
        <section className="aura-pricing__card">
          <div className="aura-pricing__card-head">
            <h3 className="aura-pricing__card-title">
              <Calendar size={16} />
              <span>Campaña temporal</span>
            </h3>

            <label className="aura-pricing__toggle">
              <input
                type="checkbox"
                checked={campaignActive}
                onChange={(e) => setCampaignActive(e.target.checked)}
              />
              <span>Activa</span>
            </label>
          </div>

          <div className="aura-pricing__presets">
            {CAMPAIGN_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                className="aura-pricing__preset-btn"
                onClick={() => {
                  setCampaignActive(true);
                  setCampaignName(preset.name);
                  setCampaignRatePct(preset.ratePct);
                  setCampaignMinUsd(preset.minUsd);
                  setCampaignMaxUsd(preset.maxUsd);
                  setCampaignCirculoPct(preset.circuloPct);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="aura-pricing__fields">
            <div className="aura-pricing__field aura-pricing__field--full">
              <label className="aura-pricing__label">Nombre de campaña</label>
              <input
                type="text"
                placeholder="Ej. Black Friday 2026"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                className="aura-pricing__input"
              />
            </div>

            <div className="aura-pricing__field">
              <label className="aura-pricing__label">Comisión campaña (%)</label>
              <input
                type="number"
                step="0.1"
                min="0.5"
                max="25"
                placeholder={ratePct}
                value={campaignRatePct}
                onChange={(e) => setCampaignRatePct(e.target.value)}
                className="aura-pricing__input"
              />
            </div>

            <div className="aura-pricing__field">
              <label className="aura-pricing__label">Tope campaña ($)</label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                max="500"
                placeholder={maxUsd}
                value={campaignMaxUsd}
                onChange={(e) => setCampaignMaxUsd(e.target.value)}
                className="aura-pricing__input"
              />
            </div>

            <div className="aura-pricing__field">
              <label className="aura-pricing__label">Inicio (opcional)</label>
              <input
                type="datetime-local"
                value={campaignStartsAt}
                onChange={(e) => setCampaignStartsAt(e.target.value)}
                className="aura-pricing__input"
              />
            </div>

            <div className="aura-pricing__field">
              <label className="aura-pricing__label">Fin automático (opcional)</label>
              <input
                type="datetime-local"
                value={campaignEndsAt}
                onChange={(e) => setCampaignEndsAt(e.target.value)}
                className="aura-pricing__input"
              />
            </div>
          </div>
          <span className="aura-pricing__hint">
            Si colocas fecha de fin, al vencer el plazo Aura regresa automáticamente a la tarifa estándar.
          </span>
        </section>
      </div>

      <div className="aura-pricing__actions">
        <button
          type="button"
          onClick={handleRestoreDefaults}
          disabled={saving}
          className="aura-pricing__btn aura-pricing__btn--secondary"
        >
          <RotateCcw size={15} />
          <span>Restaurar valores base</span>
        </button>
        <button
          type="submit"
          disabled={saving}
          className="aura-pricing__btn aura-pricing__btn--primary"
        >
          {saving ? <Loader2 size={15} className="ui-spin" /> : <Save size={15} />}
          <span>{saving ? 'Guardando...' : 'Guardar tarifas'}</span>
        </button>
      </div>

      {/* Simulador en vivo */}
      <section className="aura-pricing__card">
        <div className="aura-pricing__card-head">
          <h3 className="aura-pricing__card-title">Simulador exacto (con la tarifa vigente arriba)</h3>
          <span className="aura-pricing__hint">La tienda recibe siempre el 100% de su precio base</span>
        </div>

        <div className="aura-pricing__table-wrap">
          <table className="aura-pricing__table">
            <thead>
              <tr>
                <th>Precio tienda</th>
                <th>Apartado SPIDI</th>
                <th>Va a tienda</th>
                <th>Va a Aura</th>
                <th>Saldo en caja</th>
                <th>Pago total SPIDI</th>
              </tr>
            </thead>
            <tbody>
              {PREVIEW_TICKETS.map((price) => {
                const dep = computeSplitBreakdownWithConfig(price, 'deposit_35', effectivePreview);
                const full = computeSplitBreakdownWithConfig(price, 'full_100', effectivePreview);
                return (
                  <tr key={price}>
                    <td>${price.toFixed(2)}</td>
                    <td>${dep.totalUsd.toFixed(2)}</td>
                    <td className="aura-pricing__val-store">${dep.storeAmountUsd.toFixed(2)}</td>
                    <td className="aura-pricing__val-aura">${dep.auraFeeUsd.toFixed(2)}</td>
                    <td>${dep.remainingBalanceUsd.toFixed(2)}</td>
                    <td>${full.totalUsd.toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </form>
  );
}
