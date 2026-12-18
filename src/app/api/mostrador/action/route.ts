import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin, supabaseAdminStatus } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, COOKIE_MOSTRADOR, verificarTokenSesion } from '@/lib/sessionToken';
import { AURA_POINT_RULES, getReservationPointsDelta } from '@/lib/auraPoints';
import { awardAuraPointsAtomic, creditWalletAtomic } from '@/lib/walletServer';
import { releaseSessionWalletHold } from '@/lib/spidiSettlement';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMPLETED_STATUSES = new Set(['completed', 'COMPLETED_IN_STORE', 'completada']);
const CANCELLED_OR_CLOSED = new Set([
  'cancelled',
  'cancelada',
  'ATTENDED_NO_SALE',
  'EXPIRED_NO_SHOW',
  'REJECTED_OUT_OF_STOCK',
]);

type MostradorAction =
  | 'complete_sale'
  | 'attended_no_sale'
  | 'no_show'
  | 'stock_confirm'
  | 'stock_last_unit'
  | 'stock_out'
  | 'cancel_waiting';

async function authorizeStoreOperator(req: NextRequest, storeId: string): Promise<boolean> {
  const masterToken = req.cookies.get(COOKIE_MASTER)?.value;
  const masterSession = verificarTokenSesion<{ role: string }>(masterToken);
  if (masterSession?.role === 'master') return true;

  const posToken = req.cookies.get(COOKIE_MOSTRADOR)?.value;
  const posSession = verificarTokenSesion<{ storeId?: string; store_id?: string }>(posToken);
  if (posSession && (posSession.storeId === storeId || posSession.store_id === storeId)) {
    const { data: st } = await supabaseAdmin
      .from('stores')
      .select('verification_status')
      .eq('id', storeId)
      .maybeSingle();
    if (String(st?.verification_status || '').toUpperCase() !== 'SUSPENDED') {
      return true;
    }
  }

  try {
    const user = await getServerAuthUser(req);
    if (!user) return false;

    const [{ data: store }, { data: prof }] = await Promise.all([
      supabaseAdmin
        .from('stores')
        .select('owner_id, verification_status')
        .eq('id', storeId)
        .maybeSingle(),
      supabaseAdmin
        .from('profiles')
        .select('role, is_blocked')
        .eq('id', user.id)
        .maybeSingle(),
    ]);

    if (prof?.is_blocked) return false;
    if (prof?.role === 'admin') return true;
    if (String(store?.verification_status || '').toUpperCase() === 'SUSPENDED') return false;
    if (store?.owner_id && store.owner_id === user.id) return true;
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
    // Extraer solo dígitos para evitar inyección o errores de sintaxis en PostgREST
    const rawPhone = String(reservation.customer_phone).replace(/\D/g, '');
    if (rawPhone.length >= 10) {
      const last10 = rawPhone.slice(-10);
      const { data: matched } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .ilike('phone', `%${last10}`)
        .limit(1)
        .maybeSingle();
      if (matched?.id) return String(matched.id);
    }
  }
  return null;
}

