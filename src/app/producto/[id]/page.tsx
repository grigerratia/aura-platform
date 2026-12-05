import { createClient } from '@/lib/server';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { MapPin, CheckCircle } from 'lucide-react';
import getDolarTasa from '@/util/getDolarTasa';
import { calcularPrecioProducto } from '@/lib/precios';
import { Product, Store } from '@/types';
import ProductTopBar from './ProductTopBar';
import ProductGallery from './ProductGallery';
import ProductActions from './ProductActions';
import './producto.css';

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

  const supabase = await createClient();

  let query = supabase
    .from('store_products')
    .select('*, products (*), stores (*)')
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
  const rawSpecs = rawProduct.specs && typeof rawProduct.specs === 'object' ? rawProduct.specs : {};
  const rawMeta = sp.metadata && typeof sp.metadata === 'object' ? sp.metadata : {};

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

  const product: Product = {
    ...rawProduct,
    id: rawProduct.id || productId,
    store_product_id: sp.id,
    imageUrl: rawProduct.imageUrl || rawProduct.image_url || '',
    image_url: rawProduct.image_url || rawProduct.imageUrl || '',
    price: Number(sp.price || rawProduct.price || 0),
    regular_price_usd: rawProduct.regular_price_usd
      ? Number(rawProduct.regular_price_usd)
      : Number(sp.price || rawProduct.price || 0),
    aura_price_usd: rawProduct.aura_price_usd
      ? Number(rawProduct.aura_price_usd)
      : Number(sp.price || rawProduct.price || 0),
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
    is_clearance: Boolean(sp.discount_percent && sp.discount_percent >= 20),
    clearance_badge: sp.discount_percent ? `${sp.discount_percent}% OFF` : undefined,
  };

  const store: Store = {
    id: rawStore.id || sp.store_id,
    name: rawStore.name || 'Tienda Oficial',
    slug: rawStore.slug || '',
    whatsapp: rawStore.whatsapp || rawStore.owner_whatsapp,
    owner_whatsapp: rawStore.owner_whatsapp || rawStore.whatsapp,
    address: rawStore.address || rawStore.zone || 'Cumaná, Sucre',
    zone: rawStore.zone || 'Cumaná Centro',
    badges: rawStore.badges || ['Punto de Venta', 'Delivery Local', 'Garantía en Local'],
    logo_url: rawStore.logo_url,
  };

  // Galería completa (portada + fotos adicionales en specs.gallery / images)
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
        <nav className="pdp-crumb" aria-label="Ruta">
          <Link href="/">Inicio</Link>
          <span>/</span>
          {store.slug ? <Link href={`/${store.slug}`}>{store.name}</Link> : <span>{store.name}</span>}
          <span>/</span>
          <span className="pdp-crumb__current">{product.name}</span>
        </nav>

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
                  ? 'Agotado temporalmente'
                  : isLowStock
                  ? `Últimas ${product.stock} unidades en tienda`
                  : 'Disponible en tienda física'}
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
              initialMode={modoParam === 'manada' ? 'manada' : 'individual'}
            />

            {/* Variantes o tallas */}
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
                  <h2 className="pdp-section__title">Tallas disponibles</h2>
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

            {/* Descripción */}
            {product.description && (
              <>
                <hr className="ui-divider" />
                <section className="pdp-section">
                  <h2 className="pdp-section__title">Acerca de este producto</h2>
                  <p className="pdp-desc">{product.description}</p>
                </section>
              </>
            )}

            {/* Especificaciones */}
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

            {/* Tienda al pie */}
            <hr className="ui-divider" />
            <section className="pdp-store">
              <div className="pdp-store__row">
                <div className="pdp-store__id">
                  <span className="pdp-store__avatar">{store.name.charAt(0)}</span>
                  <div>
                    <h3 className="pdp-store__name">{store.name}</h3>
                    <p className="pdp-store__loc">{store.address || store.zone}</p>
                  </div>
                </div>

                {store.slug && (
                  <Link href={`/${store.slug}`} className="pdp-store__link">
                    Ver tienda
                  </Link>
                )}
              </div>

              {store.badges && store.badges.length > 0 && (
                <div className="pdp-store__badges">
                  {store.badges.map((b) => (
                    <span key={b} className="pdp-store__badge">
                      <CheckCircle size={11} />
                      <span>{b}</span>
                    </span>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
