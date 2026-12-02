-- ==============================================================================
-- AURA PLATFORM - LISTA DE ESPERA REAL Y NOTIFICACION AUTOMATICA DE RESTOCK
-- 1. Tabla dedicada product_waitlist (separada de reservations)
-- 2. Trigger automatico en store_products cuando el producto vuelve a tener stock
-- 3. Habilitacion en Supabase Realtime y politicas RLS
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.product_waitlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID,
  store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
  store_product_id UUID REFERENCES public.store_products(id) ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  store_name TEXT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  selected_size TEXT DEFAULT 'Única',
  frozen_price_usd NUMERIC(10, 2) DEFAULT 0,
  is_vip BOOLEAN DEFAULT false,
  status TEXT NOT NULL DEFAULT 'WAITING'
    CHECK (status IN ('WAITING', 'NOTIFIED', 'SEEN', 'CONVERTED', 'CANCELLED')),
  notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_waitlist_store_product_status
  ON public.product_waitlist(store_id, product_id, status);
CREATE INDEX IF NOT EXISTS idx_waitlist_sp_id_status
  ON public.product_waitlist(store_product_id, status);
CREATE INDEX IF NOT EXISTS idx_waitlist_user_status
  ON public.product_waitlist(user_id, status);
CREATE INDEX IF NOT EXISTS idx_waitlist_phone_status
  ON public.product_waitlist(customer_phone, status);

-- Habilitar Realtime para avisar al comprador en vivo sin polling
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.product_waitlist;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
  END;
END $$;

-- RLS
ALTER TABLE public.product_waitlist ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura de lista de espera" ON public.product_waitlist;
CREATE POLICY "Lectura de lista de espera"
  ON public.product_waitlist FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Insertar en lista de espera" ON public.product_waitlist;
CREATE POLICY "Insertar en lista de espera"
  ON public.product_waitlist FOR INSERT
  WITH CHECK (true);

DROP POLICY IF EXISTS "Actualizar estado de lista de espera" ON public.product_waitlist;
CREATE POLICY "Actualizar estado de lista de espera"
  ON public.product_waitlist FOR UPDATE
  USING (true) WITH CHECK (true);

GRANT ALL ON public.product_waitlist TO authenticated, anon;

-- Trigger automatico: al reactivar un producto o subir stock de 0 a > 0, notifica a los clientes en espera
CREATE OR REPLACE FUNCTION public.notify_waitlist_on_restock()
RETURNS trigger AS $$
BEGIN
  IF NEW.is_active = true
     AND COALESCE(NEW.stock, 0) > 0
     AND (OLD.is_active = false OR COALESCE(OLD.stock, 0) <= 0) THEN
    UPDATE public.product_waitlist
    SET
      status = 'NOTIFIED',
      notified_at = NOW()
    WHERE status = 'WAITING'
      AND (
        store_product_id = NEW.id
        OR (store_id = NEW.store_id AND product_id = NEW.product_id)
      );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_notify_waitlist_on_restock ON public.store_products;
CREATE TRIGGER trg_notify_waitlist_on_restock
  AFTER UPDATE ON public.store_products
  FOR EACH ROW EXECUTE FUNCTION public.notify_waitlist_on_restock();
