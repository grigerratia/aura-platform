-- ==============================================================================
-- AURA PLATFORM - FASE 3: BLINDAJE INTEGRAL RLS, COLUMNAS PRIVADAS, STOCK ATÓMICO
-- Y PROTECCIÓN ANTI-CARRERA EN BILLETERA / RESEÑAS / CÍRCULOS / STORAGE
-- Fecha: 2026-12-21
-- 100% Idempotente: segura de ejecutar múltiples veces en Supabase SQL Editor.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. WALLET_TRANSACTIONS: eliminar políticas permisivas de octubre + reference_key
-- ------------------------------------------------------------------------------
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

-- Nombres exactos creados en 20261018_aura_v3_multirubro_monetizacion.sql que seguían vivos
DROP POLICY IF EXISTS "Usuarios pueden ver sus transacciones" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Inserción de transacciones de billetera" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Permitir lectura de wallet_transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Permitir insercion de wallet_transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Usuario lee sus propios movimientos de billetera" ON public.wallet_transactions;

CREATE POLICY "Usuario lee sus propios movimientos de billetera"
  ON public.wallet_transactions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.wallet_transactions FROM anon, authenticated;

ALTER TABLE public.wallet_transactions
  ADD COLUMN IF NOT EXISTS reference_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_transactions_reference_key
  ON public.wallet_transactions(reference_key)
  WHERE reference_key IS NOT NULL;

-- Reemplazar RPCs de billetera para soportar idempotencia atómica por p_reference_key
DROP FUNCTION IF EXISTS public.debit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.debit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.debit_wallet_atomic(
  p_user_id UUID,
  p_reservation_id UUID,
  p_amount_usd NUMERIC,
  p_type TEXT,
  p_description TEXT,
  p_reference_key TEXT DEFAULT NULL
)
RETURNS TABLE (ok BOOLEAN, applied BOOLEAN, new_balance NUMERIC, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current NUMERIC(10, 2);
  v_next NUMERIC(10, 2);
  v_amt NUMERIC(10, 2);
  v_ref TEXT;
  v_inserted UUID;
BEGIN
  v_amt := ROUND(COALESCE(p_amount_usd, 0)::numeric, 2);
  IF v_amt <= 0 THEN
    RETURN QUERY SELECT FALSE, FALSE, 0::numeric, 'Monto inválido para débito';
    RETURN;
  END IF;

  SELECT COALESCE(wallet_credit_usd, 0)
  INTO v_current
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, FALSE, 0::numeric, 'Perfil no encontrado';
    RETURN;
  END IF;

  v_ref := NULLIF(TRIM(COALESCE(p_reference_key, '')), '');
  IF v_ref IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.wallet_transactions WHERE reference_key = v_ref
  ) THEN
    RETURN QUERY SELECT TRUE, FALSE, v_current, NULL::TEXT;
    RETURN;
  END IF;

  IF v_current < v_amt THEN
    RETURN QUERY SELECT FALSE, FALSE, v_current, 'Saldo insuficiente en Billetera Aura';
    RETURN;
  END IF;

  INSERT INTO public.wallet_transactions (
    user_id, reservation_id, amount_usd, type, description, reference_key
  )
  VALUES (
    p_user_id, p_reservation_id, -v_amt,
    COALESCE(NULLIF(p_type, ''), 'APPLIED_TO_UNLOCK'),
    p_description,
    v_ref
  )
  ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_inserted;

  IF v_inserted IS NULL THEN
    RETURN QUERY SELECT TRUE, FALSE, v_current, NULL::TEXT;
    RETURN;
  END IF;

  v_next := ROUND((v_current - v_amt)::numeric, 2);

  UPDATE public.profiles
  SET wallet_credit_usd = v_next
  WHERE id = p_user_id;

  RETURN QUERY SELECT TRUE, TRUE, v_next, NULL::TEXT;
END;
$$;

