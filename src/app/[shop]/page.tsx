import type { Metadata } from 'next';
import { supabase } from '@/lib/supabase';
import { supabaseAdmin, supabaseAdminStatus } from '@/lib/supabaseAdmin';
import ShopProductGrid from '@/components/ShopProductGrid';
import GetDolarTasa from '@/util/getDolarTasa';
import Header from '@/components/Header';
import { Product } from '@/types';
import { isStoreVerified, PUBLIC_STORE_COLUMNS, sanitizePublicStore } from '@/lib/storeStatus';
import { getEffectiveProduct } from '@/lib/flashDeals';
import { buildWhatsAppUrl } from '@/lib/currency';
import { MapPin, CheckCircle, ShieldCheck, MessageCircle } from 'lucide-react';
import Link from 'next/link';
import ReportButton from '@/components/ui/ReportButton';
import LegalFooter from '@/components/ui/LegalFooter';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ shop: string }>;
}): Promise<Metadata> {
  try {
    const { shop } = await params;
    const query = supabaseAdminStatus.ok
      ? supabaseAdmin.from('stores').select('*').eq('slug', shop).maybeSingle()
      : supabase.from('stores').select(PUBLIC_STORE_COLUMNS).eq('slug', shop).maybeSingle();
    const { data: rawStore } = await query;
    if (!rawStore || !isStoreVerified(rawStore)) {
      return { title: 'Tienda · Aura' };
    }
    const title = `${rawStore.name} · Vitrina Verificada en Aura`;
    const desc =
      rawStore.description ||
      `Explora el inventario real de ${rawStore.name} en ${rawStore.zone || rawStore.city || 'Venezuela'} y aparta en segundos con Aura.`;
    const img = rawStore.logo_url || '/logo-h-512.png';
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
    return { title: 'Tienda · Aura' };
  }
}

