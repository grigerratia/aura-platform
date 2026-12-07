-- ==============================================================================
-- AURA PLATFORM - PUNTOS AURA (0..PLATINO), BILLETERA EN SERVIDOR Y SPIDI CRIPTO
-- ==============================================================================

-- 1. Campos operativos SPIDI exigidos para soporte cripto y auditoría de método
ALTER TABLE public.spidi_transactions
  ADD COLUMN IF NOT EXISTS payment_method TEXT,
  ADD COLUMN IF NOT EXISTS crypto_order_id TEXT;

CREATE INDEX IF NOT EXISTS idx_spidi_transactions_crypto_order_id
  ON public.spidi_transactions(crypto_order_id)
  WHERE crypto_order_id IS NOT NULL;

-- 2. Nuevo valor inicial honesto para cuentas nuevas: 0 Puntos Aura (Nivel Bronce)
ALTER TABLE public.profiles
  ALTER COLUMN trust_score SET DEFAULT 0;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS no_show_count_30d INTEGER NOT NULL DEFAULT 0;

-- 3. Historial auditable e idempotente de Puntos Aura
CREATE TABLE IF NOT EXISTS public.aura_point_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  points_delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  description TEXT,
  reference_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_aura_point_events_user_created
  ON public.aura_point_events(user_id, created_at DESC);

ALTER TABLE public.aura_point_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuario lee sus propios puntos Aura" ON public.aura_point_events;
CREATE POLICY "Usuario lee sus propios puntos Aura"
  ON public.aura_point_events FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- 4. Garantizar tabla wallet_transactions con lectura por dueño (escritura solo servidor)
CREATE TABLE IF NOT EXISTS public.wallet_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL,
  amount_usd NUMERIC(10,2) NOT NULL,
  type TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuario lee sus movimientos de billetera" ON public.wallet_transactions;
CREATE POLICY "Usuario lee sus movimientos de billetera"
  ON public.wallet_transactions FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
