ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_role_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (
    role IN (
      'customer', 'user', 'buyer', 'client', 'cliente',
      'owner', 'store_owner', 'merchant', 'comercio',
      'admin', 'master'
    )
  );