export default async function ShopPage({ params }: { params: Promise<{ shop: string }> }) {
  const { shop } = await params;

  const storeQuery = supabaseAdminStatus.ok
    ? supabaseAdmin.from('stores').select('*').eq('slug', shop).maybeSingle()
    : supabase.from('stores').select(PUBLIC_STORE_COLUMNS).eq('slug', shop).maybeSingle();

  const [tasa, { data: rawStore, error: storeError }] = await Promise.all([
    GetDolarTasa(),
    storeQuery,
  ]);

  if (storeError || !rawStore || !isStoreVerified(rawStore)) {
    return (
      <main className="aura-payres aura-light">
        <div className="aura-payres__card">
          <span className="aura-payres__icon aura-payres__icon--sky">
            <ShieldCheck size={26} />
          </span>
          <h1 className="aura-payres__title">
            {rawStore && !isStoreVerified(rawStore) ? 'Tienda no disponible' : 'Tienda no encontrada'}
          </h1>
          <Link href="/" className="ui-btn ui-btn--sky">
            Ir a Aura
          </Link>
        </div>
      </main>
    );
  }

  const store = sanitizePublicStore(rawStore as Record<string, unknown>);

  const { data: inventory } = await supabase
    .from('store_products')
    .select(
      'id, price, stock, discount_percent, discount_ends_at, has_discount, is_wholesale, wholesale_min_units, wholesale_price_usd, metadata, is_active, products (*)'
    )
    .eq('store_id', store.id)
    .eq('is_active', true)
    .gt('stock', 0);

  const products: Product[] = (inventory || []).map((item: any) => {
    const rawProd = item.products || {};
    const meta = item.metadata && typeof item.metadata === 'object' ? item.metadata : {};
    const specs = rawProd.specs && typeof rawProd.specs === 'object' ? rawProd.specs : {};
    const price = Number(item.price || rawProd.price || 0);
    const regularPrice = Number(rawProd.regular_price_usd || price);
    const discountPercent = Number(
      item.discount_percent || rawProd.discount_percent || rawProd.discount_percentage || 0
    );
    const discountEndsAt = item.discount_ends_at || meta.discount_ends_at || specs.discount_ends_at || null;
    const hasDiscount = Boolean(item.has_discount || meta.has_discount || discountPercent > 0);

    const baseProd: Product = {
      ...rawProd,
      id: rawProd.id || item.id,
      name: rawProd.name || 'Producto',
      imageUrl: rawProd.image_url || rawProd.imageUrl,
      image_url: rawProd.image_url || rawProd.imageUrl,
      price,
      regular_price_usd: regularPrice,
      aura_price_usd: price,
      store_product_id: item.id,
      stock: item.stock ?? 0,
      discount_percent: discountPercent,
      has_discount: hasDiscount,
      discount_ends_at: discountEndsAt,
      is_wholesale: Boolean(item.is_wholesale || meta.is_wholesale || rawProd.is_wholesale || specs.is_wholesale),
      wholesale_min_units: Number(
        item.wholesale_min_units || meta.wholesale_min_units || rawProd.wholesale_min_units || specs.wholesale_min_units || 6
      ),
      wholesale_price_usd:
        Number(item.wholesale_price_usd || meta.wholesale_price_usd || rawProd.wholesale_price_usd || specs.wholesale_price_usd || 0) ||
        undefined,
      store_id: store.id,
      sizes: rawProd.sizes || [],
    };

    const effective = getEffectiveProduct(baseProd);
    const effectiveDisc = Number(effective.discount_percent || 0);

    return {
      ...effective,
      is_clearance: effectiveDisc >= 15 || (item.stock && item.stock <= 2),
      clearance_badge: effectiveDisc > 0 ? `-${effectiveDisc}%` : undefined,
    };
  });

  const badges = store.badges || [];
  const waLink = buildWhatsAppUrl(
    store.owner_whatsapp || store.whatsapp,
    `Hola ${store.name}, vi sus productos en Aura.`
  );

  return (
    <div className="aura-shop aura-light">
      <Header stores={[store]} initialTasa={tasa} />

      <section className="aura-shop__hero">
        <div className="aura-shop__hero-inner">
          <div className="aura-shop__head">
            <div className="aura-shop__id">
              <div className="aura-shop__logo">
                {store.logo_url && store.logo_url.trim() !== '' ? (
                  <img src={store.logo_url} alt={store.name} />
                ) : (
                  store.name.charAt(0).toUpperCase()
                )}
              </div>

              <div style={{ minWidth: 0 }}>
                <div className="aura-shop__name-row">
                  <h1 className="aura-shop__name">{store.name}</h1>
                  {store.verification_status === 'PENDING_REVIEW' ? (
                    <span className="ui-mtag ui-mtag--sun">En revisión</span>
                  ) : store.verification_status === 'DRAFT_UNVERIFIED' ? (
                    <span className="ui-mtag ui-mtag--soft">Borrador</span>
                  ) : (
                    <span className="ui-mtag ui-mtag--aurora">
                      <ShieldCheck size={12} />
                      Verificada
                    </span>
                  )}
                </div>

                {store.description && <p className="aura-shop__desc">{store.description}</p>}

                <div className="aura-shop__meta">
                  <span className="aura-shop__meta-item">
                    <MapPin size={13} style={{ color: 'var(--aura-sky)' }} />
                    {store.address || store.zone || 'Cumaná'}
                  </span>
                  <span>·</span>
                  <span className="aura-num">{products.length} productos</span>
                  <span>·</span>
                  <span className="aura-num">BCV {tasa} Bs.</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {waLink && (
                <a
                  href={waLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-btn ui-btn--aurora ui-btn--sm ui-btn--auto"
                >
                  <MessageCircle size={15} />
                  <span>WhatsApp</span>
                </a>
              )}
              <ReportButton
                targetType="store"
                targetId={store.id}
                targetName={store.name}
                storeId={store.id}
              />
            </div>
          </div>

          {badges.length > 0 && (
            <div className="aura-shop__badges">
              {badges.map((badge: string) => (
                <span key={badge} className="aura-shop__badge">
                  <CheckCircle size={12} />
                  {badge}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      <main className="aura-shop__main">
        {products.length > 0 ? (
          <ShopProductGrid products={products} store={store} tasa={tasa} />
        ) : (
          <div className="aura-empty">
            <h2 className="aura-empty__title">Sin productos activos</h2>
          </div>
        )}
      </main>
      <LegalFooter />
    </div>
  );
}
