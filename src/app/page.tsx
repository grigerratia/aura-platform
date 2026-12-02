import { createClient } from '@supabase/supabase-js';
import { Store, Product } from '@/types';
import AuraGameShell from '@/components/game/AuraGameShell';
import getDolarTasa from '@/util/getDolarTasa';

// Caché ISR de 30 segundos: evita golpear Supabase en cada visita o recarga de portada
export const revalidate = 30;

function crearClientePublico() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }
  );
}

// Elimina columnas sensibles antes de serializar tiendas al navegador
function sanitizarTiendaPublica(raw: Record<string, unknown>): Store {
  const tiendaPublica = { ...raw };
  delete tiendaPublica.cashier_access_pin;
  delete tiendaPublica.rif;
  delete tiendaPublica.rif_or_id_number;
  delete tiendaPublica.ad_credits_usd;
  delete tiendaPublica.special_plan;
  delete tiendaPublica.aura_plan_id;
  delete tiendaPublica.megaphone_quota_used;
  delete tiendaPublica.pago_movil_info;
  return tiendaPublica as unknown as Store;
}

export default async function HomePage() {
  const supabase = crearClientePublico();

  const [tasa, { data: storesData }, { data: storeProductsData }] = await Promise.all([
    getDolarTasa(),
    supabase
      .from('stores')
      .select('id, name, slug, description, logo_url, banner_url, owner_id, owner_whatsapp, whatsapp, zone, sector_zone, address, reference_point, schedule, badges, verification_status, latitude, longitude, rating, reviews_count, category, plan_tier, created_at'),
    supabase
      .from('store_products')
      .select(`
        id,
        store_id,
        product_id,
        price,
        stock,
        discount_percent,
        is_active,
        is_wholesale,
        wholesale_min_units,
        wholesale_price_usd,
        has_discount,
        metadata,
        created_at,
        products (*)
      `)
      .eq('is_active', true)
      .gt('stock', 0)
      .limit(300),
  ]);

  const stores: Store[] = (storesData || []).map((s: Record<string, unknown>) =>
    sanitizarTiendaPublica(s)
  );

  const activeStoreIds = new Set(stores.map((s) => s.id));

  const verifiedStoreProducts = (storeProductsData || []).filter((sp: any) =>
    activeStoreIds.has(sp.store_id)
  );

  const products: Product[] = verifiedStoreProducts.map((sp: any) => {
    const rawCat = (sp.products?.category || '').toLowerCase();
    const archetype = sp.products?.category_archetype || sp.products?.archetype || (
      rawCat.includes('comida') || rawCat.includes('restaurante') || rawCat.includes('café') ? 'GASTRO_FLASH' :
      rawCat.includes('vehículo') || rawCat.includes('moto') || rawCat.includes('carro') ? 'VEHICLES_CLASSIFIED' :
      rawCat.includes('electro') || rawCat.includes('mueble') || rawCat.includes('tecnología') ? 'HIGH_TICKET' :
      rawCat.includes('ferretería') || rawCat.includes('farmacia') || rawCat.includes('repuesto') ? 'URGENT_SEARCH' : 'RETAIL_STANDARD'
    );

    const price = Number(sp.price || sp.products?.price || 10);
    const regularPrice = Number(sp.products?.regular_price_usd || price);
    const discountPercent = Number(sp.discount_percent || sp.products?.discount_percent || sp.products?.discount_percentage || 0);

    let auraPrice = sp.products?.aura_price_usd ? Number(sp.products?.aura_price_usd) : price;
    if (discountPercent > 0 && regularPrice <= auraPrice) {
      auraPrice = Number((regularPrice * (1 - discountPercent / 100)).toFixed(2));
    }

    const unlockFee = sp.products?.unlock_fee_usd !== undefined
      ? Number(sp.products?.unlock_fee_usd)
      : Number((auraPrice * 0.05).toFixed(2));

    const isWholesale = Boolean(
      sp.is_wholesale ||
      sp.metadata?.is_wholesale ||
      sp.products?.is_wholesale ||
      sp.products?.specs?.is_wholesale
    );
    const wholesaleMinUnits = Number(
      sp.wholesale_min_units ||
      sp.metadata?.wholesale_min_units ||
      sp.products?.wholesale_min_units ||
      sp.products?.specs?.wholesale_min_units ||
      1
    );
    const wholesalePriceUsd = sp.wholesale_price_usd ||
      sp.metadata?.wholesale_price_usd ||
      sp.products?.wholesale_price_usd ||
      sp.products?.specs?.wholesale_price_usd ||
      null;

    const hasDiscount = Boolean(
      sp.has_discount ||
      sp.metadata?.has_discount ||
      sp.products?.has_discount ||
      sp.products?.specs?.has_discount ||
      discountPercent > 0 ||
      (regularPrice > auraPrice) ||
      (sp.products?.sale_price && Number(sp.products.sale_price) < regularPrice) ||
      sp.products?.is_clearance ||
      sp.products?.isOffer
    );

    return {
      ...sp.products,
      id: sp.products?.id || sp.id,
      store_id: sp.store_id,
      store_product_id: sp.id,
      price,
      regular_price_usd: regularPrice,
      aura_price_usd: auraPrice,
      unlock_fee_usd: unlockFee,
      category_archetype: archetype,
      variants: sp.products?.variants || (sp.products?.sizes && sp.products.sizes.length > 0 ? [{ label: 'Talla', options: sp.products.sizes }] : []),
      specs: sp.products?.specs || {},
      auto_confirm_stock: sp.products?.auto_confirm_stock,
      is_sponsored: Boolean(sp.products?.is_sponsored),
      published_at: sp.products?.published_at || sp.created_at,
      stock: sp.stock ?? 5,
      discount_percent: discountPercent,
      sizes: sp.products?.sizes || [],
      is_clearance: (discountPercent >= 15) || (sp.stock && sp.stock <= 2),
      clearance_badge: discountPercent ? `-${discountPercent}%` : undefined,
      is_wholesale: isWholesale,
      wholesale_min_units: wholesaleMinUnits,
      wholesale_price_usd: wholesalePriceUsd ? Number(wholesalePriceUsd) : undefined,
      has_discount: hasDiscount,
    };
  });

  return (
    <AuraGameShell
      initialProducts={products}
      initialStores={stores}
      initialTasa={tasa}
    />
  );
}
