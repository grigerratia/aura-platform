import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { isStoreVerified } from '@/lib/storeStatus';
import { resolveAuraLevel } from '@/lib/auraPoints';
import { releaseSessionWalletHold } from '@/lib/spidiSettlement';
import {
  markReservationStockReserved,
  reserveStoreProductStock,
} from '@/lib/stockServer';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CLOSED_STATUSES = new Set([
  'completed',
  'COMPLETED_IN_STORE',
  'completada',
  'cancelled',
  'cancelada',
  'ATTENDED_NO_SALE',
  'EXPIRED_NO_SHOW',
  'REJECTED_OUT_OF_STOCK',
]);

/**
 * POST /api/reservations/select-mode
 * Transiciona una reserva tras la confirmación del Semáforo (`STOCK_VERIFIED` / `ultimo_par`),
 * o permite cambiar de Opción B (7d SPIDI sin pagar) de vuelta a Opción A (3h gratis en tienda)
 * liberando cualquier sesión SPIDI `'created'` y devolviendo el saldo retenido de Billetera Aura.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getServerAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { error: 'Inicia sesión para confirmar tu modalidad de retiro.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const reservationId = String(body?.reservationId || '').trim();
    const mode: 'reserva_3h' | 'apartado_7d' =
      body?.mode === 'apartado_7d' ? 'apartado_7d' : 'reserva_3h';

    if (!UUID_RE.test(reservationId)) {
      return NextResponse.json({ error: 'Identificador de reserva inválido.' }, { status: 400 });
    }

    const [{ data: reservation }, { data: profile }] = await Promise.all([
      supabaseAdmin.from('reservations').select('*').eq('id', reservationId).maybeSingle(),
      supabaseAdmin
        .from('profiles')
        .select('trust_score, is_blocked, block_reason')
        .eq('id', user.id)
        .maybeSingle(),
    ]);

    if (profile?.is_blocked) {
      return NextResponse.json(
        { error: profile.block_reason || 'Cuenta suspendida temporalmente.' },
        { status: 403 }
      );
    }

    if (!reservation || reservation.user_id !== user.id) {
      return NextResponse.json({ error: 'Reserva no encontrada.' }, { status: 404 });
    }

    const curStatus = String(reservation.status || '');
    if (CLOSED_STATUSES.has(curStatus)) {
      return NextResponse.json(
        { error: 'Esta reserva ya expiró o fue cerrada. Solicita disponibilidad nuevamente.' },
        { status: 409 }
      );
    }

    if (
      curStatus === 'pending' ||
      curStatus === 'pendiente' ||
      curStatus === 'PENDING_STOCK_CHECK'
    ) {
      return NextResponse.json(
        { error: 'El comercio aún está verificando disponibilidad en el estante.' },
        { status: 409 }
      );
    }

    const isAlreadyPaid =
      reservation.spidi_split_status === 'paid' ||
      reservation.spidi_split_status === 'accredited' ||
      reservation.spidi_store_status === 'paid' ||
      reservation.spidi_store_status === 'accredited' ||
      reservation.aura_fee_status === 'paid';

    if (isAlreadyPaid) {
      return NextResponse.json(
        { error: 'Esta reserva ya cuenta con un pago confirmado.' },
        { status: 409 }
      );
    }

    const { data: store } = await supabaseAdmin
      .from('stores')
      .select('*')
      .eq('id', reservation.store_id)
      .maybeSingle();

    if (!store || !isStoreVerified(store)) {
      return NextResponse.json(
        { error: 'Esta tienda no se encuentra disponible en este momento.' },
        { status: 403 }
      );
    }

    const wasUltimoPar =
      curStatus === 'ultimo_par' || reservation.payment_type === 'ultimo_par';

    if (mode === 'apartado_7d') {
      if (!store.spidi_recipient_agreement_id) {
        return NextResponse.json(
          {
            error:
              'Esta tienda aún no tiene habilitado el apartado online de 7 días. Elige Retiro en tienda (3h).',
            code: 'STORE_SPLIT_NOT_CONFIGURED',
          },
          { status: 422 }
        );
      }

      const nextExpires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const { data: updated, error: updErr } = await supabaseAdmin
        .from('reservations')
        .update({
          status: wasUltimoPar ? 'ultimo_par' : 'STOCK_VERIFIED',
          payment_type: 'apartado_7d',
          payment_method: 'pago_movil',
          current_step: 'OPTION_B_LAYAWAY',
          expires_at: nextExpires,
          updated_at: new Date().toISOString(),
        })
        .eq('id', reservation.id)
        .select('*')
        .single();

      if (updErr || !updated) {
        return NextResponse.json(
          { error: updErr?.message || 'No se pudo preparar el apartado de 7 días.' },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        reservation: {
          ...updated,
          pin: updated.pin_code,
          store_name: store.name,
          store_whatsapp: store.owner_whatsapp || undefined,
          store_address: store.address || store.zone || undefined,
        },
      });
    }

    // MODO: reserva_3h (Retiro en tienda hoy)
    const level = resolveAuraLevel(Number(profile?.trust_score ?? 0));
    const nowIso = new Date().toISOString();
    const { count } = await supabaseAdmin
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .neq('id', reservation.id)
      .in('payment_type', ['reserva_3h', 'ultimo_par'])
      .in('status', ['confirmed', 'confirmada', 'QR_ACTIVE'])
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

    // Si venía de Opción B con una sesión SPIDI 'created', expirarla y devolver el hold de Billetera Aura
    const { data: openSessions } = await supabaseAdmin
      .from('spidi_transactions')
      .select('session_id')
      .eq('reservation_id', reservation.id)
      .eq('status', 'created');

    if (openSessions && openSessions.length > 0) {
      await supabaseAdmin
        .from('spidi_transactions')
        .update({ status: 'expired', updated_at: nowIso })
        .eq('reservation_id', reservation.id)
        .eq('status', 'created');

      for (const s of openSessions) {
        await releaseSessionWalletHold(s.session_id, 'cancelled');
      }
    }

    // Garantizar que la unidad esté apartada en inventario
    if (
      reservation.stock_reserved !== true &&
      !wasUltimoPar &&
      reservation.store_id &&
      reservation.product_id
    ) {
      const holdRes = await reserveStoreProductStock({
        storeId: String(reservation.store_id),
        productId: String(reservation.product_id),
        units: 1,
      });
      if (!holdRes.ok) {
        return NextResponse.json(
          { error: 'Este producto acaba de agotarse en la tienda.', code: 'OUT_OF_STOCK' },
          { status: 409 }
        );
      }
      await markReservationStockReserved(reservation.id, true);
    }

    const expires3h = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
    const { data: confirmedRow, error: confErr } = await supabaseAdmin
      .from('reservations')
      .update({
        status: 'confirmed',
        payment_type: wasUltimoPar ? 'ultimo_par' : 'reserva_3h',
        payment_method: 'en_tienda',
        current_step: 'OPTION_A_TICKET',
        unlock_fee_usd: 0,
        store_pay_balance_usd: Number(reservation.total_price || 0),
        expires_at: expires3h,
        updated_at: nowIso,
      })
      .eq('id', reservation.id)
      .select('*')
      .single();

    if (confErr || !confirmedRow) {
      return NextResponse.json(
        { error: confErr?.message || 'No se pudo activar tu ticket de retiro.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      reservation: {
        ...confirmedRow,
        pin: confirmedRow.pin_code,
        price_usd: Number(confirmedRow.total_price || 0),
        store_name: store.name,
        store_whatsapp: store.owner_whatsapp || undefined,
        store_address: store.address || store.zone || undefined,
      },
    });
  } catch (err: any) {
    console.error('[Select Reservation Mode Error]', err);
    return NextResponse.json(
      { error: err?.message || 'Error al confirmar modalidad de retiro.' },
      { status: 500 }
    );
  }
}
