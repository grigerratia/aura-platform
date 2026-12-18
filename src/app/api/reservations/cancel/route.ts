import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { creditWalletAtomic } from '@/lib/walletServer';
import { releaseSessionWalletHold } from '@/lib/spidiSettlement';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PAID_STATUSES = new Set(['paid', 'accredited']);
const COMPLETED_STATUSES = new Set(['completed', 'COMPLETED_IN_STORE', 'completada']);

export async function POST(req: NextRequest) {
  try {
    const user = await getServerAuthUser(req);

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

    // Propiedad estricta: rechazar incluso reservas huérfanas sin user_id
    if (!reservation.user_id || reservation.user_id !== user.id) {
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

    // Liberar cualquier sesión SPIDI 'created' y su hold de billetera asociados a esta reserva
    const { data: openSessions } = await supabaseAdmin
      .from('spidi_transactions')
      .select('session_id')
      .eq('reservation_id', reservation.id)
      .eq('status', 'created');

    if (openSessions && openSessions.length > 0) {
      await supabaseAdmin
        .from('spidi_transactions')
        .update({ status: 'expired', updated_at: new Date().toISOString() })
        .eq('reservation_id', reservation.id)
        .eq('status', 'created');

      for (const s of openSessions) {
        await releaseSessionWalletHold(s.session_id, 'cancelled');
      }
    }

    // Reembolso en servidor solo si hubo pago REAL verificado de tarifa Aura (SPIDI o Billetera)
    const hasVerifiedAuraPayment =
      reservation.aura_fee_status === 'paid' &&
      Number(reservation.unlock_fee_usd || 0) > 0 &&
      (PAID_STATUSES.has(String(reservation.spidi_status || '')) ||
        Boolean(reservation.paid_with_wallet) ||
        String(reservation.aura_fee_reference || '').startsWith('SPIDI-') ||
        String(reservation.aura_fee_reference || '').startsWith('WALLET-'));

    let refundedUsd = 0;
    const nowIso = new Date().toISOString();

    if (hasVerifiedAuraPayment) {
      refundedUsd = Number(Number(reservation.unlock_fee_usd).toFixed(2));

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
        const creditRes = await creditWalletAtomic({
          userId: user.id,
          reservationId: reservation.id,
          amountUsd: refundedUsd,
          type: 'CREDIT_FROM_FIT_ISSUE',
          description: `Reembolso a billetera por cancelación de reserva #${reservation.pin_code || ''}`,
          refTag: `cancel_refund_${reservation.id}`,
        });
        if (!creditRes.ok) {
          console.error('[Cancel Reservation] Falló crédito atómico:', creditRes.error);
          refundedUsd = 0;
        }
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

    // Restaurar stock SOLO si la reserva era 'ultimo_par' y el producto quedó apagado en 0
    if (
      (reservation.status === 'ultimo_par' || reservation.payment_type === 'ultimo_par') &&
      reservation.store_id &&
      reservation.product_id
    ) {
      await supabaseAdmin
        .from('store_products')
        .update({ is_active: true, stock: 1 })
        .eq('store_id', reservation.store_id)
        .eq('product_id', reservation.product_id)
        .eq('stock', 0)
        .eq('is_active', false);
    }

    // Sincronizar miembro si era una reserva de Círculo
    if (reservation.aura_fee_mode === 'circulos') {
      await supabaseAdmin
        .from('circulo_members')
        .update({ status: 'CANCELLED', updated_at: nowIso })
        .eq('reservation_id', reservation.id);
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
