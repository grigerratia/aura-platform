-- ==============================================================================
-- AURA PLATFORM - CONFIGURACIÓN DINÁMICA DE TARIFAS Y CAMPAÑAS (MASTER HQ)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.aura_platform_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  aura_fee_rate NUMERIC(6,4) NOT NULL DEFAULT 0.0400,
  aura_fee_min_usd NUMERIC(10,2) NOT NULL DEFAULT 0.50,
  aura_fee_max_usd NUMERIC(10,2) NOT NULL DEFAULT 25.00,
  store_deposit_rate NUMERIC(6,4) NOT NULL DEFAULT 0.3000,
  manada_fee_rate NUMERIC(6,4) NOT NULL DEFAULT 0.0300,
  campaign_active BOOLEAN NOT NULL DEFAULT FALSE,
  campaign_name TEXT,
  campaign_aura_fee_rate NUMERIC(6,4),
  campaign_aura_fee_min_usd NUMERIC(10,2),
  campaign_aura_fee_max_usd NUMERIC(10,2),
  campaign_manada_fee_rate NUMERIC(6,4),
  campaign_starts_at TIMESTAMPTZ,
  campaign_ends_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.aura_platform_settings (
  id,
  aura_fee_rate,
  aura_fee_min_usd,
  aura_fee_max_usd,
  store_deposit_rate,
  manada_fee_rate,
  campaign_active
)
VALUES ('default', 0.0400, 0.50, 25.00, 0.3000, 0.0300, FALSE)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.aura_platform_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura publica de aura_platform_settings" ON public.aura_platform_settings;
CREATE POLICY "Lectura publica de aura_platform_settings"
  ON public.aura_platform_settings FOR SELECT TO public USING (true);
