import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMPLETED_STATUSES = new Set(['completed', 'COMPLETED_IN_STORE', 'completada']);

export async function POST(req: NextRequest) {
  try {
    const user = await getServerAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { error: 'Inicia sesión para calificar tu experiencia.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const storeId = String(body?.storeId || '').trim();
    const reservationId = String(body?.reservationId || '').trim();
    const pin = String(body?.pin || '').trim();
    const rating = Math.trunc(Number(body?.rating || 0));

    if (!UUID_RE.test(storeId) || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json(
        { error: 'Calificación o tienda inválida.' },
        { status: 400 }
      );
    }

    // Verificar que el usuario tiene una compra realmente completada en esta tienda
    let reservation: any = null;
    if (UUID_RE.test(reservationId)) {
      const { data } = await supabaseAdmin
        .from('reservations')
        .select('id, user_id, store_id, status, pin_code')
        .eq('id', reservationId)
        .eq('store_id', storeId)
        .maybeSingle();
      reservation = data;
    } else if (pin) {
      const { data } = await supabaseAdmin
        .from('reservations')
        .select('id, user_id, store_id, status, pin_code')
        .eq('store_id', storeId)
        .eq('pin_code', pin)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      reservation = data;
    }

    if (
      !reservation ||
      reservation.user_id !== user.id ||
      !COMPLETED_STATUSES.has(String(reservation.status || ''))
    ) {
      return NextResponse.json(
        { error: 'Solo puedes calificar compras verificadas y completadas en tienda.' },
        { status: 403 }
      );
    }

    // Evitar doble calificación de la misma compra
    const { data: existing } = await supabaseAdmin
      .from('store_reviews')
      .select('id')
      .eq('store_id', storeId)
      .eq('user_id', user.id)
      .ilike('comment', `%#${reservation.pin_code || pin}%`)
      .limit(1)
      .maybeSingle();

    if (!existing) {
      const payloadWithResId = {
        store_id: storeId,
        user_id: user.id,
        reservation_id: reservation.id,
        rating,
        comment: `Calificación PIN #${reservation.pin_code || pin}`,
      };

      const { error: insErr } = await supabaseAdmin.from('store_reviews').insert(payloadWithResId);
      if (insErr && String(insErr.message || '').includes('reservation_id')) {
        await supabaseAdmin.from('store_reviews').insert({
          store_id: storeId,
          user_id: user.id,
          rating,
          comment: `Calificación PIN #${reservation.pin_code || pin}`,
        });
      }
    }

    const { data: storeData } = await supabaseAdmin
      .from('stores')
      .select('rating, reviews_count')
      .eq('id', storeId)
      .maybeSingle();

    return NextResponse.json({
      success: true,
      rating: Number(storeData?.rating || rating),
      reviewsCount: Number(storeData?.reviews_count || 1),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'No se pudo registrar la calificación.' },
      { status: 500 }
    );
  }
}
