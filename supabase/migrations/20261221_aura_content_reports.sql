-- ============================================================================
-- AURA: Sistema de Reportes de Contenido (Cumplimiento UGC Google Play)
-- Permite a compradores y visitantes reportar productos o tiendas engañosas,
-- falsificadas u ofensivas para moderación en Aura Master HQ.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.content_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL CHECK (target_type IN ('product', 'store')),
  target_id TEXT NOT NULL,
  target_name TEXT,
  store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (
    reason IN (
      'wrong_price_or_stock',
      'prohibited_item',
      'fake_or_scam',
      'offensive_content',
      'other'
    )
  ),
  details TEXT,
  reporter_user_id UUID,
  reporter_contact TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (
    status IN ('OPEN', 'REVIEWED', 'RESOLVED', 'DISMISSED')
  ),
  admin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_content_reports_status_created
  ON public.content_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_content_reports_store_id
  ON public.content_reports (store_id);

-- Bloquear acceso directo desde anon/authenticated; todo pasa por /api/reports y /api/master/reports
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.content_reports FROM anon, authenticated;
GRANT ALL ON TABLE public.content_reports TO service_role;
