DO $$
BEGIN
  IF to_regclass('public.manada_groups') IS NOT NULL AND to_regclass('public.circulo_groups') IS NULL THEN
    ALTER TABLE public.manada_groups RENAME TO circulo_groups;
  END IF;
  IF to_regclass('public.manada_members') IS NOT NULL AND to_regclass('public.circulo_members') IS NULL THEN
    ALTER TABLE public.manada_members RENAME TO circulo_members;
  END IF;
  IF to_regclass('public.megaphone_requests') IS NOT NULL AND to_regclass('public.encargo_requests') IS NULL THEN
    ALTER TABLE public.megaphone_requests RENAME TO encargo_requests;
  END IF;
  IF to_regclass('public.megaphone_quotes') IS NOT NULL AND to_regclass('public.encargo_quotes') IS NULL THEN
    ALTER TABLE public.megaphone_quotes RENAME TO encargo_quotes;
  END IF;
END $$;

DO $$
DECLARE rec RECORD;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'megaphone_quota_used'
  ) THEN
    ALTER TABLE public.stores RENAME COLUMN megaphone_quota_used TO encargo_quota_used;
  END IF;

  FOR rec IN SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'manada_fee_rate'
  LOOP
    EXECUTE format('ALTER TABLE public.%I RENAME COLUMN manada_fee_rate TO circulo_fee_rate', rec.table_name);
  END LOOP;

  FOR rec IN SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'campaign_manada_fee_rate'
  LOOP
    EXECUTE format('ALTER TABLE public.%I RENAME COLUMN campaign_manada_fee_rate TO campaign_circulo_fee_rate', rec.table_name);
  END LOOP;
END $$;

UPDATE public.reservations SET aura_fee_mode = 'explorar' WHERE aura_fee_mode = 'radar';
UPDATE public.reservations SET aura_fee_mode = 'rebajas'  WHERE aura_fee_mode = 'relampago';
UPDATE public.reservations SET aura_fee_mode = 'circulos' WHERE aura_fee_mode = 'manadas';
UPDATE public.reservations SET current_step  = 'CIRCULO_UNLOCK_PENDING' WHERE current_step = 'MANADA_UNLOCK_PENDING';
UPDATE public.reservations SET customer_name = REPLACE(customer_name, '[MANADA x', '[CÍRCULO x') WHERE customer_name LIKE '%[MANADA x%';

DROP TRIGGER IF EXISTS trg_sync_manada_group_progress ON public.circulo_members;
DROP TRIGGER IF EXISTS trg_sync_circulo_group_progress ON public.circulo_members;
DROP FUNCTION IF EXISTS public.sync_manada_group_progress();

CREATE OR REPLACE FUNCTION public.sync_circulo_group_progress()
RETURNS trigger AS $$
DECLARE
  v_group_id UUID;
  v_total_units INTEGER;
  v_group RECORD;
  v_member RECORD;
  v_pin TEXT;
  v_total_miembro NUMERIC(10, 2);
  v_aura_fee NUMERIC(10, 2);
  v_reserva_id UUID;
  v_etiqueta_variante TEXT;
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF;
  v_group_id := COALESCE(NEW.group_id, OLD.group_id);

  SELECT COALESCE(SUM(units_requested), 0)::integer
  INTO v_total_units
  FROM public.circulo_members
  WHERE group_id = v_group_id AND status IN ('JOINED', 'CONFIRMED');

  UPDATE public.circulo_groups
  SET current_units = v_total_units, updated_at = NOW()
  WHERE id = v_group_id
  RETURNING * INTO v_group;

  IF v_group.status = 'OPEN' AND v_total_units >= v_group.target_units THEN
    UPDATE public.circulo_groups
    SET status = 'UNLOCKED', unlocked_at = NOW(), updated_at = NOW()
    WHERE id = v_group_id;

    FOR v_member IN
      SELECT * FROM public.circulo_members
      WHERE group_id = v_group_id AND status = 'JOINED'
    LOOP
      v_pin := LPAD((FLOOR(RANDOM() * 9000) + 1000)::TEXT, 4, '0');
      v_total_miembro := ROUND((v_group.wholesale_price_usd * v_member.units_requested)::numeric, 2);
      v_aura_fee := GREATEST(0.50, ROUND((v_total_miembro * 0.03)::numeric, 2));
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
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_sync_circulo_group_progress
  AFTER INSERT OR UPDATE OR DELETE ON public.circulo_members
  FOR EACH ROW EXECUTE FUNCTION public.sync_circulo_group_progress();