DROP FUNCTION IF EXISTS public.credit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.credit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.credit_wallet_atomic(
  p_user_id UUID,
  p_reservation_id UUID,
  p_amount_usd NUMERIC,
  p_type TEXT,
  p_description TEXT,
  p_reference_key TEXT DEFAULT NULL
)
RETURNS TABLE (ok BOOLEAN, applied BOOLEAN, new_balance NUMERIC, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current NUMERIC(10, 2);
  v_next NUMERIC(10, 2);
  v_amt NUMERIC(10, 2);
  v_ref TEXT;
  v_inserted UUID;
BEGIN
  v_amt := ROUND(COALESCE(p_amount_usd, 0)::numeric, 2);
  IF v_amt <= 0 THEN
    RETURN QUERY SELECT FALSE, FALSE, 0::numeric, 'Monto inválido para crédito';
    RETURN;
  END IF;

  SELECT COALESCE(wallet_credit_usd, 0)
  INTO v_current
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, FALSE, 0::numeric, 'Perfil no encontrado';
    RETURN;
  END IF;

  v_ref := NULLIF(TRIM(COALESCE(p_reference_key, '')), '');
  IF v_ref IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.wallet_transactions WHERE reference_key = v_ref
  ) THEN
    RETURN QUERY SELECT TRUE, FALSE, v_current, NULL::TEXT;
    RETURN;
  END IF;

  INSERT INTO public.wallet_transactions (
    user_id, reservation_id, amount_usd, type, description, reference_key
  )
  VALUES (
    p_user_id, p_reservation_id, v_amt,
    COALESCE(NULLIF(p_type, ''), 'CREDIT_FROM_FIT_ISSUE'),
    p_description,
    v_ref
  )
  ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_inserted;

  IF v_inserted IS NULL THEN
    RETURN QUERY SELECT TRUE, FALSE, v_current, NULL::TEXT;
    RETURN;
  END IF;

  v_next := ROUND((v_current + v_amt)::numeric, 2);

  UPDATE public.profiles
  SET wallet_credit_usd = v_next
  WHERE id = p_user_id;

  RETURN QUERY SELECT TRUE, TRUE, v_next, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.debit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.credit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.debit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT) TO service_role;

-- ------------------------------------------------------------------------------
-- 2. STORES: bandera pública has_spidi_split + revocar SELECT de secretos (PIN, RIF, SPIDI)
-- ------------------------------------------------------------------------------
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS has_spidi_split BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.stores
SET has_spidi_split = (
  spidi_recipient_agreement_id IS NOT NULL
  AND length(trim(spidi_recipient_agreement_id)) > 0
);

