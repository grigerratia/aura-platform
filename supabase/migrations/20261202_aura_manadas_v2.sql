-- ==============================================================================
-- AURA PLATFORM - MANADAS V2 (NIVEL PINDUODUO)
-- 1. Asegura todas las columnas requeridas en reservations (corrige product_name)
-- 2. Agrega selected_variant en manada_members
-- 3. Actualiza trigger de desbloqueo con variante y validacion limpia
-- ==============================================================================

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS user_id UUID,
  ADD COLUMN IF NOT EXISTS product_name TEXT,
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS payment_type TEXT DEFAULT 'reserva_3h',
  ADD COLUMN IF NOT EXISTS unlock_fee_usd NUMERIC(10, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS store_pay_balance_usd NUMERIC(10, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS aura_fee_mode TEXT;

ALTER TABLE public.manada_members
  ADD COLUMN IF NOT EXISTS selected_variant TEXT DEFAULT 'Estándar';

CREATE OR REPLACE FUNCTION public.sync_manada_group_progress()
RETURNS trigger AS $$
DECLARE
  v_group_id UUID;
  v_total_units INTEGER;
  v_group RECORD;
  v_member RECORD;
  v_pin TEXT;
  v_total_miembro NUMERIC(10, 2);
  v_reserva_id UUID;
  v_etiqueta_variante TEXT;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  v_group_id := COALESCE(NEW.group_id, OLD.group_id);

  SELECT COALESCE(SUM(units_requested), 0)::integer
  INTO v_total_units
  FROM public.manada_members
  WHERE group_id = v_group_id
    AND status IN ('JOINED', 'CONFIRMED');

  UPDATE public.manada_groups
  SET
    current_units = v_total_units,
    updated_at = NOW()
  WHERE id = v_group_id
  RETURNING * INTO v_group;

  IF v_group.status = 'OPEN' AND v_total_units >= v_group.target_units THEN
    UPDATE public.manada_groups
    SET
      status = 'UNLOCKED',
      unlocked_at = NOW(),
      updated_at = NOW()
    WHERE id = v_group_id;

    FOR v_member IN
      SELECT *
      FROM public.manada_members
      WHERE group_id = v_group_id
        AND status = 'JOINED'
    LOOP
      v_pin := LPAD((FLOOR(RANDOM() * 9000) + 1000)::TEXT, 4, '0');
      v_total_miembro := ROUND((v_group.wholesale_price_usd * v_member.units_requested)::numeric, 2);
      v_etiqueta_variante :=
        CASE
          WHEN COALESCE(TRIM(v_member.selected_variant), '') <> '' AND v_member.selected_variant <> 'Estándar'
            THEN v_member.selected_variant || ' • ' || v_member.units_requested || ' uds al mayor'
          ELSE v_member.units_requested || ' uds al mayor'
        END;

      INSERT INTO public.reservations (
        pin_code,
        user_id,
        store_id,
        product_id,
        product_name,
        image_url,
        customer_name,
        customer_phone,
        selected_size,
        total_price,
        unlock_fee_usd,
        store_pay_balance_usd,
        bcv_rate,
        status,
        payment_type,
        aura_fee_mode,
        expires_at
      )
      VALUES (
        v_pin,
        v_member.user_id,
        v_group.store_id,
        v_group.product_id,
        v_group.product_name,
        v_group.product_image,
        v_member.customer_name || ' [MANADA x' || v_member.units_requested || ']',
        v_member.customer_phone,
        v_etiqueta_variante,
        v_total_miembro,
        0,
        v_total_miembro,
        COALESCE(NULLIF(v_group.bcv_rate, 0), 1),
        'confirmed',
        'reserva_3h',
        'manadas',
        NOW() + INTERVAL '24 hours'
      )
      RETURNING id INTO v_reserva_id;

      UPDATE public.manada_members
      SET
        status = 'CONFIRMED',
        pin_code = v_pin,
        reservation_id = v_reserva_id,
        updated_at = NOW()
      WHERE id = v_member.id;
    END LOOP;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_sync_manada_group_progress ON public.manada_members;
CREATE TRIGGER trg_sync_manada_group_progress
  AFTER INSERT OR UPDATE OR DELETE ON public.manada_members
  FOR EACH ROW EXECUTE FUNCTION public.sync_manada_group_progress();
