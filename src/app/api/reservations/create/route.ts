import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { isStoreVerified } from '@/lib/storeStatus';
import { getEffectiveProduct } from '@/lib/flashDeals';
import { resolveAuraLevel } from '@/lib/auraPoints';
import getDolarTasa from '@/util/getDolarTasa';
import {
  markReservationStockReserved,
  reserveStoreProductStock,
} from '@/lib/stockServer';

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

async function generateUniqueStorePin(storeId: string): Promise<string | null> {
  const { data: activeRows } = await supabaseAdmin
    .from('reservations')
    .select('pin_code')
    .eq('store_id', storeId)
    .not('status', 'in', `(${TERMINAL_STATUSES.map((s) => `"${s}"`).join(',')})`)
    .limit(2000);

  const usedPins = new Set((activeRows || []).map((r: any) => String(r.pin_code || '').trim()));
  for (let i = 0; i < 60; i++) {
    const candidate = String(Math.floor(1000 + Math.random() * 9000));
    if (!usedPins.has(candidate)) return candidate;
  }
  return null;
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
    const mode: 'check_stock' | 'reserva_3h' | 'apartado_7d' =
      body?.mode === 'apartado_7d'
        ? 'apartado_7d'
        : body?.mode === 'reserva_3h'
        ? 'reserva_3h'
        : 'check_stock';

    if (!UUID_RE.test(storeId) || !UUID_RE.test(productId)) {
      return NextResponse.json({ error: 'Producto o tienda inválidos.' }, { status: 400 });
    }

    // 1. Tasa oficial BCV autoritativa en servidor + tienda + inventario en paralelo
    const [serverBcvRate, { data: store, error: storeErr }, { data: sp, error: spErr }] =
      await Promise.all([
        getDolarTasa(),
        supabaseAdmin.from('stores').select('*').eq('id', storeId).maybeSingle(),
        supabaseAdmin
          .from('store_products')
          .select('*, products(*)')
          .eq('store_id', storeId)
          .eq('product_id', productId)
          .maybeSingle(),
      ]);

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

    const rawProd = ((sp as any)?.products || {}) as Record<string, any>;
    const nowIso = new Date().toISOString();

    // 2. Evitar duplicados: si el usuario ya tiene una solicitud/reserva activa vigente para este mismo producto, reanudarla
    const { data: existingActive } = await supabaseAdmin
      .from('reservations')
      .select('*')
      .eq('user_id', user.id)
      .eq('store_id', storeId)
      .eq('product_id', productId)
      .not('status', 'in', `(${TERMINAL_STATUSES.map((s) => `"${s}"`).join(',')})`)
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingActive) {
      return NextResponse.json({
        success: true,
        resumed: true,
        reservation: {
          ...existingActive,
          pin: existingActive.pin_code,
          price_usd: Number(existingActive.total_price || 0),
          store_name: store.name,
          product_name: existingActive.product_name || rawProd.name || 'Producto',
          store_whatsapp: store.owner_whatsapp || undefined,
          store_address: store.address || store.zone || undefined,
          product_image:
            existingActive.image_url || rawProd.imageUrl || rawProd.image_url || undefined,
        },
      });
    }

    if (spErr) {
      console.error('[Create Reservation] Error leyendo store_products:', spErr.message);
    }

    if (!sp || sp.is_active === false || Number(sp.stock ?? 0) <= 0) {
      return NextResponse.json(
        { error: 'Este producto se encuentra agotado en la tienda.', code: 'OUT_OF_STOCK' },
        { status: 409 }
      );
    }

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

    // 3. Aplicar límites de concurrencia para todos los modos (evita agotamiento de PINs y spam en Mostrador)
    const level = resolveAuraLevel(Number(profile?.trust_score ?? 0));
    const maxOpenForMode =
      mode === 'reserva_3h'
        ? level.maxActive3hReservations
        : level.maxActive3hReservations + 1;

    const { count: openCount } = await supabaseAdmin
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .in('status', [
        'pending',
        'pendiente',
        'PENDING_STOCK_CHECK',
        'confirmed',
        'confirmada',
        'STOCK_VERIFIED',
        'QR_ACTIVE',
        'ultimo_par',
      ])
      .gt('expires_at', nowIso);

    if ((openCount ?? 0) >= maxOpenForMode) {
      return NextResponse.json(
        {
          error: `En Nivel ${level.name} puedes mantener hasta ${level.maxActive3hReservations} ${
            level.maxActive3hReservations === 1 ? 'solicitud/reserva activa' : 'solicitudes/reservas activas'
          } a la vez. Completa o cancela una en Reservas para continuar.`,
          code: 'RESERVATION_LIMIT_REACHED',
        },
        { status: 429 }
      );
    }

    const pinCode = await generateUniqueStorePin(storeId);
    if (!pinCode) {
      return NextResponse.json(
        { error: 'La tienda tiene demasiadas solicitudes simultáneas. Intenta en un minuto.' },
        { status: 503 }
      );
    }

    // Si es reserva directa 3h sin semáforo previo, apartar stock de inmediato
    let stockReservedNow = false;
    if (mode === 'reserva_3h') {
      const holdRes = await reserveStoreProductStock({
        storeId: store.id,
        productId,
        units: 1,
      });
      if (!holdRes.ok) {
        return NextResponse.json(
          { error: 'Este producto acaba de agotarse en la tienda.', code: 'OUT_OF_STOCK' },
          { status: 409 }
        );
      }
      stockReservedNow = true;
    }

    const expiresAt =
      mode === 'check_stock'
        ? new Date(Date.now() + 10 * 60 * 1000).toISOString() // Auto-limpieza en 10 minutos
        : mode === 'reserva_3h'
        ? new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString()
        : new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const initialStatus =
      mode === 'check_stock'
        ? 'pending'
        : mode === 'reserva_3h'
        ? 'confirmed'
        : 'STOCK_VERIFIED';

    const initialStep =
      mode === 'check_stock'
        ? 'WAITING_VERIFICATION'
        : mode === 'reserva_3h'
        ? 'OPTION_A_TICKET'
        : 'OPTION_B_LAYAWAY';

    const customerName = String(
      profile?.full_name || body?.customerName || user.user_metadata?.full_name || 'Cliente Aura'
    ).trim();
    const customerPhone = String(
      profile?.phone || body?.customerPhone || user.phone || user.user_metadata?.phone || ''
    )
      .trim()
      .slice(0, 20);

    const bcvRate = serverBcvRate > 0 ? serverBcvRate : 1;

    const basePayload: Record<string, unknown> = {
      user_id: user.id,
      pin_code: pinCode,
      store_id: store.id,
      product_id: productId,
      customer_name: customerName,
      customer_phone: customerPhone,
      selected_size: selectedVariant,
      total_price: serverPriceUsd,
      bcv_rate: bcvRate,
      status: initialStatus,
      expires_at: expiresAt,
    };

    const extendedPayload: Record<string, unknown> = {
      ...basePayload,
      product_name: rawProd.name || 'Producto',
      image_url: rawProd.imageUrl || rawProd.image_url || null,
      unlock_fee_usd: 0,
      store_pay_balance_usd: serverPriceUsd,
      payment_method: mode === 'apartado_7d' ? 'pago_movil' : 'en_tienda',
      payment_type: mode === 'apartado_7d' ? 'apartado_7d' : 'reserva_3h',
      current_step: initialStep,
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

    if (stockReservedNow) {
      await markReservationStockReserved(created.id, true);
      created.stock_reserved = true;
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
