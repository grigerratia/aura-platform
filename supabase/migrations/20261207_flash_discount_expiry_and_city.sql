ALTER TABLE public.store_products
  ADD COLUMN IF NOT EXISTS discount_ends_at TIMESTAMPTZ NULL;

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS city TEXT DEFAULT 'Cumaná';

UPDATE public.stores
SET city = 'Cumaná'
WHERE city IS NULL OR TRIM(city) = '';

CREATE INDEX IF NOT EXISTS idx_store_products_discount_ends_at
  ON public.store_products (discount_ends_at)
  WHERE discount_ends_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_stores_city
  ON public.stores (city);
