import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/server';
import { supabaseAdmin, supabaseAdminStatus } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';
import { AURA_POINT_RULES, getReservationPointsDelta } from '@/lib/auraPoints';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMPLETED_STATUSES = new Set(['completed', 'COMPLETED_IN_STORE', 'completada']);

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
  skipIfAlreadyAwarded: boolean;
}): Promise<{ applied: boolean; newPoints: number }> {
  const { userId, reservationId, eventType, delta, description, referenceKey, skipIfAlreadyAwarded } =
    params;

  const { data: prof, error: readErr } = await supabaseAdmin
    .from('profiles')
    .select('id, trust_score')
    .eq('id', userId)
    .maybeSingle();

  if (readErr) {
    throw new Error(`No se pudo leer el perfil del cliente: ${readErr.message}`);
  }
  if (!prof) {
    throw new Error(`El perfil ${userId} no existe o está bloqueado por permisos de servidor.`);
  }

  const currentPoints = Math.max(0, Number(prof.trust_score ?? 0));
  if (skipIfAlreadyAwarded) {
    return { applied: false, newPoints: currentPoints };
  }

  const { data: existing } = await supabaseAdmin
    .from('aura_point_events')
    .select('id')
    .eq('reference_key', referenceKey)
    .maybeSingle();

  if (existing) {
    return { applied: false, newPoints: currentPoints };
  }

  const newPoints = Math.max(0, currentPoints + delta);

  const { data: updatedProf, error: updErr } = await supabaseAdmin
    .from('profiles')
    .update({ trust_score: newPoints })
    .eq('id', userId)
    .select('id, trust_score')
    .maybeSingle();

  if (updErr || !updatedProf) {
    throw new Error(
      `No se pudo guardar trust_score en profiles (${updErr?.message || '0 filas actualizadas — revisa SUPABASE_SERVICE_ROLE_KEY en Vercel'}).`
    );
  }

  const { error: evErr } = await supabaseAdmin.from('aura_point_events').insert({
    user_id: userId,
    reservation_id: reservationId,
    event_type: eventType,
    points_delta: delta,
    balance_after: Number(updatedProf.trust_score ?? newPoints),
    description,
    reference_key: referenceKey,
  });

  if (evErr) {
    console.warn('[Mostrador Action] Error insertando aura_point_events:', evErr.message);
  }

  return { applied: true, newPoints: Number(updatedProf.trust_score ?? newPoints) };
}