CREATE OR REPLACE FUNCTION public.protect_store_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.verification_status := 'DRAFT_UNVERIFIED';
      NEW.subscription_status := 'TRIAL';
      NEW.ad_credits_usd := 0;
      NEW.encargo_quota_used := 0;
      NEW.spidi_partner_id := NULL;
      NEW.spidi_short_name := NULL;
      NEW.spidi_bank_account_id := NULL;
      NEW.spidi_recipient_agreement_id := NULL;
      NEW.spidi_onboarded_at := NULL;
      IF NEW.badges IS NOT NULL THEN
        NEW.badges := ARRAY(
          SELECT b FROM unnest(NEW.badges) AS b
          WHERE lower(b) NOT LIKE '%cashea%'
        );
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF OLD.owner_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'No autorizado para modificar esta tienda';
      END IF;
      NEW.owner_id := OLD.owner_id;
      NEW.verification_status := OLD.verification_status;
      NEW.plan_tier := OLD.plan_tier;
      NEW.subscription_status := OLD.subscription_status;
      NEW.ad_credits_usd := OLD.ad_credits_usd;
      NEW.spidi_partner_id := OLD.spidi_partner_id;
      NEW.spidi_short_name := OLD.spidi_short_name;
      NEW.spidi_bank_account_id := OLD.spidi_bank_account_id;
      NEW.spidi_recipient_agreement_id := OLD.spidi_recipient_agreement_id;
      NEW.spidi_onboarded_at := OLD.spidi_onboarded_at;
      -- Impedir que el cliente reinicie encargo_quota_used a 0 desde el navegador
      IF COALESCE(NEW.encargo_quota_used, 0) < COALESCE(OLD.encargo_quota_used, 0) THEN
        NEW.encargo_quota_used := COALESCE(OLD.encargo_quota_used, 0);
      END IF;
    END IF;
  END IF;

  -- Mantener has_spidi_split sincronizado siempre (incluso cuando actualiza service_role)
  NEW.has_spidi_split := (
    NEW.spidi_recipient_agreement_id IS NOT NULL
    AND length(trim(NEW.spidi_recipient_agreement_id)) > 0
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_store_sensitive_columns ON public.stores;
CREATE TRIGGER trg_protect_store_sensitive_columns
  BEFORE INSERT OR UPDATE ON public.stores
  FOR EACH ROW EXECUTE FUNCTION public.protect_store_sensitive_columns();

-- Bloquear lectura directa por PostgREST de columnas privadas de stores (cashier_access_pin, RIF, SPIDI, etc.)
DO $$
DECLARE
  public_cols TEXT;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ')
  INTO public_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'stores'
    AND column_name NOT IN (
      'cashier_access_pin',
      'rif',
      'rif_or_id_number',
      'pago_movil_info',
      'spidi_partner_id',
      'spidi_short_name',
      'spidi_bank_account_id',
      'spidi_recipient_agreement_id',
      'spidi_onboarded_at',
      'ad_credits_usd',
      'special_plan',
      'aura_plan_id'
    );

  IF public_cols IS NOT NULL THEN
    EXECUTE 'REVOKE SELECT ON public.stores FROM anon, authenticated';
    EXECUTE format('GRANT SELECT (%s) ON public.stores TO anon, authenticated', public_cols);
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 3. RESERVATIONS + RPCS ATÓMICOS DE INVENTARIO (STOCK HOLD & RESTORE)
-- ------------------------------------------------------------------------------
ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS stock_reserved BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir lectura de reservas" ON public.reservations;
DROP POLICY IF EXISTS "Permitir crear reservas" ON public.reservations;
DROP POLICY IF EXISTS "Permitir actualizar reservas" ON public.reservations;
DROP POLICY IF EXISTS "Lectura privada de reservas" ON public.reservations;

CREATE POLICY "Lectura privada de reservas"
  ON public.reservations
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = reservations.store_id
        AND s.owner_id = auth.uid()
    )
  );

REVOKE INSERT, UPDATE, DELETE ON public.reservations FROM anon, authenticated;

