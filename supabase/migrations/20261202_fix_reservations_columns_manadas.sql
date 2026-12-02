-- Asegura las columnas usadas por el trigger de desbloqueo de Manadas y Mis Pases
ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS user_id UUID,
  ADD COLUMN IF NOT EXISTS product_name TEXT,
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS payment_type TEXT DEFAULT 'reserva_3h',
  ADD COLUMN IF NOT EXISTS unlock_fee_usd NUMERIC(10, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS store_pay_balance_usd NUMERIC(10, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS aura_fee_mode TEXT;
