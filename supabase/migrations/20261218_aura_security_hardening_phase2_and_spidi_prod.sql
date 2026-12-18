-- ==============================================================================
-- AURA PLATFORM - FASE 2: BLINDAJE DE SEGURIDAD (RLS), RPCS ATÓMICOS Y SPIDI PROD
-- Fecha: 2026-12-18
-- Idempotente: segura de ejecutar múltiples veces en Supabase SQL Editor.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. SPIDI TRANSACTIONS: columnas de acreditación al comercio, índice por UUID y RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.spidi_transactions
  ADD COLUMN IF NOT EXISTS recipient_accreditation_status TEXT,
  ADD COLUMN IF NOT EXISTS recipient_accreditation_error JSONB;

-- Reemplazar índice por PIN de 4 dígitos (propenso a colisiones entre compradores)
-- por unicidad estricta por (reservation_id, phase) en sesiones activas 'created'.
DROP INDEX IF EXISTS public.uq_spidi_transactions_active_pin_phase;

CREATE UNIQUE INDEX IF NOT EXISTS uq_spidi_transactions_active_reservation_phase
  ON public.spidi_transactions(reservation_id, phase)
  WHERE status = 'created' AND reservation_id IS NOT NULL AND phase IS NOT NULL;

ALTER TABLE public.spidi_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir lectura publica de spidi_transactions" ON public.spidi_transactions;
DROP POLICY IF EXISTS "Permitir insercion de spidi_transactions" ON public.spidi_transactions;
DROP POLICY IF EXISTS "Permitir actualizacion de spidi_transactions" ON public.spidi_transactions;
DROP POLICY IF EXISTS "Lectura privada de spidi_transactions" ON public.spidi_transactions;

CREATE POLICY "Lectura privada de spidi_transactions"
  ON public.spidi_transactions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.reservations r
      WHERE r.id = spidi_transactions.reservation_id
        AND r.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = spidi_transactions.store_id
        AND s.owner_id = auth.uid()
    )
  );

-- ------------------------------------------------------------------------------
-- 2. WALLET TRANSACTIONS: ampliar CHECK de tipos y cerrar RLS permisiva
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.wallet_transactions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.wallet_transactions DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.wallet_transactions
  ADD CONSTRAINT wallet_transactions_type_check
  CHECK (
    type IN (
      'CREDIT_FROM_FIT_ISSUE',
      'APPLIED_TO_UNLOCK',
      'MANUAL_ADJUSTMENT',
      'master_refund',
      'master_credit',
      'master_debit',
      'WALLET_DEBIT_SPIDI',
      'REFUND_CANCEL'
    )
  );

ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir lectura de wallet_transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Permitir insercion de wallet_transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Permitir leer wallet_transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Permitir insertar wallet_transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Usuario lee sus movimientos de billetera" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Usuario lee sus propios movimientos de billetera" ON public.wallet_transactions;

CREATE POLICY "Usuario lee sus propios movimientos de billetera"
  ON public.wallet_transactions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- ------------------------------------------------------------------------------