-- RPC atómico para descontar/apartar stock al confirmar disponibilidad
CREATE OR REPLACE FUNCTION public.reserve_store_product_stock(
  p_store_id UUID,
  p_product_id UUID,
  p_units INTEGER DEFAULT 1,
  p_force_deactivate BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (ok BOOLEAN, remaining_stock INTEGER, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_stock INTEGER;
  v_active BOOLEAN;
  v_units INTEGER;
  v_next INTEGER;
BEGIN
  v_units := GREATEST(1, COALESCE(p_units, 1));

  SELECT id, COALESCE(stock, 0)::integer, COALESCE(is_active, TRUE)
  INTO v_id, v_stock, v_active
  FROM public.store_products
  WHERE store_id = p_store_id
    AND product_id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 0, 'Producto no encontrado en inventario de la tienda';
    RETURN;
  END IF;

  IF NOT v_active OR v_stock < v_units THEN
    RETURN QUERY SELECT FALSE, GREATEST(0, v_stock), 'Stock insuficiente en estante';
    RETURN;
  END IF;

  v_next := CASE WHEN p_force_deactivate THEN 0 ELSE GREATEST(0, v_stock - v_units) END;

  UPDATE public.store_products
  SET
    stock = v_next,
    is_active = CASE WHEN v_next <= 0 OR p_force_deactivate THEN FALSE ELSE TRUE END
  WHERE id = v_id;

  RETURN QUERY SELECT TRUE, v_next, NULL::TEXT;
END;
$$;

-- RPC atómico para restaurar stock si una reserva con stock apartado vence o se cancela sin venta
CREATE OR REPLACE FUNCTION public.restore_store_product_stock(
  p_store_id UUID,
  p_product_id UUID,
  p_units INTEGER DEFAULT 1
)
RETURNS TABLE (ok BOOLEAN, new_stock INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_stock INTEGER;
  v_units INTEGER;
  v_next INTEGER;
BEGIN
  v_units := GREATEST(1, COALESCE(p_units, 1));

  SELECT id, GREATEST(0, COALESCE(stock, 0))::integer
  INTO v_id, v_stock
  FROM public.store_products
  WHERE store_id = p_store_id
    AND product_id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 0;
    RETURN;
  END IF;

  v_next := v_stock + v_units;

  UPDATE public.store_products
  SET
    stock = v_next,
    is_active = TRUE
  WHERE id = v_id;

  RETURN QUERY SELECT TRUE, v_next;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_store_product_stock(UUID, UUID, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restore_store_product_stock(UUID, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_store_product_stock(UUID, UUID, INTEGER, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.restore_store_product_stock(UUID, UUID, INTEGER) TO service_role;

-- ------------------------------------------------------------------------------
-- 4. PRODUCTS & STORE_PRODUCTS: solo el dueño de la tienda inserta/edita su catálogo
-- ------------------------------------------------------------------------------
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir insertar store_products" ON public.store_products;
DROP POLICY IF EXISTS "Permitir actualizar store_products" ON public.store_products;
DROP POLICY IF EXISTS "Permitir eliminar store_products" ON public.store_products;
DROP POLICY IF EXISTS "Solo dueno puede insertar en store_products" ON public.store_products;
DROP POLICY IF EXISTS "Solo dueno puede actualizar store_products" ON public.store_products;
DROP POLICY IF EXISTS "Solo dueno puede eliminar de store_products" ON public.store_products;

CREATE POLICY "Solo dueno puede insertar en store_products"
  ON public.store_products
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = store_products.store_id
        AND s.owner_id = auth.uid()
    )
  );

CREATE POLICY "Solo dueno puede actualizar store_products"
  ON public.store_products
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = store_products.store_id
        AND s.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = store_products.store_id
        AND s.owner_id = auth.uid()
    )
  );

CREATE POLICY "Solo dueno puede eliminar de store_products"
  ON public.store_products
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = store_products.store_id
        AND s.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Permitir insertar productos" ON public.products;
DROP POLICY IF EXISTS "Permitir actualizar productos" ON public.products;
DROP POLICY IF EXISTS "Permitir eliminar productos" ON public.products;
DROP POLICY IF EXISTS "Comerciantes autenticados crean productos" ON public.products;
DROP POLICY IF EXISTS "Solo dueno unico actualiza producto" ON public.products;

CREATE POLICY "Comerciantes autenticados crean productos"
  ON public.products
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.owner_id = auth.uid()
    )
  );

-- Un comercio solo puede editar la fila base de `products` si le pertenece en `store_products`
-- y ningún otro comercio distinto comparte ese mismo `product_id`.
CREATE POLICY "Solo dueno unico actualiza producto"
  ON public.products
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.store_products sp
      JOIN public.stores s ON s.id = sp.store_id
      WHERE sp.product_id = products.id
        AND s.owner_id = auth.uid()
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.store_products sp2
      JOIN public.stores s2 ON s2.id = sp2.store_id
      WHERE sp2.product_id = products.id
        AND s2.owner_id IS DISTINCT FROM auth.uid()
    )
  )
  WITH CHECK (TRUE);

REVOKE INSERT, UPDATE, DELETE ON public.products FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.store_products FROM anon;

-- ------------------------------------------------------------------------------
-- 5. STORAGE BUCKET product-images: bloquear SVG (XSS) y exigir sesión/propiedad
-- ------------------------------------------------------------------------------
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'product-images';

