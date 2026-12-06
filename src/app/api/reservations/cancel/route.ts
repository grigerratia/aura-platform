import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PAID_STATUSES = new Set(['paid', 'accredited']);
const COMPLETED_STATUSES = new Set(['completed', 'COMPLETED_IN_STORE', 'completada']);

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: 'Inicia sesión para cancelar esta reserva.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const reservationId = body?.reservationId ? String(body.reservationId).trim() : '';
    const pin = body?.pin ? String(body.pin).trim() : '';

    if (!UUID_RE.test(reservationId) && !pin) {
      return NextResponse.json(
        { error: 'Identificador de reserva inválido.' },
        { status: 400 }
      );
    }

    let reservation: any = null;
    if (UUID_RE.test(reservationId)) {
      const { data } = await supabaseAdmin
        .from('reservations')
        .select('*')
        .eq('id', reservationId)
        .maybeSingle();
      reservation = data;
    } else if (pin) {
      const { data } = await supabaseAdmin
        .from('reservations')
        .select('*')
        .eq('pin_code', pin)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      reservation = data;
    }

    if (!reservation) {
      return NextResponse.json({ error: 'Reserva no encontrada.' }, { status: 404 });
    }

    if (reservation.user_id && reservation.user_id !== user.id) {
      return NextResponse.json(
        { error: 'No tienes permiso para modificar esta reserva.' },
        { status: 403 }
      );
    }

    if (reservation.status === 'cancelled' || reservation.status === 'cancelada') {
      return NextResponse.json({
        success: true,
        alreadyCancelled: true,
        refundedUsd: 0,
      });
    }

    if (COMPLETED_STATUSES.has(String(reservation.status))) {
      return NextResponse.json(
        { error: 'Esta compra ya fue entregada y no puede cancelarse.' },
        { status: 409 }
      );
    }

    // Proteger apartados ya pagados y acreditados al comercio vía SPIDI Split o Pago 2
    const isPaidToStore =
      PAID_STATUSES.has(String(reservation.spidi_split_status || '')) ||
      PAID_STATUSES.has(String(reservation.spidi_store_status || '')) ||
      Boolean(reservation.payment_reference);

    if (isPaidToStore) {
      return NextResponse.json(
        {
          error:
            'Este apartado ya fue pagado y acreditado a la tienda. Coordina cambios o devoluciones directamente con el comercio o soporte Aura.',
          code: 'PAID_LAYAWAY_LOCKED',
        },
        { status: 409 }
      );
    }

    // Reembolso en servidor solo si hubo pago previo de comisión Aura (flujo legado fase 1 sin pago a tienda)
    const canRefundLegacyFee =
      reservation.aura_fee_status === 'paid' &&
      Number(reservation.unlock_fee_usd || 0) > 0;

    let refundedUsd = 0;
    const nowIso = new Date().toISOString();

    if (canRefundLegacyFee) {
      refundedUsd = Number(Number(reservation.unlock_fee_usd).toFixed(2));

      // Marcar primero como cancelada y reembolsada condicionando al estado previo (evita doble crédito)
      const { data: updatedRows, error: updErr } = await supabaseAdmin
        .from('reservations')
        .update({
          status: 'cancelled',
          aura_fee_status: 'refunded_to_wallet',
          updated_at: nowIso,
        })
        .eq('id', reservation.id)
        .eq('aura_fee_status', 'paid')
        .select('id');

      if (updErr) {
        return NextResponse.json(
          { error: `No se pudo cancelar la reserva: ${updErr.message}` },
          { status: 500 }
        );
      }

      if (updatedRows && updatedRows.length > 0) {
        const { data: prof } = await supabaseAdmin
          .from('profiles')
          .select('wallet_credit_usd')
          .eq('id', user.id)
          .maybeSingle();

        const currentCredit = Number(prof?.wallet_credit_usd || 0);
        const newCredit = Number((currentCredit + refundedUsd).toFixed(2));

        await supabaseAdmin
          .from('profiles')
          .update({ wallet_credit_usd: newCredit })
          .eq('id', user.id);

        try {
          await supabaseAdmin.from('wallet_transactions').insert({
            user_id: user.id,
            reservation_id: reservation.id,
            amount_usd: refundedUsd,
            type: 'CREDIT_FROM_FIT_ISSUE',
            description: `Reembolso a billetera por cancelación de reserva #${reservation.pin_code || ''}`,
          });
        } catch {}
      } else {
        refundedUsd = 0;
      }
    } else {
      const { error: cancelErr } = await supabaseAdmin
        .from('reservations')
        .update({ status: 'cancelled', updated_at: nowIso })
        .eq('id', reservation.id);

      if (cancelErr) {
        return NextResponse.json(
          { error: `No se pudo cancelar la reserva: ${cancelErr.message}` },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({
      success: true,
      reservationId: reservation.id,
      refundedUsd,
    });
  } catch (err: any) {
    console.error('[Cancel Reservation Error]', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al cancelar la reserva.' },
      { status: 500 }
    );
  }
}