-- 3. RPCS ATÓMICOS PARA BILLETERA Y PUNTOS AURA (SOLO SERVICE_ROLE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.debit_wallet_atomic(
  p_user_id UUID,
  p_reservation_id UUID,
  p_amount_usd NUMERIC,
  p_type TEXT,
  p_description TEXT
)
RETURNS TABLE (ok BOOLEAN, new_balance NUMERIC, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current NUMERIC(10, 2);
  v_next NUMERIC(10, 2);
  v_amt NUMERIC(10, 2);
BEGIN
  v_amt := ROUND(COALESCE(p_amount_usd, 0)::numeric, 2);
  IF v_amt <= 0 THEN
    RETURN QUERY SELECT FALSE, 0::numeric, 'Monto inválido para débito';
    RETURN;
  END IF;

  SELECT COALESCE(wallet_credit_usd, 0)
  INTO v_current
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 0::numeric, 'Perfil no encontrado';
    RETURN;
  END IF;

  IF v_current < v_amt THEN
    RETURN QUERY SELECT FALSE, v_current, 'Saldo insuficiente en Billetera Aura';
    RETURN;
  END IF;

  v_next := ROUND((v_current - v_amt)::numeric, 2);

  UPDATE public.profiles
  SET wallet_credit_usd = v_next
  WHERE id = p_user_id;

  INSERT INTO public.wallet_transactions (user_id, reservation_id, amount_usd, type, description)
  VALUES (p_user_id, p_reservation_id, -v_amt, COALESCE(NULLIF(p_type, ''), 'APPLIED_TO_UNLOCK'), p_description);

  RETURN QUERY SELECT TRUE, v_next, NULL::TEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_wallet_atomic(
  p_user_id UUID,
  p_reservation_id UUID,
  p_amount_usd NUMERIC,
  p_type TEXT,
  p_description TEXT
)
RETURNS TABLE (ok BOOLEAN, new_balance NUMERIC, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current NUMERIC(10, 2);
  v_next NUMERIC(10, 2);
  v_amt NUMERIC(10, 2);
BEGIN
  v_amt := ROUND(COALESCE(p_amount_usd, 0)::numeric, 2);
  IF v_amt <= 0 THEN
    RETURN QUERY SELECT FALSE, 0::numeric, 'Monto inválido para crédito';
    RETURN;
  END IF;

  SELECT COALESCE(wallet_credit_usd, 0)
  INTO v_current
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 0::numeric, 'Perfil no encontrado';
    RETURN;
  END IF;

  v_next := ROUND((v_current + v_amt)::numeric, 2);

  UPDATE public.profiles
  SET wallet_credit_usd = v_next
  WHERE id = p_user_id;

  INSERT INTO public.wallet_transactions (user_id, reservation_id, amount_usd, type, description)
  VALUES (p_user_id, p_reservation_id, v_amt, COALESCE(NULLIF(p_type, ''), 'CREDIT_FROM_FIT_ISSUE'), p_description);

  RETURN QUERY SELECT TRUE, v_next, NULL::TEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.award_aura_points_atomic(
  p_user_id UUID,
  p_reservation_id UUID,
  p_event_type TEXT,
  p_delta INTEGER,
  p_description TEXT,
  p_reference_key TEXT
)
RETURNS TABLE (applied BOOLEAN, new_points INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current INTEGER;
  v_next INTEGER;
  v_inserted UUID;
BEGIN
  SELECT GREATEST(0, COALESCE(trust_score, 0))::integer
  INTO v_current
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 0;
    RETURN;
  END IF;

  v_next := GREATEST(0, v_current + COALESCE(p_delta, 0));

  INSERT INTO public.aura_point_events (
    user_id, reservation_id, event_type, points_delta, balance_after, description, reference_key
  )
  VALUES (
    p_user_id, p_reservation_id, p_event_type, p_delta, v_next, p_description, p_reference_key
  )
  ON CONFLICT (reference_key) DO NOTHING
  RETURNING id INTO v_inserted;

  IF v_inserted IS NULL THEN
    RETURN QUERY SELECT FALSE, v_current;
    RETURN;
  END IF;

  UPDATE public.profiles
  SET trust_score = v_next
  WHERE id = p_user_id;

  RETURN QUERY SELECT TRUE, v_next;
END;
$$;

REVOKE ALL ON FUNCTION public.debit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.credit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.award_aura_points_atomic(UUID, UUID, TEXT, INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.debit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_wallet_atomic(UUID, UUID, NUMERIC, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.award_aura_points_atomic(UUID, UUID, TEXT, INTEGER, TEXT, TEXT) TO service_role;

-- ------------------------------------------------------------------------------
-- 4. RLS FASE 2 + TRIGGERS DE PROTECCIÓN DE COLUMNAS SENSIBLES
-- ------------------------------------------------------------------------------

-- 4.1 PROFILES: lectura/edición solo del propio usuario + protección de columnas financieras/seguridad
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir leer perfiles" ON public.profiles;
DROP POLICY IF EXISTS "Permitir actualizar perfiles" ON public.profiles;
DROP POLICY IF EXISTS "Permitir insertar perfiles" ON public.profiles;
DROP POLICY IF EXISTS "Usuario gestiona su propio perfil" ON public.profiles;

CREATE POLICY "Usuario gestiona su propio perfil"
  ON public.profiles
  FOR ALL
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

CREATE OR REPLACE FUNCTION public.protect_profile_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.wallet_credit_usd := 0;
      NEW.trust_score := 0;
      NEW.is_blocked := FALSE;
      NEW.block_reason := NULL;
      NEW.blocked_at := NULL;
      NEW.is_vip := FALSE;
      IF NEW.role = 'admin' THEN
        RAISE EXCEPTION 'No autorizado para asignar rol admin';
      END IF;
      IF NEW.store_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.stores s WHERE s.id = NEW.store_id AND s.owner_id = auth.uid()
      ) THEN
        RAISE EXCEPTION 'No autorizado para vincular esta tienda';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      -- Preservar valores autoritativos del servidor en columnas protegidas
      NEW.wallet_credit_usd := OLD.wallet_credit_usd;
      NEW.trust_score := OLD.trust_score;
      NEW.is_blocked := OLD.is_blocked;
      NEW.block_reason := OLD.block_reason;
      NEW.blocked_at := OLD.blocked_at;
      NEW.is_vip := OLD.is_vip;
      NEW.no_show_count_30d := OLD.no_show_count_30d;

      IF NEW.role = 'admin' AND OLD.role IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'No autorizado para asignar rol admin';
      END IF;

      IF NEW.store_id IS DISTINCT FROM OLD.store_id THEN
        IF NEW.store_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.stores s WHERE s.id = NEW.store_id AND s.owner_id = auth.uid()
        ) THEN
          RAISE EXCEPTION 'No autorizado para vincular una tienda ajena';
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_sensitive_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_sensitive_columns();

-- 4.2 STORES: solo el dueño actualiza su tienda y nunca puede auto-verificarse ni darse Cashea/créditos
ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir actualizar tiendas" ON public.stores;
DROP POLICY IF EXISTS "Permitir insercion de tiendas" ON public.stores;
DROP POLICY IF EXISTS "Dueño crea su tienda" ON public.stores;
DROP POLICY IF EXISTS "Dueño actualiza su tienda" ON public.stores;

CREATE POLICY "Dueño crea su tienda"
  ON public.stores
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "Dueño actualiza su tienda"
  ON public.stores
  FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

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
      NEW.spidi_partner_id := NULL;
      NEW.spidi_short_name := NULL;
      NEW.spidi_bank_account_id := NULL;
      NEW.spidi_recipient_agreement_id := NULL;
      NEW.spidi_onboarded_at := NULL;
      -- Evitar auto-otorgamiento de insignia Cashea sin aprobación de Master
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
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_store_sensitive_columns ON public.stores;
CREATE TRIGGER trg_protect_store_sensitive_columns
  BEFORE INSERT OR UPDATE ON public.stores
  FOR EACH ROW EXECUTE FUNCTION public.protect_store_sensitive_columns();

-- 4.3 RESERVATIONS: impedir que el cliente falsifique pagos SPIDI o precios en BD
CREATE OR REPLACE FUNCTION public.protect_reservation_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.aura_fee_status = 'paid' OR NEW.spidi_split_status IN ('paid', 'accredited') OR NEW.spidi_status IN ('paid', 'accredited') THEN
        RAISE EXCEPTION 'Los pagos solo pueden confirmarse desde el servidor';
      END IF;
      NEW.paid_with_wallet := FALSE;
      NEW.payment_reference := NULL;
      NEW.aura_fee_reference := NULL;
    ELSIF TG_OP = 'UPDATE' THEN
      IF (NEW.aura_fee_status = 'paid' AND OLD.aura_fee_status IS DISTINCT FROM 'paid')
        OR (NEW.spidi_split_status IN ('paid', 'accredited') AND OLD.spidi_split_status IS DISTINCT FROM NEW.spidi_split_status)
        OR (NEW.spidi_status IN ('paid', 'accredited') AND OLD.spidi_status IS DISTINCT FROM NEW.spidi_status)
        OR (NEW.spidi_store_status IN ('paid', 'accredited') AND OLD.spidi_store_status IS DISTINCT FROM NEW.spidi_store_status)
      THEN
        RAISE EXCEPTION 'La confirmación de pagos SPIDI solo se permite vía servidor';
      END IF;
      NEW.total_price := OLD.total_price;
      NEW.unlock_fee_usd := OLD.unlock_fee_usd;
      NEW.paid_with_wallet := OLD.paid_with_wallet;
      NEW.spidi_split_session_id := OLD.spidi_split_session_id;
      NEW.spidi_split_status := OLD.spidi_split_status;
      NEW.spidi_status := OLD.spidi_status;
      NEW.spidi_store_status := OLD.spidi_store_status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_reservation_sensitive_columns ON public.reservations;
CREATE TRIGGER trg_protect_reservation_sensitive_columns
  BEFORE INSERT OR UPDATE ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.protect_reservation_sensitive_columns();

-- ------------------------------------------------------------------------------
-- 5. TRIGGER DE CÍRCULOS DINÁMICO (lee aura_platform_settings + PIN único + anti-sobreventa)
-- ------------------------------------------------------------------------------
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
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF;
  v_group_id := COALESCE(NEW.group_id, OLD.group_id);

  -- Bloquear fila del grupo para prevenir carreras concurrentes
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
    -- Leer tarifa dinámica y campaña vigente desde aura_platform_settings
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
      -- Generar PIN único entre reservas activas de la tienda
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
        payment_type, aura_fee_mode, aura_fee_status, current_step, expires_at
      )
      VALUES (
        v_pin, v_member.user_id, v_group.store_id, v_group.product_id, v_group.product_name, v_group.product_image,
        v_member.customer_name || ' [CÍRCULO x' || v_member.units_requested || ']',
        v_member.customer_phone, v_etiqueta_variante, v_total_miembro,
        v_aura_fee, v_total_miembro, COALESCE(NULLIF(v_group.bcv_rate, 0), 1),
        'STOCK_VERIFIED', 'reserva_3h', 'circulos', 'pending', 'CIRCULO_UNLOCK_PENDING',
        NOW() + INTERVAL '24 hours'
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
