-- ==============================================================================
-- AURA PLATFORM - MANADAS REALES (COMPRAS GRUPALES AL MAYOR)
-- 1. Asegura columna user_id en reservations para vincular pases propios
-- 2. Crea tablas manada_groups y manada_members
-- 3. Trigger automatico: al alcanzar target_units desbloquea el grupo y genera
--    reservas confirmadas con PIN para cada participante (Mostrador + Mis Pases)
-- 4. Habilita Realtime y politicas RLS
-- ==============================================================================

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS user_id UUID;

CREATE INDEX IF NOT EXISTS idx_reservations_user_id ON public.reservations(user_id);

-- 1. TABLA: MANADA_GROUPS (Grupo activo por producto y tienda)
CREATE TABLE IF NOT EXISTS public.manada_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  store_product_id UUID REFERENCES public.store_products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  product_image TEXT,
  regular_price_usd NUMERIC(10, 2) NOT NULL,
  wholesale_price_usd NUMERIC(10, 2) NOT NULL,
  target_units INTEGER NOT NULL CHECK (target_units >= 2),
  current_units INTEGER NOT NULL DEFAULT 0,
  bcv_rate NUMERIC(12, 4) DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'UNLOCKED', 'EXPIRED', 'CANCELLED')),
  unlocked_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '48 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Solo un grupo OPEN simultaneo por tienda y producto
CREATE UNIQUE INDEX IF NOT EXISTS uq_manada_open_store_product
  ON public.manada_groups(store_id, product_id)
  WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS idx_manada_groups_status
  ON public.manada_groups(status, expires_at);

-- 2. TABLA: MANADA_MEMBERS (Participantes de cada manada)
CREATE TABLE IF NOT EXISTS public.manada_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.manada_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  units_requested INTEGER NOT NULL DEFAULT 1 CHECK (units_requested >= 1),
  status TEXT NOT NULL DEFAULT 'JOINED'
    CHECK (status IN ('JOINED', 'CONFIRMED', 'CANCELLED')),
  pin_code TEXT,
  reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_manada_member_group_user UNIQUE (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_manada_members_group ON public.manada_members(group_id);
CREATE INDEX IF NOT EXISTS idx_manada_members_user ON public.manada_members(user_id);

-- 3. TRIGGER AUTOMATICO DE CONTEO Y DESBLOQUEO DE PRECIO MAYORISTA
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
BEGIN
  -- Evitar recursion cuando actualizamos pin_code y status del miembro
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

  -- Si el grupo estaba OPEN y alcanzo la meta mayorista, desbloquear y emitir PINs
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
        v_member.units_requested || ' uds al mayor',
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

-- 4. HABILITAR EN SUPABASE REALTIME
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.manada_groups;
  EXCEPTION WHEN duplicate_object THEN NULL; WHEN undefined_object THEN NULL;
  END;

  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.manada_members;
  EXCEPTION WHEN duplicate_object THEN NULL; WHEN undefined_object THEN NULL;
  END;
END $$;

-- 5. RLS
ALTER TABLE public.manada_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manada_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura publica de manada_groups" ON public.manada_groups;
CREATE POLICY "Lectura publica de manada_groups"
  ON public.manada_groups FOR SELECT USING (true);

DROP POLICY IF EXISTS "Usuarios autenticados crean manada_groups" ON public.manada_groups;
CREATE POLICY "Usuarios autenticados crean manada_groups"
  ON public.manada_groups FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Lectura de manada_members" ON public.manada_members;
CREATE POLICY "Lectura de manada_members"
  ON public.manada_members FOR SELECT USING (true);

DROP POLICY IF EXISTS "Usuario gestiona su participacion en manada" ON public.manada_members;
CREATE POLICY "Usuario gestiona su participacion en manada"
  ON public.manada_members FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT ON public.manada_groups TO anon, authenticated;
GRANT INSERT ON public.manada_groups TO authenticated;
GRANT SELECT ON public.manada_members TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.manada_members TO authenticated;