DROP POLICY IF EXISTS "product_images_insert" ON storage.objects;
DROP POLICY IF EXISTS "product_images_update" ON storage.objects;
DROP POLICY IF EXISTS "product_images_delete" ON storage.objects;

CREATE POLICY "product_images_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'product-images');

CREATE POLICY "product_images_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'product-images' AND owner = auth.uid())
  WITH CHECK (bucket_id = 'product-images' AND owner = auth.uid());

CREATE POLICY "product_images_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'product-images' AND owner = auth.uid());

-- ------------------------------------------------------------------------------
-- 6. STORE_REVIEWS & STORE_FAVORITES: bloquear reseñas anónimas/falsas
-- ------------------------------------------------------------------------------
ALTER TABLE public.store_reviews
  ADD COLUMN IF NOT EXISTS reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_store_reviews_reservation_id
  ON public.store_reviews(reservation_id)
  WHERE reservation_id IS NOT NULL;

DROP POLICY IF EXISTS "Permitir insertar store_reviews" ON public.store_reviews;
REVOKE INSERT, UPDATE, DELETE ON public.store_reviews FROM anon, authenticated;

DROP POLICY IF EXISTS "Permitir insertar store_favorites" ON public.store_favorites;
DROP POLICY IF EXISTS "Permitir eliminar store_favorites" ON public.store_favorites;
DROP POLICY IF EXISTS "Permitir lectura publica de store_favorites" ON public.store_favorites;
DROP POLICY IF EXISTS "Usuario gestiona sus favoritos" ON public.store_favorites;

CREATE POLICY "Usuario gestiona sus favoritos"
  ON public.store_favorites
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE INSERT, UPDATE, DELETE ON public.store_favorites FROM anon;

-- ------------------------------------------------------------------------------
-- 7. CÍRCULOS: auto-expirar salas vencidas, validar precios reales y ocultar PIN/teléfono
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_and_clean_circulo_group()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_blocked BOOLEAN;
  v_store RECORD;
  v_sp RECORD;
  v_prod RECORD;
  v_is_wholesale BOOLEAN;
  v_price NUMERIC(10, 2);
  v_min_units INTEGER;
