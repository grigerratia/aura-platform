-- ==============================================================================
-- AURA PLATFORM - SPIDI SPLIT NATIVO (UN SOLO PAGO CON REPARTO AUTOMÁTICO)
-- 1. Credenciales de receptor SPIDI por tienda (rcv_...)
-- 2. Desglose de split, comprobante y liquidaciones en spidi_transactions
-- 3. Trazabilidad de sesión única y comprobante en reservations
-- ==============================================================================

-- 1. Columnas de Partner / Receptor Split en stores
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS spidi_partner_id TEXT,
  ADD COLUMN IF NOT EXISTS spidi_short_name TEXT,
  ADD COLUMN IF NOT EXISTS spidi_bank_account_id TEXT,
  ADD COLUMN IF NOT EXISTS spidi_recipient_agreement_id TEXT,
  ADD COLUMN IF NOT EXISTS spidi_onboarded_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_stores_spidi_recipient_agreement_id
  ON public.stores(spidi_recipient_agreement_id);

-- 2. Ampliar spidi_transactions para fase 'split_payment', comprobante y liquidación
ALTER TABLE public.spidi_transactions
  ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS split_recipient_agreement_id TEXT,
  ADD COLUMN IF NOT EXISTS store_amount_usd NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS aura_fee_usd NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS spidi_transaction_url TEXT,
  ADD COLUMN IF NOT EXISTS receiver_credits JSONB,
  ADD COLUMN IF NOT EXISTS receiver_credits_summary JSONB;

ALTER TABLE public.spidi_transactions
  DROP CONSTRAINT IF EXISTS spidi_transactions_phase_check;
ALTER TABLE public.spidi_transactions
  ADD CONSTRAINT spidi_transactions_phase_check
  CHECK (phase IS NULL OR phase IN ('aura_fee', 'store_payment', 'split_payment'));

-- 3. Enlace de sesión única y URL de comprobante oficial en reservations
ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS spidi_split_session_id TEXT,
  ADD COLUMN IF NOT EXISTS spidi_split_status TEXT,
  ADD COLUMN IF NOT EXISTS spidi_transaction_url TEXT;

CREATE INDEX IF NOT EXISTS idx_reservations_spidi_split_session_id
  ON public.reservations(spidi_split_session_id);
