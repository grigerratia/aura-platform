import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';
import { AURA_POINT_RULES } from '@/lib/auraPoints';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type MostradorAction = 'complete_sale' | 'attended_no_sale' | 'no_show';

async function authorizeStoreOperator(req: NextRequest, storeId: string): Promise<boolean> {
  const masterToken = req.cookies.get(COOKIE_MASTER)?.value;
  const masterSession = verificarTokenSesion<{ role: string }>(masterToken);
  if (masterSession?.role === 'master') return true;

  for (const cookie of req.cookies.getAll()) {
    const posSession = verificarTokenSesion<{
      role?: string;
      storeId?: string;
      store_id?: string;
    }>(cookie.value);
    if (
      posSession &&
      (posSession.role === 'master' ||
        posSession.storeId === storeId ||
        posSession.store_id === storeId)
    ) {
      return true;
    }
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return false;

    const [{ data: store }, { data: prof }] = await Promise.all([
      supabaseAdmin.from('stores').select('owner_id').eq('id', storeId).maybeSingle(),
      supabaseAdmin.from('profiles').select('role, store_id').eq('id', user.id).maybeSingle(),
    ]);

    if (prof?.role === 'admin') return true;
    if (store?.owner_id && store.owner_id === user.id) return true;
    if (prof?.store_id && prof.store_id === storeId) return true;
    return false;
  } catch {
    return false;
  }
}

async function resolveCustomerUserId(reservation: any): Promise<string | null> {
  if (reservation.user_id && UUID_RE.test(String(reservation.user_id))) {
    return String(reservation.user_id);
  }
  if (reservation.customer_phone) {
    const rawPhone = String(reservation.customer_phone).replace(/[^0-9]/g, '');
    if (rawPhone.length >= 10) {
      const { data: matched } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .or(`phone.eq.${reservation.customer_phone},phone.eq.${rawPhone}`)
        .limit(1)
        .maybeSingle();
      if (matched?.id) return String(matched.id);
    }
  }
  return null;
}

