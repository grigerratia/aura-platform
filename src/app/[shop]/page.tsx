import { supabase } from '@/lib/supabase';
import ShopProductGrid from '@/components/ShopProductGrid';
import GetDolarTasa from '@/util/getDolarTasa';
import Header from '@/components/Header';
import { Product } from '@/types';
import { MapPin, CheckCircle, ShieldCheck, MessageCircle } from 'lucide-react';
import Link from 'next/link';

export default async function ShopPage({ params }: { params: Promise<{ shop: string }> }) {
  const { shop } = await params;

  const [tasa, { data: store, error: storeError }] = await Promise.all([
    GetDolarTasa(),
    supabase.from('stores').select('*').eq('slug', shop).single(),
  ]);

  if (storeError || !store) {
    return (
      <main className="aura-payres aura-light">
        <div className="aura-payres__card">
          <span className="aura-payres__icon aura-payres__icon--sky">
            <ShieldCheck size={26} />
          </span>
          <h1 className="aura-payres__title">Tienda no encontrada</h1>
          <Link href="/" className="ui-btn ui-btn--sky">
            Ir a Aura
          </Link>
        </div>
      </main>
    );
  }

  const { data: inventory } = await supabase
    .from('store_products')
    .select('id, price, stock, discount_percent, is_active, products (*)')
    .eq('store_id', store.id)
    .eq('is_active', true);

  const products: Product[] = (inventory || []).map((item: any) => {
    const rawProd = item.products || {};
    const price = Number(item.price || rawProd.price || 10);
    const regularPrice = Number(rawProd.regular_price_usd || price);
    const discountPercent = Number(
      item.discount_percent || rawProd.discount_percent || rawProd.discount_percentage || 0
    );

    let auraPrice = rawProd.aura_price_usd ? Number(rawProd.aura_price_usd) : price;
    if (discountPercent > 0 && regularPrice <= auraPrice) {
      auraPrice = Number((price * (1 - discountPercent / 100)).toFixed(2));
    }

    return {
      ...rawProd,
      id: rawProd.id || item.id,
      name: rawProd.name || 'Producto',
      imageUrl: rawProd.image_url || rawProd.imageUrl,
      image_url: rawProd.image_url || rawProd.imageUrl,
      price,
      regular_price_usd: regularPrice,
      aura_price_usd: auraPrice,
      store_product_id: item.id,
      stock: item.stock ?? 5,
      discount_percent: discountPercent,
      store_id: store.id,
      sizes: rawProd.sizes || [],
      is_clearance: discountPercent >= 15 || (item.stock && item.stock <= 2),
      clearance_badge: discountPercent ? `-${discountPercent}%` : undefined,
    };
  });

  const badges = store.badges || [];
  const waNumber = (store.owner_whatsapp || store.whatsapp || '').toString().replace(/[^0-9]/g, '');
  const waLink = waNumber
    ? `https://wa.me/${waNumber.startsWith('58') ? waNumber : `58${waNumber}`}?text=${encodeURIComponent(
        `Hola ${store.name}, vi sus productos en Aura.`
      )}`
    : null;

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
    </div>
  );
}
