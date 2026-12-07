-- ==============================================================================
-- AURA PLATFORM - TRIGGER DE REGISTRO HONESTO (0 PUNTOS AURA / NIVEL BRONCE)
-- ==============================================================================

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
      0,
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
      INSERT INTO public.profiles (id, full_name, role, trust_score, wallet_credit_usd)
      VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'Usuario Aura'),
        rol_seguro,
        0,
        0.00
      )
      ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'handle_new_aura_user warning: %', SQLERRM;
    END;
  END;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