BEGIN
  -- 1. Limpiar salas OPEN cuyo reloj de 48h ya expiró (libera producto y cupos de miembros)
  UPDATE public.circulo_members cm
  SET status = 'CANCELLED', updated_at = NOW()
  FROM public.circulo_groups cg
  WHERE cm.group_id = cg.id
    AND cg.status = 'OPEN'
    AND cg.expires_at <= NOW()
    AND cm.status = 'JOINED';

  UPDATE public.circulo_groups
  SET status = 'EXPIRED', updated_at = NOW()
  WHERE status = 'OPEN'
    AND expires_at <= NOW();

  -- 2. Si viene de usuario autenticado, validar bloqueo, tienda verificada y precio real al mayor
  IF auth.role() IN ('anon', 'authenticated') THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Inicia sesión para abrir un Círculo.';
    END IF;

    SELECT COALESCE(is_blocked, FALSE) INTO v_blocked
    FROM public.profiles
    WHERE id = auth.uid();

    IF COALESCE(v_blocked, FALSE) THEN
      RAISE EXCEPTION 'Tu cuenta está suspendida temporalmente.';
    END IF;

    SELECT id, name, verification_status INTO v_store
    FROM public.stores
    WHERE id = NEW.store_id;

    IF NOT FOUND OR COALESCE(UPPER(v_store.verification_status), '') <> 'VERIFIED' THEN
      RAISE EXCEPTION 'Esta tienda no se encuentra disponible para Círculos.';
    END IF;

    SELECT * INTO v_sp
    FROM public.store_products
    WHERE store_id = NEW.store_id
      AND product_id = NEW.product_id
      AND COALESCE(is_active, TRUE) = TRUE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Este producto no está activo en la tienda.';
    END IF;

    SELECT * INTO v_prod FROM public.products WHERE id = NEW.product_id;

    v_is_wholesale := COALESCE(v_sp.is_wholesale, FALSE)
      OR COALESCE((v_sp.metadata->>'is_wholesale')::boolean, FALSE)
      OR COALESCE(v_prod.is_wholesale, FALSE);

    IF NOT v_is_wholesale THEN
      RAISE EXCEPTION 'Este producto no tiene modalidad de Círculo mayorista habilitada.';
    END IF;

    v_price := COALESCE(
      NULLIF(v_sp.wholesale_price_usd, 0),
      NULLIF((v_sp.metadata->>'wholesale_price_usd')::numeric, 0),
      NULLIF(v_prod.wholesale_price_usd, 0)
    );
    v_min_units := GREATEST(
      2,
      COALESCE(
        NULLIF(v_sp.wholesale_min_units, 0),
        NULLIF((v_sp.metadata->>'wholesale_min_units')::integer, 0),
        NULLIF(v_prod.wholesale_min_units, 0),
        6
      )
    );

    IF v_price IS NULL OR v_price <= 0 THEN
      RAISE EXCEPTION 'Precio mayorista inválido en catálogo.';
    END IF;

    IF COALESCE(v_sp.stock, 0) < v_min_units THEN
      RAISE EXCEPTION 'La tienda no cuenta con suficientes unidades en inventario para este Círculo.';
    END IF;

    -- Forzar precio, meta y estado autoritativos del servidor (impide falsificar $0.01)
    NEW.wholesale_price_usd := ROUND(v_price::numeric, 2);
    NEW.regular_price_usd := ROUND(COALESCE(NULLIF(v_sp.price, 0), v_prod.price, v_price)::numeric, 2);
    NEW.target_units := v_min_units;
    NEW.current_units := 0;
    NEW.status := 'OPEN';
    NEW.store_name := v_store.name;
    NEW.product_name := COALESCE(v_prod.name, NEW.product_name);
    NEW.expires_at := NOW() + INTERVAL '48 hours';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_circulo_group ON public.circulo_groups;
CREATE TRIGGER trg_validate_circulo_group
  BEFORE INSERT ON public.circulo_groups
  FOR EACH ROW EXECUTE FUNCTION public.validate_and_clean_circulo_group();

-- Proteger columnas privadas (customer_phone y pin_code) en circulo_members
DO $$
DECLARE
  safe_member_cols TEXT;
BEGIN
  IF to_regclass('public.circulo_members') IS NOT NULL THEN
    SELECT string_agg(quote_ident(column_name), ', ')
    INTO safe_member_cols
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'circulo_members'
      AND column_name NOT IN ('customer_phone', 'pin_code');

    IF safe_member_cols IS NOT NULL THEN
      EXECUTE 'REVOKE SELECT ON public.circulo_members FROM anon, authenticated';
      EXECUTE format('GRANT SELECT (%s) ON public.circulo_members TO anon, authenticated', safe_member_cols);
    END IF;
  END IF;
END $$;

