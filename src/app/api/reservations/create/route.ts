import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { isStoreVerified } from '@/lib/storeStatus';
import { getEffectiveProduct } from '@/lib/flashDeals';
import { resolveAuraLevel } from '@/lib/auraPoints';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TERMINAL_STATUSES = [
  'completed',
  'COMPLETED_IN_STORE',
  'completada',
  'cancelled',
  'cancelada',
  'ATTENDED_NO_SALE',
  'EXPIRED_NO_SHOW',
  'REJECTED_OUT_OF_STOCK',
];

async function generateUniqueStorePin(storeId: string): Promise<string> {
  const { data: activeRows } = await supabaseAdmin
    .from('reservations')
    .select('pin_code')
    .eq('store_id', storeId)
    .not('status', 'in', `(${TERMINAL_STATUSES.map((s) => `"${s}"`).join(',')})`)
    .limit(500);

  const usedPins = new Set((activeRows || []).map((r: any) => String(r.pin_code || '').trim()));
  for (let i = 0; i < 30; i++) {
    const candidate = String(Math.floor(1000 + Math.random() * 9000));
    if (!usedPins.has(candidate)) return candidate;
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

export async function POST(req: NextRequest) {
  try {
    const user = await getServerAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { error: 'Inicia sesión para apartar este producto.' },
        { status: 401 }
      );
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('full_name, phone, trust_score, is_blocked, block_reason')
      .eq('id', user.id)
      .maybeSingle();

    if (profile?.is_blocked) {
      return NextResponse.json(
        { error: profile.block_reason || 'Cuenta suspendida temporalmente.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const storeId = String(body?.storeId || '').trim();
    const productId = String(body?.productId || '').trim();
    const selectedVariant = String(body?.selectedVariant || 'Estándar').trim().slice(0, 120);
    const mode: 'reserva_3h' | 'apartado_7d' =
      body?.mode === 'apartado_7d' ? 'apartado_7d' : 'reserva_3h';
    const bcvRate = Number(body?.bcvRate || 1);

    if (!UUID_RE.test(storeId) || !UUID_RE.test(productId)) {
      return NextResponse.json({ error: 'Producto o tienda inválidos.' }, { status: 400 });
    }

    // 1. Verificar tienda activa y verificada
    const { data: store, error: storeErr } = await supabaseAdmin
      .from('stores')
      .select('*')
      .eq('id', storeId)
      .maybeSingle();

    if (storeErr) {
      console.error('[Create Reservation] Error leyendo tienda:', storeErr.message);
    }

    if (!store || !isStoreVerified(store)) {
      return NextResponse.json(
        { error: 'Esta tienda no está verificada o se encuentra pausada.' },
        { status: 403 }
      );
    }

    if (mode === 'apartado_7d' && !store.spidi_recipient_agreement_id) {
      return NextResponse.json(
        {
          error:
            'Esta tienda aún no ha activado su receptor SPIDI para apartados de 7 días. Usa Retiro en tienda (3h).',
          code: 'STORE_SPLIT_NOT_CONFIGURED',
        },
        { status: 422 }
      );
    }

    // 2. Verificar inventario y precio real en servidor (nunca confiar en el precio del navegador)
    const { data: sp, error: spErr } = await supabaseAdmin
      .from('store_products')
      .select('*, products(*)')
      .eq('store_id', storeId)
      .eq('product_id', productId)
      .maybeSingle();

    if (spErr) {
      console.error('[Create Reservation] Error leyendo store_products:', spErr.message);
    }

    if (!sp || sp.is_active === false || Number(sp.stock ?? 0) <= 0) {
      return NextResponse.json(
        { error: 'Este producto se encuentra agotado en la tienda.', code: 'OUT_OF_STOCK' },
        { status: 409 }
      );
    }

    const rawProd = ((sp as any).products || {}) as Record<string, any>;
    const meta = (sp.metadata && typeof sp.metadata === 'object' ? sp.metadata : {}) as Record<
      string,
      any
    >;
    const specs = (rawProd.specs && typeof rawProd.specs === 'object' ? rawProd.specs : {}) as Record<
      string,
      any
    >;

    const effective = getEffectiveProduct({
      id: productId,
      name: rawProd.name || 'Producto',
      price: Number(sp.price || rawProd.price || 0),
      regular_price_usd: Number(rawProd.regular_price_usd || sp.price || rawProd.price || 0),
      aura_price_usd: Number(sp.price || rawProd.aura_price_usd || rawProd.price || 0),
      discount_percent: Number(sp.discount_percent || 0),
      has_discount: Boolean(sp.has_discount || meta.has_discount || Number(sp.discount_percent || 0) > 0),
      discount_ends_at: sp.discount_ends_at || meta.discount_ends_at || specs.discount_ends_at || null,
    });

    const serverPriceUsd = Number(Number(effective.aura_price_usd || effective.price || 0).toFixed(2));
    if (!serverPriceUsd || serverPriceUsd <= 0) {
      return NextResponse.json({ error: 'El producto no tiene un precio válido.' }, { status: 400 });
    }

    // 3. Aplicar tope real de reservas 3h simultáneas según Nivel Aura (Bronce:1, Plata:2, Oro:3, Platino:5)
    if (mode === 'reserva_3h') {
      const level = resolveAuraLevel(Number(profile?.trust_score ?? 0));
      const nowIso = new Date().toISOString();
      const { count } = await supabaseAdmin
        .from('reservations')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('payment_type', 'reserva_3h')
        .in('status', ['confirmed', 'confirmada', 'STOCK_VERIFIED', 'QR_ACTIVE', 'ultimo_par'])
        .gt('expires_at', nowIso);

      if ((count ?? 0) >= level.maxActive3hReservations) {
        return NextResponse.json(
          {
            error: `En Nivel ${level.name} puedes tener hasta ${level.maxActive3hReservations} ${
              level.maxActive3hReservations === 1 ? 'reserva 3h activa' : 'reservas 3h activas'
            } a la vez. Completa o cancela una en Reservas para continuar.`,
            code: 'RESERVATION_LIMIT_REACHED',
          },
          { status: 429 }
        );
      }
    }

    const pinCode = await generateUniqueStorePin(storeId);
    const expiresAt =
      mode === 'reserva_3h'
        ? new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString()
        : new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const customerName = String(
      profile?.full_name || body?.customerName || user.user_metadata?.full_name || 'Cliente Aura'
    ).trim();
    const customerPhone = String(
      profile?.phone || body?.customerPhone || user.phone || user.user_metadata?.phone || ''
    )
      .trim()
      .slice(0, 20);

    const basePayload: Record<string, unknown> = {
      user_id: user.id,
      pin_code: pinCode,
      store_id: store.id,
      product_id: productId,
      customer_name: customerName,
      customer_phone: customerPhone,
      selected_size: selectedVariant,
      total_price: serverPriceUsd,
      bcv_rate: bcvRate > 0 ? bcvRate : 1,
      status: mode === 'reserva_3h' ? 'confirmed' : 'STOCK_VERIFIED',
      expires_at: expiresAt,
    };

    const extendedPayload: Record<string, unknown> = {
      ...basePayload,
      product_name: rawProd.name || 'Producto',
      image_url: rawProd.imageUrl || rawProd.image_url || null,
      unlock_fee_usd: 0,
      store_pay_balance_usd: serverPriceUsd,
      payment_method: mode === 'reserva_3h' ? 'en_tienda' : 'pago_movil',
      payment_type: mode,
      current_step: mode === 'reserva_3h' ? 'OPTION_A_TICKET' : 'OPTION_B_LAYAWAY',
    };

    let created: Record<string, any> | null = null;
    let insertErr: { message?: string } | null = null;

    const firstTry = await supabaseAdmin
      .from('reservations')
      .insert([extendedPayload])
      .select('*')
      .single();

    if (!firstTry.error && firstTry.data) {
      created = firstTry.data;
    } else {
      console.warn(
        '[Create Reservation] Fallback a basePayload:',
        firstTry.error?.message || 'Error en insert extendido'
      );
      const fallbackTry = await supabaseAdmin
        .from('reservations')
        .insert([basePayload])
        .select('*')
        .single();
      created = fallbackTry.data || null;
      insertErr = fallbackTry.error || firstTry.error;
    }

    if (!created) {
      console.error('[Create Reservation] Error insertando reserva:', insertErr?.message);
      return NextResponse.json(
        {
          error: 'No se pudo registrar la reserva. Intenta nuevamente.',
          detail: insertErr?.message || undefined,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      reservation: {
        ...created,
        pin: created.pin_code,
        price_usd: serverPriceUsd,
        store_name: store.name,
        product_name: created.product_name || rawProd.name || 'Producto',
        store_whatsapp: store.owner_whatsapp || undefined,
        store_address: store.address || store.zone || undefined,
        product_image: created.image_url || rawProd.imageUrl || rawProd.image_url || undefined,
      },
    });
  } catch (err: any) {
    console.error('[Create Reservation Error]', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al crear la reserva.' },
      { status: 500 }
    );
  }
}