export async function POST(req: NextRequest) {
  try {
    if (!supabaseAdminStatus.ok) {
      return NextResponse.json(
        {
          error:
            supabaseAdminStatus.reason ||
            'Configuración de servidor incompleta (SUPABASE_SERVICE_ROLE_KEY).',
          code: 'MISSING_SERVICE_ROLE_KEY',
        },
        { status: 500 }
      );
    }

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

    // 1. ENTREGA COMPLETADA: sumar Puntos Aura ANTES de marcar completed
    if (action === 'complete_sale') {
      const wasAlreadyCompleted = COMPLETED_STATUSES.has(String(reservation.status || ''));
      const delta = getReservationPointsDelta(reservation);
      const eventType =
        delta === AURA_POINT_RULES.PURCHASE_MANADA
          ? 'PURCHASE_MANADA'
          : delta === AURA_POINT_RULES.PURCHASE_SPIDI
          ? 'PURCHASE_SPIDI'
          : 'PURCHASE_3H';

      let newPoints: number | null = null;
      let pointsAwarded = 0;

      if (customerUserId) {
        const resPts = await recordPointsIdempotent({
          userId: customerUserId,
          reservationId: reservation.id,
          eventType,
          delta,
          description: `Compra completada en tienda (#${reservation.pin_code || ''})`,
          referenceKey: `complete_${reservation.id}`,
          skipIfAlreadyAwarded: wasAlreadyCompleted,
        });
        newPoints = resPts.newPoints;
        pointsAwarded = resPts.applied ? delta : 0;
      }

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

      return NextResponse.json({
        success: true,
        status: 'completed',
        pointsAwarded,
        newPoints,
      });
    }

    // 2. ASISTIÓ PERO NO LLEVÓ: acreditar Billetera Aura en servidor y confirmar actualización real
    if (action === 'attended_no_sale') {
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

      if (customerUserId && creditToApply > 0) {
        const { data: alreadyRefunded } = await supabaseAdmin
          .from('wallet_transactions')
          .select('id')
          .eq('user_id', customerUserId)
          .eq('reservation_id', reservation.id)
          .eq('type', 'CREDIT_FROM_FIT_ISSUE')
          .limit(1)
          .maybeSingle();

        const { data: prof, error: profReadErr } = await supabaseAdmin
          .from('profiles')
          .select('id, wallet_credit_usd')
          .eq('id', customerUserId)
          .maybeSingle();

        if (profReadErr || !prof) {
          throw new Error(
            `No se pudo leer la billetera del cliente (${profReadErr?.message || 'perfil no encontrado'}).`
          );
        }

        const currentWallet = Number(prof.wallet_credit_usd || 0);

        if (!alreadyRefunded && reservation.status !== 'ATTENDED_NO_SALE') {
          const targetWallet = Number((currentWallet + creditToApply).toFixed(2));
          const { data: updatedProf, error: walletUpdErr } = await supabaseAdmin
            .from('profiles')
            .update({ wallet_credit_usd: targetWallet })
            .eq('id', customerUserId)
            .select('id, wallet_credit_usd')
            .maybeSingle();

          if (walletUpdErr || !updatedProf) {
            throw new Error(
              `No se pudo acreditar la billetera en profiles (${walletUpdErr?.message || '0 filas actualizadas — revisa SUPABASE_SERVICE_ROLE_KEY en Vercel'}).`
            );
          }

          newWalletBalance = Number(updatedProf.wallet_credit_usd ?? targetWallet);

          const { error: wtErr } = await supabaseAdmin.from('wallet_transactions').insert({
            user_id: customerUserId,
            reservation_id: reservation.id,
            amount_usd: creditToApply,
            type: 'CREDIT_FROM_FIT_ISSUE',
            description: `Garantía de asistencia — saldo a favor (PIN #${reservation.pin_code || ''})`,
          });

          if (wtErr) {
            console.warn('[Mostrador Action] Error insertando wallet_transactions:', wtErr.message);
          }

          creditedUsd = creditToApply;
        } else {
          newWalletBalance = currentWallet;
        }
      }

      const { error: resUpdErr } = await supabaseAdmin
        .from('reservations')
        .update({
          status: 'ATTENDED_NO_SALE',
          updated_at: nowIso,
        })
        .eq('id', reservation.id)
        .eq('store_id', storeId);

      if (resUpdErr) {
        throw new Error(`No se pudo actualizar la reserva: ${resUpdErr.message}`);
      }

      return NextResponse.json({
        success: true,
        status: 'ATTENDED_NO_SALE',
        creditedUsd,
        newWalletBalance,
      });
    }

    // 3. NO-SHOW: penalizar -20 pts antes de marcar EXPIRED_NO_SHOW
    const wasNoShow = reservation.status === 'EXPIRED_NO_SHOW';
    let newPoints: number | null = null;
    if (customerUserId) {
      const resPts = await recordPointsIdempotent({
        userId: customerUserId,
        reservationId: reservation.id,
        eventType: 'NO_SHOW_PENALTY',
        delta: AURA_POINT_RULES.NO_SHOW_PENALTY,
        description: `Reserva vencida sin asistencia (#${reservation.pin_code || ''})`,
        referenceKey: `noshow_${reservation.id}`,
        skipIfAlreadyAwarded: wasNoShow,
      });
      newPoints = resPts.newPoints;
    }

    if (!wasNoShow) {
      await supabaseAdmin
        .from('reservations')
        .update({ status: 'EXPIRED_NO_SHOW', updated_at: nowIso })
        .eq('id', reservation.id)
        .eq('store_id', storeId);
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