-- Actualizar sync_circulo_group_progress para descontar stock real al desbloquear el grupo
CREATE OR REPLACE FUNCTION public.sync_circulo_group_progress()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group_id UUID;
  v_total_units INTEGER;
  v_group RECORD;
  v_member RECORD;
  v_settings RECORD;
  v_fee_rate NUMERIC(6, 4);
  v_promo_live BOOLEAN;
  v_pin TEXT;
  v_attempts INTEGER;
  v_total_miembro NUMERIC(10, 2);
  v_aura_fee NUMERIC(10, 2);
  v_reserva_id UUID;
  v_etiqueta_variante TEXT;
  v_sp_id UUID;
  v_sp_stock INTEGER;
  v_next_stock INTEGER;
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF;
  v_group_id := COALESCE(NEW.group_id, OLD.group_id);

  SELECT * INTO v_group
  FROM public.circulo_groups
  WHERE id = v_group_id
  FOR UPDATE;

  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT COALESCE(SUM(units_requested), 0)::integer
  INTO v_total_units
  FROM public.circulo_members
  WHERE group_id = v_group_id AND status IN ('JOINED', 'CONFIRMED');

  UPDATE public.circulo_groups
  SET current_units = v_total_units, updated_at = NOW()
  WHERE id = v_group_id;

  IF v_group.status = 'OPEN' AND v_total_units >= v_group.target_units THEN
    -- Apartar stock grupal atómicamente si existe en store_products
    SELECT id, COALESCE(stock, 0)::integer
    INTO v_sp_id, v_sp_stock
    FROM public.store_products
    WHERE store_id = v_group.store_id
      AND product_id = v_group.product_id
    FOR UPDATE;

    IF v_sp_id IS NOT NULL THEN
      v_next_stock := GREATEST(0, v_sp_stock - v_total_units);
      UPDATE public.store_products
      SET
        stock = v_next_stock,
        is_active = CASE WHEN v_next_stock <= 0 THEN FALSE ELSE is_active END
      WHERE id = v_sp_id;
    END IF;

    v_fee_rate := 0.0300;
    SELECT * INTO v_settings FROM public.aura_platform_settings WHERE id = 'default' LIMIT 1;
    IF FOUND THEN
      v_promo_live := COALESCE(v_settings.campaign_active, FALSE)
        AND (v_settings.campaign_starts_at IS NULL OR NOW() >= v_settings.campaign_starts_at)
        AND (v_settings.campaign_ends_at IS NULL OR NOW() <= v_settings.campaign_ends_at);
      IF v_promo_live AND v_settings.campaign_circulo_fee_rate IS NOT NULL THEN
        v_fee_rate := v_settings.campaign_circulo_fee_rate;
      ELSIF v_settings.circulo_fee_rate IS NOT NULL THEN
        v_fee_rate := v_settings.circulo_fee_rate;
      END IF;
    END IF;

    UPDATE public.circulo_groups
    SET status = 'UNLOCKED', unlocked_at = NOW(), updated_at = NOW()
    WHERE id = v_group_id;

    FOR v_member IN
      SELECT * FROM public.circulo_members
      WHERE group_id = v_group_id AND status = 'JOINED'
    LOOP
      v_attempts := 0;
      LOOP
        v_pin := LPAD((FLOOR(RANDOM() * 9000) + 1000)::TEXT, 4, '0');
        v_attempts := v_attempts + 1;
        EXIT WHEN v_attempts >= 20 OR NOT EXISTS (
          SELECT 1 FROM public.reservations r
          WHERE r.store_id = v_group.store_id
            AND r.pin_code = v_pin
            AND r.status NOT IN ('completed', 'COMPLETED_IN_STORE', 'completada', 'cancelled', 'cancelada', 'ATTENDED_NO_SALE', 'EXPIRED_NO_SHOW', 'REJECTED_OUT_OF_STOCK')
        );
      END LOOP;

      v_total_miembro := ROUND((v_group.wholesale_price_usd * v_member.units_requested)::numeric, 2);
      v_aura_fee := GREATEST(0.50, ROUND((v_total_miembro * v_fee_rate)::numeric, 2));
      v_etiqueta_variante :=
        CASE
          WHEN COALESCE(TRIM(v_member.selected_variant), '') <> '' AND v_member.selected_variant <> 'Estándar'
            THEN v_member.selected_variant || ' • ' || v_member.units_requested || ' uds al mayor'
          ELSE v_member.units_requested || ' uds al mayor'
        END;

      INSERT INTO public.reservations (
        pin_code, user_id, store_id, product_id, product_name, image_url,
        customer_name, customer_phone, selected_size, total_price,
        unlock_fee_usd, store_pay_balance_usd, bcv_rate, status,
        payment_type, aura_fee_mode, aura_fee_status, current_step,
        stock_reserved, expires_at
      )
      VALUES (
        v_pin, v_member.user_id, v_group.store_id, v_group.product_id, v_group.product_name, v_group.product_image,
        v_member.customer_name || ' [CÍRCULO x' || v_member.units_requested || ']',
        v_member.customer_phone, v_etiqueta_variante, v_total_miembro,
        v_aura_fee, v_total_miembro, COALESCE(NULLIF(v_group.bcv_rate, 0), 1),
        'STOCK_VERIFIED', 'reserva_3h', 'circulos', 'pending', 'CIRCULO_UNLOCK_PENDING',
        (v_sp_id IS NOT NULL), NOW() + INTERVAL '24 hours'
      )
      RETURNING id INTO v_reserva_id;

      UPDATE public.circulo_members
      SET status = 'CONFIRMED', pin_code = v_pin, reservation_id = v_reserva_id, updated_at = NOW()
      WHERE id = v_member.id;
    END LOOP;
  END IF;

  RETURN NULL;
