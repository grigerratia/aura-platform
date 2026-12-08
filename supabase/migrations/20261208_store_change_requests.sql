CREATE TABLE IF NOT EXISTS public.store_change_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL,
  request_type TEXT NOT NULL CHECK (request_type IN ('cashea', 'location', 'whatsapp')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_note TEXT NULL,
  reviewed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_store_change_requests_store_status
  ON public.store_change_requests (store_id, status);

CREATE INDEX IF NOT EXISTS idx_store_change_requests_status_created
  ON public.store_change_requests (status, created_at DESC);

ALTER TABLE public.store_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Dueno lee solicitudes de su tienda" ON public.store_change_requests;
CREATE POLICY "Dueno lee solicitudes de su tienda"
  ON public.store_change_requests
  FOR SELECT
  TO authenticated
  USING (auth.uid() = owner_id);
