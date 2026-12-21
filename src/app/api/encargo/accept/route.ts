import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { isStoreVerified } from '@/lib/storeStatus';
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

async function generateUniqueStorePin(storeId: string): Promise<string> {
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
  return String(Math.floor(1000 + Math.random() * 9000));
}

export async function POST(req: NextRequest) {
  try {
    const user = await getServerAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { error: 'Inicia sesión para aceptar esta cotización.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const quoteId = String(body?.quoteId || '').trim();
    if (!UUID_RE.test(quoteId)) {
      return NextResponse.json({ error: 'Cotización inválida.' }, { status: 400 });
    }

    const [serverBcvRate, { data: profile }, { data: quote, error: qErr }] = await Promise.all([
      getDolarTasa(),
      supabaseAdmin
        .from('profiles')
        .select('full_name, phone, trust_score, is_blocked, block_reason')
        .eq('id', user.id)
        .maybeSingle(),
      supabaseAdmin.from('encargo_quotes').select('*').eq('id', quoteId).maybeSingle(),
    ]);

    if (profile?.is_blocked) {
      return NextResponse.json(
        { error: profile.block_reason || 'Tu cuenta está suspendida temporalmente.' },
        { status: 403 }
      );
    }

    if (qErr || !quote) {
      return NextResponse.json({ error: 'Cotización no encontrada.' }, { status: 404 });
    }

    const [{ data: targetStore }, { data: reqRow }] = await Promise.all([
      supabaseAdmin.from('stores').select('*').eq('id', quote.store_id).maybeSingle(),
      quote.request_id
        ? supabaseAdmin
            .from('encargo_requests')
            .select('id, user_id, query_text, status, expires_at')
            .eq('id', quote.request_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    if (!targetStore || !isStoreVerified(targetStore)) {
      return NextResponse.json(
        { error: 'Este comercio ya no está disponible.' },
        { status: 403 }
      );
    }

    if (reqRow?.user_id && reqRow.user_id !== user.id) {
      return NextResponse.json(
        { error: 'Solo quien publicó el Encargo puede elegir la oferta ganadora.' },
        { status: 403 }
      );
    }

    const level = resolveAuraLevel(Number(profile?.trust_score ?? 0));
    const nowIso = new Date().toISOString();
    const { count } = await supabaseAdmin
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .in('payment_type', ['reserva_3h', 'ultimo_par'])
      .in('status', ['confirmed', 'confirmada', 'QR_ACTIVE'])
      .gt('expires_at', nowIso);

    if ((count ?? 0) >= level.maxActive3hReservations) {
      return NextResponse.json(
        {
          error: `En Nivel ${level.name} puedes tener hasta ${level.maxActive3hReservations} ${
            level.maxActive3hReservations === 1 ? 'reserva 3h activa' : 'reservas 3h activas'
          }. Completa o cancela una antes de aceptar otra oferta.`,
          code: 'RESERVATION_LIMIT_REACHED',
        },
        { status: 429 }
      );
    }

    const pin = await generateUniqueStorePin(targetStore.id);
    const expiresAt = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
    const queryText = reqRow?.query_text || 'Artículo Consultado';
    const priceUsd = Number(Number(quote.price_usd || 0).toFixed(2));
    if (priceUsd <= 0) {
      return NextResponse.json({ error: 'El precio cotizado es inválido.' }, { status: 400 });
    }

    let validProductId: string | null = null;
    let reservedAutoSeeded = false;
    if (UUID_RE.test(String(quote.auto_seeded_product_id || ''))) {
      const { data: prodCheck } = await supabaseAdmin
        .from('products')
        .select('id')
        .eq('id', quote.auto_seeded_product_id)
        .maybeSingle();
      if (prodCheck?.id) {
        validProductId = prodCheck.id;
        const hold = await reserveStoreProductStock({
          storeId: targetStore.id,
          productId: prodCheck.id,
          units: 1,
        });
        reservedAutoSeeded = hold.ok;
      }
    }

    try {
      await supabaseAdmin
        .from('encargo_quotes')
        .update({ status: 'ACCEPTED_BY_BUYER', pin_code: pin })
        .eq('id', quoteId);
    } catch {
      await supabaseAdmin
        .from('encargo_quotes')
        .update({ status: 'ACCEPTED_BY_BUYER' })
        .eq('id', quoteId);
    }

    if (quote.request_id) {
      await supabaseAdmin
        .from('encargo_requests')
        .update({ status: 'LOCKED_WINNER' })
        .eq('id', quote.request_id);

      await supabaseAdmin
        .from('encargo_quotes')
        .update({ status: 'REJECTED' })
        .eq('request_id', quote.request_id)
        .neq('id', quoteId);
    }

    const customerName = String(
      profile?.full_name || body?.customerName || user.user_metadata?.full_name || 'Comprador Aura'
    ).trim();
    const customerPhone = String(
      profile?.phone || body?.customerPhone || user.user_metadata?.phone || ''
    )
      .trim()
      .slice(0, 20);
    const bcvRate = serverBcvRate > 0 ? serverBcvRate : 1;

    const basePayload: Record<string, unknown> = {
      user_id: user.id,
      pin_code: pin,
      store_id: targetStore.id,
      product_id: validProductId,
      customer_name: customerName,
      customer_phone: customerPhone,
      selected_size: 'Única',
      total_price: priceUsd,
      bcv_rate: bcvRate,
      status: 'confirmed',
      expires_at: expiresAt,
    };

    const extendedPayload: Record<string, unknown> = {
      ...basePayload,
      product_name: queryText,
      image_url: quote.photo_url || null,
      unlock_fee_usd: 0,
      store_pay_balance_usd: priceUsd,
      payment_method: 'en_tienda',
      payment_type: 'reserva_3h',
      current_step: 'OPTION_A_TICKET',
      category_archetype: 'RETAIL_STANDARD',
    };

    let resData: Record<string, any> | null = null;
    const firstTry = await supabaseAdmin
      .from('reservations')
      .insert([extendedPayload])
      .select('*')
      .single();

    if (!firstTry.error && firstTry.data) {
      resData = firstTry.data;
    } else {
      const secondTry = await supabaseAdmin
        .from('reservations')
        .insert([basePayload])
        .select('*')
        .single();
      resData = secondTry.data || null;
    }

    if (!resData) {
      return NextResponse.json(
        { error: 'No se pudo generar el ticket de reserva del Encargo.' },
        { status: 500 }
      );
    }

    if (reservedAutoSeeded) {
      await markReservationStockReserved(resData.id, true);
    }

    const revealedStore = {
      id: targetStore.id,
      name: targetStore.name,
      slug: targetStore.slug,
      address: targetStore.address || targetStore.zone || 'Centro',
      whatsapp: String(targetStore.owner_whatsapp || targetStore.whatsapp || ''),
      logo_url: targetStore.logo_url,
      rating: targetStore.rating || 4.9,
    };

    return NextResponse.json({
      success: true,
      revealedStore,
      reservation: {
        id: resData.id,
        user_id: user.id,
        pin: resData.pin_code || pin,
        pin_code: resData.pin_code || pin,
        store_id: targetStore.id,
        store_name: targetStore.name,
        store_whatsapp: String(targetStore.owner_whatsapp || targetStore.whatsapp || ''),
        store_address: targetStore.address || targetStore.zone || 'Centro',
        product_id: validProductId,
        product_name: queryText,
        product_image: quote.photo_url || null,
        customer_name: customerName,
        customer_phone: customerPhone,
        price_usd: priceUsd,
        total_price: priceUsd,
        unlock_fee_usd: 0,
        store_pay_balance_usd: priceUsd,
        bcv_rate: bcvRate,
        status: 'confirmed',
        payment_type: 'reserva_3h',
        current_step: 'OPTION_A_TICKET',
        category_archetype: 'RETAIL_STANDARD',
        expires_at: expiresAt,
        created_at: resData.created_at || nowIso,
      },
    });
  } catch (err: any) {
    console.error('[Encargo Accept Error]', err);
    return NextResponse.json(
      { error: err?.message || 'Error aceptando cotización.' },
      { status: 500 }
    );
  }
}