async function restoreUltimoParStockIfZero(reservation: any) {
  if (!reservation?.store_id || !reservation?.product_id) return;
  if (reservation.status === 'ultimo_par' || reservation.payment_type === 'ultimo_par') {
    await supabaseAdmin
      .from('store_products')
      .update({ is_active: true, stock: 1 })
      .eq('store_id', reservation.store_id)
      .eq('product_id', reservation.product_id)
      .eq('stock', 0)
      .eq('is_active', false);
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!supabaseAdminStatus.ok) {
      return NextResponse.json(
        {
          error:
            supabaseAdminStatus.reason ||
            'Falta configurar SUPABASE_SERVICE_ROLE_KEY en el servidor.',
        },
        { status: 503 }
      );
    }

    const body = await req.json();
    const action = body?.action as MostradorAction;
    const storeId = String(body?.storeId || '').trim();
    const reservationId = String(body?.reservationId || '').trim();
    const pin = String(body?.pin || '').trim();

    const VALID_ACTIONS: MostradorAction[] = [
      'complete_sale',
      'attended_no_sale',
      'no_show',
      'stock_confirm',
      'stock_last_unit',
      'stock_out',
      'cancel_waiting',
    ];

    if (!VALID_ACTIONS.includes(action)) {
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
    const currentStatus = String(reservation.status || '');

    // ACCIONES DE SEMÁFORO DE STOCK EN SERVIDOR
    if (action === 'stock_confirm' || action === 'stock_last_unit') {
      if (COMPLETED_STATUSES.has(currentStatus) || CANCELLED_OR_CLOSED.has(currentStatus)) {
        return NextResponse.json(
          { error: 'Esta reserva ya fue cerrada y no puede confirmarse.' },
          { status: 409 }
        );
      }

      const nextStatus = action === 'stock_last_unit' ? 'ultimo_par' : 'STOCK_VERIFIED';
      const { error: updErr } = await supabaseAdmin
        .from('reservations')
        .update({ status: nextStatus, updated_at: nowIso })
        .eq('id', reservation.id)
        .eq('store_id', storeId);

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 500 });
      }

      if (action === 'stock_last_unit' && reservation.product_id) {
        await supabaseAdmin
          .from('store_products')
          .update({ is_active: false, stock: 0 })
          .eq('store_id', storeId)
          .eq('product_id', reservation.product_id);
      }

      return NextResponse.json({ success: true, status: nextStatus });
    }

    if (action === 'stock_out') {
      if (COMPLETED_STATUSES.has(currentStatus)) {
        return NextResponse.json(
          { error: 'Una compra entregada no puede marcarse agotada.' },
          { status: 409 }
        );
      }
      await supabaseAdmin
        .from('reservations')
        .update({ status: 'REJECTED_OUT_OF_STOCK', updated_at: nowIso })
        .eq('id', reservation.id)
        .eq('store_id', storeId);

      if (reservation.product_id) {
        await supabaseAdmin
          .from('store_products')
          .update({ is_active: false, stock: 0 })
          .eq('store_id', storeId)
          .eq('product_id', reservation.product_id);
      }

      return NextResponse.json({ success: true, status: 'REJECTED_OUT_OF_STOCK' });
    }

    if (action === 'cancel_waiting') {
      if (COMPLETED_STATUSES.has(currentStatus)) {
        return NextResponse.json(
          { error: 'Esta compra ya fue entregada.' },
          { status: 409 }
        );
      }

      const { data: openTx } = await supabaseAdmin
        .from('spidi_transactions')
        .select('session_id')
        .eq('reservation_id', reservation.id)
        .eq('status', 'created');

      if (openTx && openTx.length > 0) {
        await supabaseAdmin
          .from('spidi_transactions')
          .update({ status: 'expired', updated_at: nowIso })
          .eq('reservation_id', reservation.id)
          .eq('status', 'created');
        for (const s of openTx) {
          await releaseSessionWalletHold(s.session_id, 'cancelled');
        }
      }

      await supabaseAdmin
        .from('reservations')
        .update({ status: 'cancelled', updated_at: nowIso })
        .eq('id', reservation.id)
        .eq('store_id', storeId);

      await restoreUltimoParStockIfZero(reservation);
      return NextResponse.json({ success: true, status: 'cancelled' });
    }

    const customerUserId = await resolveCustomerUserId(reservation);

    // 1. ENTREGA COMPLETADA: validar transición y sumar Puntos Aura atómicamente
    if (action === 'complete_sale') {
      if (CANCELLED_OR_CLOSED.has(currentStatus) || currentStatus === 'PENDING_STOCK_CHECK') {
        return NextResponse.json(
          { error: `No se puede completar una reserva en estado "${currentStatus}".` },
          { status: 409 }
        );
      }

      const wasAlreadyCompleted = COMPLETED_STATUSES.has(currentStatus);
      const delta = getReservationPointsDelta(reservation);
      const eventType =
        delta === AURA_POINT_RULES.PURCHASE_CIRCULO
          ? 'PURCHASE_CIRCULO'
          : delta === AURA_POINT_RULES.PURCHASE_SPIDI
          ? 'PURCHASE_SPIDI'
          : 'PURCHASE_3H';

      let newPoints: number | null = null;
      let pointsAwarded = 0;

      if (!wasAlreadyCompleted) {
        const { error: resUpdErr } = await supabaseAdmin
          .from('reservations')
          .update({ status: 'completed', updated_at: nowIso })
          .eq('id', reservation.id)
          .eq('store_id', storeId);

        if (resUpdErr) {
          throw new Error(`No se pudo marcar la reserva como completada: ${resUpdErr.message}`);
        }
      }

      if (customerUserId && !wasAlreadyCompleted) {
        const resPts = await awardAuraPointsAtomic({
          userId: customerUserId,
          reservationId: reservation.id,
          eventType,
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

    // 2. ASISTIÓ PERO NO LLEVÓ: bloquear si ya fue completada o cancelada
    if (action === 'attended_no_sale') {
      if (COMPLETED_STATUSES.has(currentStatus) || currentStatus === 'cancelled' || currentStatus === 'cancelada') {
        return NextResponse.json(
          { error: 'No se puede aplicar garantía de asistencia sobre una orden ya cerrada.' },
          { status: 409 }
        );
      }

      const wasFeePaid =
        reservation.aura_fee_status === 'paid' ||
        reservation.spidi_split_status === 'paid' ||
        reservation.spidi_split_status === 'accredited' ||
        reservation.spidi_status === 'paid' ||
        reservation.spidi_status === 'accredited';

      const feeFromRes = Number(reservation.unlock_fee_usd || 0);
      const creditToApply = wasFeePaid && feeFromRes > 0 ? Number(feeFromRes.toFixed(2)) : 0;

      let creditedUsd = 0;
      let newWalletBalance: number | null = null;

      if (customerUserId && creditToApply > 0 && currentStatus !== 'ATTENDED_NO_SALE') {
        const creditRes = await creditWalletAtomic({
          userId: customerUserId,
          reservationId: reservation.id,
          amountUsd: creditToApply,
          type: 'CREDIT_FROM_FIT_ISSUE',
          description: `Garantía de asistencia — saldo a favor (PIN #${reservation.pin_code || ''})`,
          refTag: `fit_issue_${reservation.id}`,
        });

        if (creditRes.ok && creditRes.applied) {
          creditedUsd = creditToApply;
          newWalletBalance = creditRes.newBalance;
        } else {
          newWalletBalance = creditRes.newBalance;
        }
      }

      const { error: resUpdErr } = await supabaseAdmin
        .from('reservations')
        .update({
          status: 'ATTENDED_NO_SALE',
          aura_fee_status: creditedUsd > 0 ? 'refunded_to_wallet' : reservation.aura_fee_status,
          updated_at: nowIso,
        })
        .eq('id', reservation.id)
        .eq('store_id', storeId);

      if (resUpdErr) {
        throw new Error(`No se pudo actualizar la reserva: ${resUpdErr.message}`);
      }

      await restoreUltimoParStockIfZero(reservation);

      return NextResponse.json({
        success: true,
        status: 'ATTENDED_NO_SALE',
        creditedUsd,
        newWalletBalance,
      });
    }

    // 3. NO-SHOW: bloquear si ya fue completada o cancelada; penalizar -20 pts atómicamente
    if (COMPLETED_STATUSES.has(currentStatus) || currentStatus === 'cancelled' || currentStatus === 'cancelada' || currentStatus === 'ATTENDED_NO_SALE') {
      return NextResponse.json(
        { error: 'No se puede marcar no-show sobre una orden ya cerrada.' },
        { status: 409 }
      );
    }

    const wasNoShow = currentStatus === 'EXPIRED_NO_SHOW';
    let newPoints: number | null = null;
    let pointsDelta = 0;

    if (!wasNoShow) {
      const { error: resUpdErr } = await supabaseAdmin
        .from('reservations')
        .update({ status: 'EXPIRED_NO_SHOW', updated_at: nowIso })
        .eq('id', reservation.id)
        .eq('store_id', storeId);

      if (resUpdErr) {
        throw new Error(`No se pudo marcar no-show: ${resUpdErr.message}`);
      }

      await restoreUltimoParStockIfZero(reservation);

      if (customerUserId) {
        const resPts = await awardAuraPointsAtomic({
          userId: customerUserId,
          reservationId: reservation.id,
          eventType: 'NO_SHOW_PENALTY',
          delta: AURA_POINT_RULES.NO_SHOW_PENALTY,
          description: `Inasistencia a reserva confirmada (#${reservation.pin_code || ''})`,
          referenceKey: `noshow_${reservation.id}`,
        });
        newPoints = resPts.newPoints;
        pointsDelta = resPts.applied ? AURA_POINT_RULES.NO_SHOW_PENALTY : 0;

        // Incrementar contador de no_show_count_30d
        const { data: profNs } = await supabaseAdmin
          .from('profiles')
          .select('no_show_count_30d')
          .eq('id', customerUserId)
          .maybeSingle();
        await supabaseAdmin
          .from('profiles')
          .update({ no_show_count_30d: Number(profNs?.no_show_count_30d || 0) + 1 })
          .eq('id', customerUserId);
      }
    }

    return NextResponse.json({
      success: true,
      status: 'EXPIRED_NO_SHOW',
      pointsDelta,
      newPoints,
    });
  } catch (err: any) {
    console.error('[Mostrador Action Error]', err);
    return NextResponse.json(
      { error: err?.message || 'Error procesando acción de mostrador.' },
      { status: 500 }
    );
  }
}