async function recordPointsIdempotent(params: {
  userId: string;
  reservationId: string;
  eventType: string;
  delta: number;
  description: string;
  referenceKey: string;
}): Promise<{ applied: boolean; newPoints: number }> {
  const { userId, reservationId, eventType, delta, description, referenceKey } = params;

  const { data: prof } = await supabaseAdmin
    .from('profiles')
    .select('trust_score')
    .eq('id', userId)
    .maybeSingle();

  const currentPoints = Math.max(0, Number(prof?.trust_score ?? 0));

  // Idempotencia: si ya se registró este evento, no duplicar puntos
  const { data: existing } = await supabaseAdmin
    .from('aura_point_events')
    .select('id')
    .eq('reference_key', referenceKey)
    .maybeSingle();

  if (existing) {
    return { applied: false, newPoints: currentPoints };
  }

  const newPoints = Math.max(0, currentPoints + delta);

  await supabaseAdmin
    .from('profiles')
    .update({ trust_score: newPoints })
    .eq('id', userId);

  try {
    await supabaseAdmin.from('aura_point_events').insert({
      user_id: userId,
      reservation_id: reservationId,
      event_type: eventType,
      points_delta: delta,
      balance_after: newPoints,
      description,
      reference_key: referenceKey,
    });
  } catch (err) {
    console.warn('[Mostrador Action] No se pudo escribir aura_point_events:', err);
  }

  return { applied: true, newPoints };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = body?.action as MostradorAction;
    const storeId = String(body?.storeId || '').trim();
    const reservationId = String(body?.reservationId || '').trim();
    const pin = String(body?.pin || '').trim();

    if (!['complete_sale', 'attended_no_sale', 'no_show'].includes(action)) {
      return NextResponse.json({ error: 'Acción de mostrador inválida.' }, { status: 400 });
    }
    if (!UUID_RE.test(storeId)) {
      return NextResponse.json({ error: 'storeId inválido.' }, { status: 400 });
    }

    const authorized = await authorizeStoreOperator(req, storeId);
    if (!authorized) {
      return NextResponse.json(
        { error: 'No autorizado para operar el mostrador de esta tienda.' },
        { status: 401 }
      );
    }

    let reservation: any = null;
    if (UUID_RE.test(reservationId)) {
      const { data } = await supabaseAdmin
        .from('reservations')
        .select('*')
        .eq('id', reservationId)
        .eq('store_id', storeId)
        .maybeSingle();
      reservation = data;
    } else if (pin) {
      const { data } = await supabaseAdmin
        .from('reservations')
        .select('*')
        .eq('pin_code', pin)
        .eq('store_id', storeId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      reservation = data;
    }

    if (!reservation) {
      return NextResponse.json({ error: 'Reserva no encontrada en esta tienda.' }, { status: 404 });
    }

    const nowIso = new Date().toISOString();
    const customerUserId = await resolveCustomerUserId(reservation);

    // 1. ENTREGA Y COBRO COMPLETADO -> acreditar Puntos Aura reales
    if (action === 'complete_sale') {
      await supabaseAdmin
        .from('reservations')
        .update({ status: 'completed', updated_at: nowIso })
        .eq('id', reservation.id)
        .eq('store_id', storeId);

      const isSpidiPaid =
        reservation.spidi_split_status === 'paid' ||
        reservation.spidi_split_status === 'accredited' ||
        reservation.spidi_store_status === 'paid' ||
        reservation.spidi_store_status === 'accredited' ||
        reservation.payment_type === 'apartado_7d';
      const isManada = reservation.aura_fee_mode === 'manadas';

      const delta = isManada
        ? AURA_POINT_RULES.PURCHASE_MANADA
        : isSpidiPaid
        ? AURA_POINT_RULES.PURCHASE_SPIDI
        : AURA_POINT_RULES.PURCHASE_3H;

      let newPoints: number | null = null;
      let pointsAwarded = 0;

      if (customerUserId) {
        const resPts = await recordPointsIdempotent({
          userId: customerUserId,
          reservationId: reservation.id,
          eventType: isManada ? 'PURCHASE_MANADA' : isSpidiPaid ? 'PURCHASE_SPIDI' : 'PURCHASE_3H',
          delta,
          description: `Compra completada en tienda (#${reservation.pin_code || ''})`,
          referenceKey: `complete_${reservation.id}`,
        });
        newPoints = resPts.newPoints;
        pointsAwarded = resPts.applied ? delta : 0;
      }

      return NextResponse.json({
        success: true,
        status: 'completed',
        pointsAwarded,
        newPoints,
      });
    }

    // 2. CLIENTE ASISTIÓ PERO NO LLEVÓ -> reembolso real a Billetera Aura (con supabaseAdmin)
    if (action === 'attended_no_sale') {
      await supabaseAdmin
        .from('reservations')
        .update({
          status: 'ATTENDED_NO_SALE',
          updated_at: nowIso,
        })
        .eq('id', reservation.id)
        .eq('store_id', storeId);

      const feeFromRes = Number(reservation.unlock_fee_usd || 0);
      const customCredit =
        body.creditAmountUsd !== undefined ? Number(body.creditAmountUsd) : null;
      const maxAllowedCredit = Number(reservation.total_price || feeFromRes || 0);
      const creditToApply =
        customCredit !== null && Number.isFinite(customCredit) && customCredit > 0
          ? Number(Math.min(customCredit, Math.max(feeFromRes, maxAllowedCredit)).toFixed(2))
          : Number(feeFromRes.toFixed(2));

      let creditedUsd = 0;
      let newWalletBalance: number | null = null;

      if (customerUserId && creditToApply > 0) {
        const { data: alreadyRefunded } = await supabaseAdmin
          .from('wallet_transactions')
          .select('id')
          .eq('user_id', customerUserId)
          .eq('reservation_id', reservation.id)
          .eq('type', 'CREDIT_FROM_FIT_ISSUE')
          .limit(1)
          .maybeSingle();

        const { data: prof } = await supabaseAdmin
          .from('profiles')
          .select('wallet_credit_usd')
          .eq('id', customerUserId)
          .maybeSingle();

        const currentWallet = Number(prof?.wallet_credit_usd || 0);

        if (!alreadyRefunded) {
          newWalletBalance = Number((currentWallet + creditToApply).toFixed(2));
          await supabaseAdmin
            .from('profiles')
            .update({ wallet_credit_usd: newWalletBalance })
            .eq('id', customerUserId);

          await supabaseAdmin.from('wallet_transactions').insert({
            user_id: customerUserId,
            reservation_id: reservation.id,
            amount_usd: creditToApply,
            type: 'CREDIT_FROM_FIT_ISSUE',
            description: `Garantía de asistencia — saldo a favor (PIN #${reservation.pin_code || ''})`,
          });

          creditedUsd = creditToApply;
        } else {
          newWalletBalance = currentWallet;
        }
      }

      return NextResponse.json({
        success: true,
        status: 'ATTENDED_NO_SALE',
        creditedUsd,
        newWalletBalance,
      });
    }

    // 3. NO-SHOW (no asistió) -> penalización -20 pts (piso 0)
    await supabaseAdmin
      .from('reservations')
      .update({ status: 'EXPIRED_NO_SHOW', updated_at: nowIso })
      .eq('id', reservation.id)
      .eq('store_id', storeId);

    let newPoints: number | null = null;
    if (customerUserId) {
      const resPts = await recordPointsIdempotent({
        userId: customerUserId,
        reservationId: reservation.id,
        eventType: 'NO_SHOW_PENALTY',
        delta: AURA_POINT_RULES.NO_SHOW_PENALTY,
        description: `Reserva vencida sin asistencia (#${reservation.pin_code || ''})`,
        referenceKey: `noshow_${reservation.id}`,
      });
      newPoints = resPts.newPoints;
    }

    return NextResponse.json({
      success: true,
      status: 'EXPIRED_NO_SHOW',
      pointsDelta: AURA_POINT_RULES.NO_SHOW_PENALTY,
      newPoints,
    });
  } catch (err: any) {
    console.error('[Mostrador Action Error]', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno en acción de mostrador.' },
      { status: 500 }
    );
  }
}