END;
$$;

-- ------------------------------------------------------------------------------
-- 8. PRIVACIDAD DE TELÉFONOS EN PRODUCT_WAITLIST, LOST_DEMAND_LOGS Y ENCARGO
-- ------------------------------------------------------------------------------
ALTER TABLE public.product_waitlist ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura de lista de espera" ON public.product_waitlist;
DROP POLICY IF EXISTS "Insertar en lista de espera" ON public.product_waitlist;
DROP POLICY IF EXISTS "Actualizar estado de lista de espera" ON public.product_waitlist;
DROP POLICY IF EXISTS "Lectura privada de waitlist" ON public.product_waitlist;
DROP POLICY IF EXISTS "Usuario autenticado entra a waitlist" ON public.product_waitlist;
DROP POLICY IF EXISTS "Usuario o tienda actualiza waitlist" ON public.product_waitlist;

CREATE POLICY "Lectura privada de waitlist"
  ON public.product_waitlist
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = product_waitlist.store_id
        AND s.owner_id = auth.uid()
    )
  );

CREATE POLICY "Usuario autenticado entra a waitlist"
  ON public.product_waitlist
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Usuario o tienda actualiza waitlist"
  ON public.product_waitlist
  FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = product_waitlist.store_id
        AND s.owner_id = auth.uid()
    )
  );

REVOKE ALL ON public.product_waitlist FROM anon;

ALTER TABLE public.lost_demand_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Comerciantes pueden ver su demanda perdida" ON public.lost_demand_logs;
DROP POLICY IF EXISTS "Inserción de logs de demanda perdida" ON public.lost_demand_logs;
DROP POLICY IF EXISTS "Dueno lee demanda perdida de su tienda" ON public.lost_demand_logs;
DROP POLICY IF EXISTS "Autenticado registra demanda perdida" ON public.lost_demand_logs;

CREATE POLICY "Dueno lee demanda perdida de su tienda"
  ON public.lost_demand_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = lost_demand_logs.store_id
        AND s.owner_id = auth.uid()
    )
  );

CREATE POLICY "Autenticado registra demanda perdida"
  ON public.lost_demand_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (TRUE);

REVOKE SELECT, UPDATE, DELETE ON public.lost_demand_logs FROM anon;

-- Ocultar customer_phone en encargo_requests / megaphone_requests frente a consultas directas
DO $$
DECLARE
  enc_table TEXT;
  safe_enc_cols TEXT;
BEGIN
  enc_table := CASE
    WHEN to_regclass('public.encargo_requests') IS NOT NULL THEN 'encargo_requests'
    WHEN to_regclass('public.megaphone_requests') IS NOT NULL THEN 'megaphone_requests'
    ELSE NULL
  END;

  IF enc_table IS NOT NULL THEN
    SELECT string_agg(quote_ident(column_name), ', ')
    INTO safe_enc_cols
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = enc_table
      AND column_name <> 'customer_phone';

    IF safe_enc_cols IS NOT NULL THEN
      EXECUTE format('REVOKE SELECT ON public.%I FROM anon, authenticated', enc_table);
      EXECUTE format('GRANT SELECT (%s) ON public.%I TO anon, authenticated', safe_enc_cols, enc_table);
    END IF;
  END IF;
END $$;
