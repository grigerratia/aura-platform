-- ==============================================================================
-- AURA PLATFORM - HARDENING DE SEGURIDAD FASE 1 (SPRINT 1)
-- 1. Bloquear escalada a rol 'admin' en registro y updates de profiles
-- 2. Restringir escritura de spidi_transactions exclusivamente a service_role
-- 3. Habilitar spidi_transactions en Supabase Realtime
-- 4. Restringir borrado de catalogo (products / store_products) al dueno real
-- 5. Recalcular rating de tiendas automaticamente desde store_reviews
-- ==============================================================================

-- 1. BLINDAR TRIGGER DE REGISTRO (nunca confiar en 'admin' enviado desde el cliente)
CREATE OR REPLACE FUNCTION public.handle_new_aura_user()
RETURNS trigger AS $$
DECLARE
  rol_seguro TEXT;
BEGIN
  rol_seguro := CASE
    WHEN NEW.raw_user_meta_data->>'role' = 'owner' THEN 'owner'
    ELSE 'customer'
  END;

  BEGIN
    INSERT INTO public.profiles (
      id, full_name, phone, role, wallet_credit_usd, trust_score,
      id_doc, zone, delivery_address, phone_alt
    )
    VALUES (
      NEW.id,
      COALESCE(NEW.raw_user_meta_data->>'full_name', 'Usuario Aura'),
      COALESCE(NEW.raw_user_meta_data->>'phone', ''),
      rol_seguro,
      0.00,
      100,
      NEW.raw_user_meta_data->>'id_doc',
      COALESCE(NEW.raw_user_meta_data->>'favorite_zone', 'Centro de Cumaná'),
      NEW.raw_user_meta_data->>'delivery_address',
      NEW.raw_user_meta_data->>'phone_alt'
    )
    ON CONFLICT (id) DO UPDATE SET
      full_name = COALESCE(EXCLUDED.full_name, profiles.full_name),
      phone = COALESCE(EXCLUDED.phone, profiles.phone);
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO public.profiles (id, full_name, role)
      VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'Usuario Aura'),
        rol_seguro
      )
      ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'handle_new_aura_user warning: %', SQLERRM;
    END;
  END;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 2. IMPEDIR ESCALADA A ROL ADMIN DESDE NAVEGADOR (anon / authenticated)
CREATE OR REPLACE FUNCTION public.prevent_admin_role_escalation()
RETURNS trigger AS $$
BEGIN
  IF auth.role() IN ('anon', 'authenticated') THEN
    IF NEW.role = 'admin' AND (TG_OP = 'INSERT' OR OLD.role IS DISTINCT FROM 'admin') THEN
      RAISE EXCEPTION 'No autorizado para asignar rol admin';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_admin_role_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_admin_role_escalation
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_admin_role_escalation();

-- 3. CERRAR ESCRITURA EN SPIDI_TRANSACTIONS (solo service_role via API / Webhook)
ALTER TABLE public.spidi_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir insercion de spidi_transactions" ON public.spidi_transactions;
DROP POLICY IF EXISTS "Permitir actualizacion de spidi_transactions" ON public.spidi_transactions;

-- 4. HABILITAR SPIDI_TRANSACTIONS EN SUPABASE REALTIME
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.spidi_transactions;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
  END;
END $$;

-- 5. PROTEGER BORRADO DE CATALOGO GLOBAL Y DE OTRAS TIENDAS
DROP POLICY IF EXISTS "Permitir eliminar productos" ON public.products;
DROP POLICY IF EXISTS "Permitir eliminar store_products" ON public.store_products;
DROP POLICY IF EXISTS "Solo dueno puede eliminar de store_products" ON public.store_products;

CREATE POLICY "Solo dueno puede eliminar de store_products"
  ON public.store_products
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.stores s
      WHERE s.id = store_products.store_id
        AND s.owner_id = auth.uid()
    )
  );

-- 6. RECALCULAR RATING DE TIENDAS EN SERVIDOR AL INSERTAR EN STORE_REVIEWS
CREATE OR REPLACE FUNCTION public.recalculate_store_rating()
RETURNS trigger AS $$
DECLARE
  nuevo_promedio NUMERIC(3, 2);
  total_resenas INTEGER;
BEGIN
  SELECT
    ROUND(AVG(rating)::numeric, 2),
    COUNT(*)::integer
  INTO nuevo_promedio, total_resenas
  FROM public.store_reviews
  WHERE store_id = NEW.store_id;

  UPDATE public.stores
  SET
    rating = COALESCE(nuevo_promedio, 5.00),
    reviews_count = COALESCE(total_resenas, 0)
  WHERE id = NEW.store_id;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_recalculate_store_rating ON public.store_reviews;
CREATE TRIGGER trg_recalculate_store_rating
  AFTER INSERT ON public.store_reviews
  FOR EACH ROW EXECUTE FUNCTION public.recalculate_store_rating();
