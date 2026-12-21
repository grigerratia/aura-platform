import type { Metadata } from 'next';
import { createClient } from '@/lib/server';
import { supabaseAdmin, supabaseAdminStatus } from '@/lib/supabaseAdmin';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { MapPin, CheckCircle } from 'lucide-react';
import getDolarTasa from '@/util/getDolarTasa';
import { calcularPrecioProducto } from '@/lib/precios';
import { isStoreVerified, PUBLIC_STORE_COLUMNS, sanitizePublicStore } from '@/lib/storeStatus';
import { getEffectiveProduct } from '@/lib/flashDeals';
import { Product, Store } from '@/types';
import ProductTopBar from './ProductTopBar';
import ProductGallery from './ProductGallery';
import ProductActions from './ProductActions';
import ReportButton from '@/components/ui/ReportButton';
import LegalFooter from '@/components/ui/LegalFooter';
import './producto.css';

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ store?: string }>;
}): Promise<Metadata> {
  try {
    const { id } = await params;
    const { store: storeParam } = await searchParams;
    const supabase = supabaseAdminStatus.ok ? supabaseAdmin : await createClient();
    const storeSelect = supabaseAdminStatus.ok ? 'stores (*)' : `stores (${PUBLIC_STORE_COLUMNS})`;

    let q = supabase
      .from('store_products')
      .select(`price, products (name, description, image_url, imageUrl), ${storeSelect}`)
      .eq('product_id', id.trim())
      .eq('is_active', true);

    if (storeParam) q = q.eq('store_id', storeParam);
    const { data } = await q.limit(1).maybeSingle();
    if (!data) return { title: 'Producto · Aura' };

    const rawProd = (data as any).products || {};
    const rawStore = (data as any).stores || {};
    if (!isStoreVerified(rawStore)) return { title: 'Producto · Aura' };

    const title = `${rawProd.name || 'Producto'} · ${rawStore.name || 'Aura'}`;
    const price = Number((data as any).price || 0);
    const desc =
      rawProd.description ||
      `Disponible por $${price.toFixed(2)} USD en ${rawStore.name || 'vitrina verificada'} (${rawStore.zone || 'Venezuela'}). Aparta en Aura.`;
    const img = rawProd.image_url || rawProd.imageUrl || '/logo-h-512.png';

    return {
      title,
      description: desc,
      openGraph: {
        title,
        description: desc,
        images: [img],
      },
    };
  } catch {
    return { title: 'Producto · Aura' };
  }
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ store?: string; modo?: string }>;
}) {
  const { id } = await params;
  const { store: storeParam, modo: modoParam } = await searchParams;
  const productId = id.trim();

  const supabase = supabaseAdminStatus.ok ? supabaseAdmin : await createClient();
  const storeSelect = supabaseAdminStatus.ok ? 'stores (*)' : `stores (${PUBLIC_STORE_COLUMNS})`;

  let query = supabase
    .from('store_products')
    .select(`*, products (*), ${storeSelect}`)
    .eq('product_id', productId)
    .eq('is_active', true);

  if (storeParam) {
    query = query.eq('store_id', storeParam);
  }

  const [tasa, { data: storeProduct, error }] = await Promise.all([
    getDolarTasa(),
    query.limit(1).maybeSingle(),
  ]);

  if (!storeProduct || error) {
    return notFound();
  }

  const sp = storeProduct as any;
  const rawProduct = sp.products || {};
  const rawStore = sp.stores || {};

  if (!isStoreVerified(rawStore)) {
    return notFound();
  }

  const rawSpecs = rawProduct.specs && typeof rawProduct.specs === 'object' ? rawProduct.specs : {};
  const rawMeta = sp.metadata && typeof sp.metadata === 'object' ? sp.metadata : {};
  const discountEndsAt = sp.discount_ends_at || rawMeta.discount_ends_at || rawSpecs.discount_ends_at || null;
  const hasRawDiscount = Boolean(
    sp.has_discount || rawMeta.has_discount || Number(sp.discount_percent || 0) > 0
  );

  const isWholesale = Boolean(
    sp.is_wholesale || rawMeta.is_wholesale || rawProduct.is_wholesale || rawSpecs.is_wholesale
  );
  const wholesaleMinUnits = Number(
    sp.wholesale_min_units ||
      rawMeta.wholesale_min_units ||
      rawProduct.wholesale_min_units ||
      rawSpecs.wholesale_min_units ||
      6
  );
  const wholesalePriceUsd =
    Number(
      sp.wholesale_price_usd ||
        rawMeta.wholesale_price_usd ||
        rawProduct.wholesale_price_usd ||
        rawSpecs.wholesale_price_usd ||
        0
    ) || undefined;

  const storePrice = Number(sp.price || rawProduct.price || 0);
  const baseProduct: Product = {
    ...rawProduct,
    id: rawProduct.id || productId,
    store_product_id: sp.id,
    imageUrl: rawProduct.imageUrl || rawProduct.image_url || '',
    image_url: rawProduct.image_url || rawProduct.imageUrl || '',
    price: storePrice,
    regular_price_usd: rawProduct.regular_price_usd
      ? Number(rawProduct.regular_price_usd)
      : storePrice,
    aura_price_usd: storePrice,
    has_discount: hasRawDiscount,
    discount_ends_at: discountEndsAt,
    is_wholesale: isWholesale,
    wholesale_min_units: isWholesale ? wholesaleMinUnits : undefined,
    wholesale_price_usd: isWholesale ? wholesalePriceUsd : undefined,
    stock: sp.stock,
    discount_percent: sp.discount_percent,
    store_id: sp.store_id,
    category_archetype: rawProduct.category_archetype || rawProduct.archetype || 'RETAIL_STANDARD',
    variants: Array.isArray(rawProduct.variants) ? rawProduct.variants : [],
    specs: rawSpecs,
    sizes: Array.isArray(rawProduct.sizes) ? rawProduct.sizes : [],
  };

  const effectiveProd = getEffectiveProduct(baseProduct);
  const effDiscount = Number(effectiveProd.discount_percent || 0);
  const product: Product = {
    ...effectiveProd,
    is_clearance: effDiscount >= 20,
    clearance_badge: effDiscount > 0 ? `-${effDiscount}%` : undefined,
  };

  const sanitizedStore = sanitizePublicStore(rawStore as Record<string, unknown>);
  const store: Store = {
    ...sanitizedStore,
    id: sanitizedStore.id || sp.store_id,
    name: sanitizedStore.name || 'Tienda',
    slug: sanitizedStore.slug || '',
    whatsapp: sanitizedStore.whatsapp
      ? String(sanitizedStore.whatsapp)
      : sanitizedStore.owner_whatsapp
      ? String(sanitizedStore.owner_whatsapp)
      : undefined,
    owner_whatsapp: sanitizedStore.owner_whatsapp || sanitizedStore.whatsapp,
    address: sanitizedStore.address || sanitizedStore.zone || 'Cumaná',
    zone: sanitizedStore.zone || 'Cumaná',
    badges: sanitizedStore.badges || [],
    logo_url: sanitizedStore.logo_url,
    has_spidi_split: Boolean(sanitizedStore.has_spidi_split),
  };

  const rawGallery: string[] = [];
  const pushImg = (v: unknown) => {
    if (typeof v === 'string' && v.trim() && !rawGallery.includes(v.trim())) {
      rawGallery.push(v.trim());
    }
  };
  pushImg(product.imageUrl);
  pushImg(product.image_url);
  if (Array.isArray(rawSpecs.gallery)) rawSpecs.gallery.forEach(pushImg);
  if (Array.isArray(rawProduct.images)) rawProduct.images.forEach(pushImg);
  if (Array.isArray(rawProduct.gallery)) rawProduct.gallery.forEach(pushImg);

  const isOutOfStock = typeof product.stock === 'number' && product.stock <= 0;
  const isLowStock = typeof product.stock === 'number' && product.stock > 0 && product.stock < 5;

  const {
    precioActualUsd: currentUSD,
    precioOriginalUsd: originalPriceUSD,
    porcentajeDescuento: displayDiscount,
    tieneDescuento: hasDiscount,
  } = calcularPrecioProducto(product);

  const specEntries = Object.entries(rawSpecs).filter(
    ([k, v]) =>
      k !== 'gallery' &&
      !k.startsWith('is_') &&
      !k.startsWith('has_') &&
      !k.includes('wholesale') &&
      v !== null &&
      v !== undefined &&
      typeof v !== 'object' &&
      String(v).trim() !== ''
  );

  return (
    <div className="pdp aura-light">
      <ProductTopBar tasa={tasa} />

      <main className="pdp-main">
        <div className="pdp-grid">
          <ProductGallery
            images={rawGallery}
            productName={product.name}
            clearanceBadge={product.is_clearance ? product.clearance_badge : undefined}
          />

          <div className="pdp-info">
            <div className="pdp-head">
              <div className="pdp-head__meta">
                {store.slug ? (
                  <Link href={`/${store.slug}`} className="pdp-head__store">
                    {store.name}
                  </Link>
                ) : (
                  <span className="pdp-head__store">{store.name}</span>
                )}
                <span className="pdp-head__loc">
                  <MapPin size={12} />
                  {store.zone || store.address}
                </span>
              </div>

              <h1 className="pdp-title">{product.name}</h1>

              <span
                className={`ui-status ${
                  isOutOfStock ? 'ui-status--out' : isLowStock ? 'ui-status--low' : 'ui-status--ok'
                }`}
              >
                <span className="ui-status__dot" />
                {isOutOfStock
                  ? 'Agotado'
                  : isLowStock
                  ? `Quedan ${product.stock}`
                  : 'Disponible'}
              </span>
            </div>

            <ProductActions
              product={product}
              store={store}
              tasa={tasa}
              currentUSD={currentUSD}
              originalPriceUSD={originalPriceUSD}
              displayDiscount={displayDiscount}
              hasDiscount={hasDiscount}
              initialMode={
                modoParam === 'circulo' || modoParam === 'círculo' ? 'circulo' : 'individual'
              }
            />

            {product.variants && product.variants.length > 0 ? (
              <>
                <hr className="ui-divider" />
                {product.variants.map((v, idx) =>
                  v.options && v.options.length > 0 ? (
                    <section key={`${v.label}-${idx}`} className="pdp-section">
                      <h2 className="pdp-section__title">{v.label || 'Opciones'}</h2>
                      <div className="pdp-chips">
                        {v.options.map((opt) => (
                          <span key={opt} className="ui-chip">
                            {opt}
                          </span>
                        ))}
                      </div>
                    </section>
                  ) : null
                )}
              </>
            ) : product.sizes && product.sizes.length > 0 ? (
              <>
                <hr className="ui-divider" />
                <section className="pdp-section">
                  <h2 className="pdp-section__title">Tallas</h2>
                  <div className="pdp-chips">
                    {product.sizes.map((sz) => (
                      <span key={sz} className="ui-chip">
                        {sz}
                      </span>
                    ))}
                  </div>
                </section>
              </>
            ) : null}

            {product.description && (
              <>
                <hr className="ui-divider" />
                <section className="pdp-section">
                  <h2 className="pdp-section__title">Detalles</h2>
                  <p className="pdp-desc">{product.description}</p>
                </section>
              </>
            )}

            {specEntries.length > 0 && (
              <>
                <hr className="ui-divider" />
                <section className="pdp-section">
                  <h2 className="pdp-section__title">Especificaciones</h2>
                  <div className="pdp-specs">
                    {specEntries.map(([label, val]) => (
                      <div key={label}>
                        <span className="pdp-spec__k">{label}</span>
                        <span className="pdp-spec__v">{String(val)}</span>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}

            {store.badges && store.badges.length > 0 && (
              <>
                <hr className="ui-divider" />
                <div className="pdp-badges">
                  {store.badges.map((b) => (
                    <span key={b} className="pdp-badge">
                      <CheckCircle size={11} />
                      <span>{b}</span>
                    </span>
                  ))}
                </div>
              </>
            )}

            <div style={{ marginTop: '0.75rem', display: 'flex', justifyContent: 'flex-end' }}>
              <ReportButton
                targetType="product"
                targetId={product.id}
                targetName={`${product.name} (${store.name})`}
                storeId={store.id}
              />
            </div>
          </div>
        </div>
      </main>
      <LegalFooter />
    </div>
  );
}
