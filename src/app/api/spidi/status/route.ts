import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, COOKIE_MOSTRADOR, verificarTokenSesion } from '@/lib/sessionToken';
import {
  getSpidiSessionStatus,
  isSpidiPhase,
  validateSpidiAmountAndCurrency,
  type SpidiPhase,
} from '@/lib/spidi';
import {
  extractSpidiPaymentMeta,
  failSession,
  isPaidStatus,
  settleSession,
  type SpidiTxRow,
} from '@/lib/spidiSettlement';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TX_COLUMNS =
  'session_id, phase, reservation_pin, reservation_id, store_id, status, bank_reference_id, amount_usd, expected_amount_usd, store_amount_usd, aura_fee_usd, spidi_transaction_url, receiver_credits, receiver_credits_summary, payment_url, payment_qr, created_at';

interface PhaseState {
  sessionId: string | null;
  isPaid: boolean;
  status: string;
  bankReferenceId: string | null;
  amountUsd: number | null;
  storeAmountUsd: number | null;
  auraFeeUsd: number | null;
  transactionUrl: string | null;
  hasReceiverCredits: boolean;
}

const EMPTY_STATE: PhaseState = {
  sessionId: null,
  isPaid: false,
  status: 'none',
  bankReferenceId: null,
  amountUsd: null,
  storeAmountUsd: null,
  auraFeeUsd: null,
  transactionUrl: null,
  hasReceiverCredits: false,
};

interface AuthActor {
  isMaster: boolean;
  mostradorStoreId: string | null;
  userId: string | null;
}

async function resolveActor(req: NextRequest): Promise<AuthActor> {
  const masterSession = verificarTokenSesion<{ role: string }>(
    req.cookies.get(COOKIE_MASTER)?.value
  );
  if (masterSession?.role === 'master') {
    return { isMaster: true, mostradorStoreId: null, userId: null };
  }

  const mostradorSession = verificarTokenSesion<{ role: string; storeId: string }>(
    req.cookies.get(COOKIE_MOSTRADOR)?.value
  );
  const mostradorStoreId =
    mostradorSession?.role === 'mostrador' && mostradorSession.storeId
      ? mostradorSession.storeId
      : null;

  const user = await getServerAuthUser(req);
  return {
    isMaster: false,
    mostradorStoreId,
    userId: user?.id || null,
  };
}

async function canActorAccessTx(
  actor: AuthActor,
  tx: SpidiTxRow & { store_id?: string | null }
): Promise<boolean> {
  if (actor.isMaster) return true;
  if (actor.mostradorStoreId && tx.store_id && actor.mostradorStoreId === tx.store_id) return true;
  if (!actor.userId) return false;

  if (tx.reservation_id && UUID_RE.test(tx.reservation_id)) {
    const { data: res } = await supabaseAdmin
      .from('reservations')
      .select('user_id, store_id')
      .eq('id', tx.reservation_id)
      .maybeSingle();

    if (res?.user_id === actor.userId) return true;
    if (res?.store_id) {
      const { data: st } = await supabaseAdmin
        .from('stores')
        .select('owner_id')
        .eq('id', res.store_id)
        .maybeSingle();
      if (st?.owner_id === actor.userId) return true;
    }
  }

  return false;
}

async function refreshFromSpidi(tx: SpidiTxRow): Promise<SpidiTxRow> {
  if (tx.status === 'failed' || tx.status === 'expired' || tx.status === 'superseded') {
    return tx;
  }

  // Si ya está acreditado con comprobante y liquidaciones, no volver a golpear SPIDI
  if (tx.status === 'accredited' && tx.spidi_transaction_url && tx.receiver_credits) {
    return tx;
  }

  try {
    const remote = await getSpidiSessionStatus(tx.session_id);
    const remoteState: string | undefined = remote?.status;

    if (remoteState === 'paid' || remoteState === 'accredited') {
      const meta = extractSpidiPaymentMeta(remote);
      const check = validateSpidiAmountAndCurrency({
        remoteAmount: meta.remoteAmount,
        remoteCurrency: meta.remoteCurrency,
        expectedAmountUsd: tx.expected_amount_usd ?? tx.amount_usd,
      });
      if (!check.ok) {
        console.error(`[SPIDI Status] Monto/moneda inválido en ${tx.session_id}: ${check.reason}`);
        return tx;
      }

      const effectiveStatus: 'paid' | 'accredited' =
        remoteState === 'accredited' || Boolean(meta.receiverCredits) ? 'accredited' : 'paid';
      return await settleSession(tx, effectiveStatus, meta.bankRef, null, {
        transactionUrl: meta.transactionUrl,
        paymentMethod: meta.paymentMethod,
        cryptoOrderId: meta.cryptoOrderId,
        receiverCredits: meta.receiverCredits,
        receiverCreditsSummary: meta.receiverCreditsSummary,
      });
    }

    if (remoteState === 'failed' || remoteState === 'expired') {
      return await failSession(tx, remoteState);
    }
  } catch (err: any) {
    console.warn('[SPIDI Status] Error consultando SPIDI:', err?.message || err);
  }
  return tx;
}

function toPhaseState(tx: SpidiTxRow | null): PhaseState {
  if (!tx) return { ...EMPTY_STATE };
  return {
    sessionId: tx.session_id,
    isPaid: isPaidStatus(tx.status),
    status: tx.status,
    bankReferenceId: tx.bank_reference_id || null,
    amountUsd:
      tx.amount_usd !== null && tx.amount_usd !== undefined ? Number(tx.amount_usd) : null,
    storeAmountUsd:
      tx.store_amount_usd !== null && tx.store_amount_usd !== undefined
        ? Number(tx.store_amount_usd)
        : null,
    auraFeeUsd:
      tx.aura_fee_usd !== null && tx.aura_fee_usd !== undefined
        ? Number(tx.aura_fee_usd)
        : null,
    transactionUrl: tx.spidi_transaction_url || null,
    hasReceiverCredits: Boolean(tx.receiver_credits),
  };
}

async function latestTxForReservationPhase(
  reservationId: string,
  phase: SpidiPhase
): Promise<SpidiTxRow | null> {
  const { data } = await supabaseAdmin
    .from('spidi_transactions')
    .select(TX_COLUMNS)
    .eq('reservation_id', reservationId)
    .eq('phase', phase)
    .neq('status', 'superseded')
    .order('created_at', { ascending: false });

  const rows = (data || []) as SpidiTxRow[];
  return rows.find((r) => isPaidStatus(r.status)) || rows[0] || null;
}

async function resolveAuthorizedReservationId(
  actor: AuthActor,
  reservationIdParam?: string | null,
  pin?: string | null
): Promise<string | null> {
  if (reservationIdParam && UUID_RE.test(reservationIdParam)) {
    const { data: res } = await supabaseAdmin
      .from('reservations')
      .select('id, user_id, store_id')
      .eq('id', reservationIdParam)
      .maybeSingle();
    if (!res) return null;
    if (actor.isMaster) return res.id;
    if (actor.mostradorStoreId && res.store_id === actor.mostradorStoreId) return res.id;
    if (actor.userId && res.user_id === actor.userId) return res.id;
    if (actor.userId && res.store_id) {
      const { data: st } = await supabaseAdmin
        .from('stores')
        .select('owner_id')
        .eq('id', res.store_id)
        .maybeSingle();
      if (st?.owner_id === actor.userId) return res.id;
    }
    return null;
  }

  if (pin) {
    let query = supabaseAdmin
      .from('reservations')
      .select('id')
      .eq('pin_code', pin)
      .order('created_at', { ascending: false })
      .limit(1);

    if (actor.isMaster) {
      // Master puede consultar cualquier reserva por PIN
    } else if (actor.mostradorStoreId) {
      query = query.eq('store_id', actor.mostradorStoreId);
    } else if (actor.userId) {
      query = query.eq('user_id', actor.userId);
    } else {
      return null;
    }

    const { data: res } = await query.maybeSingle();
    return res?.id || null;
  }

  return null;
}

export async function GET(req: NextRequest) {
  try {
    const actor = await resolveActor(req);
    if (!actor.isMaster && !actor.mostradorStoreId && !actor.userId) {
      return NextResponse.json(
        { error: 'Inicia sesión para consultar el estado de pago.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const sessionId = searchParams.get('sessionId')?.trim();
    const reservationIdParam = searchParams.get('reservationId')?.trim();
    const pin = searchParams.get('pin')?.trim();
    const phaseParam = searchParams.get('phase');

    if (!sessionId && !reservationIdParam && !pin) {
      return NextResponse.json(
        { error: 'Se requiere sessionId, reservationId o pin para consultar el estado.' },
        { status: 400 }
      );
    }

    if (sessionId) {
      const { data } = await supabaseAdmin
        .from('spidi_transactions')
        .select(TX_COLUMNS)
        .eq('session_id', sessionId)
        .maybeSingle();

      if (!data) {
        return NextResponse.json({ ...EMPTY_STATE, sessionId, status: 'unknown' }, { status: 404 });
      }

      const allowed = await canActorAccessTx(actor, data as any);
      if (!allowed) {
        return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });
      }

      const tx = await refreshFromSpidi(data as SpidiTxRow);
      return NextResponse.json({ ...toPhaseState(tx), phase: tx.phase });
    }

    const authorizedResId = await resolveAuthorizedReservationId(actor, reservationIdParam, pin);
    if (!authorizedResId) {
      if (isSpidiPhase(phaseParam)) {
        return NextResponse.json({ ...EMPTY_STATE, phase: phaseParam });
      }
      return NextResponse.json({
        pin: pin || null,
        splitPayment: { ...EMPTY_STATE },
        auraFee: { ...EMPTY_STATE },
        storePayment: { ...EMPTY_STATE },
      });
    }

    if (isSpidiPhase(phaseParam)) {
      const latest = await latestTxForReservationPhase(authorizedResId, phaseParam);
      const tx = latest ? await refreshFromSpidi(latest) : null;
      return NextResponse.json({ ...toPhaseState(tx), phase: phaseParam });
    }

    const [splitLatest, auraLatest, storeLatest] = await Promise.all([
      latestTxForReservationPhase(authorizedResId, 'split_payment'),
      latestTxForReservationPhase(authorizedResId, 'aura_fee'),
      latestTxForReservationPhase(authorizedResId, 'store_payment'),
    ]);

    const [splitTx, auraTx, storeTx] = await Promise.all([
      splitLatest ? refreshFromSpidi(splitLatest) : Promise.resolve(null),
      auraLatest ? refreshFromSpidi(auraLatest) : Promise.resolve(null),
      storeLatest ? refreshFromSpidi(storeLatest) : Promise.resolve(null),
    ]);

    return NextResponse.json({
      pin: pin || null,
      reservationId: authorizedResId,
      splitPayment: toPhaseState(splitTx),
      auraFee: toPhaseState(auraTx),
      storePayment: toPhaseState(storeTx),
    });
  } catch (err: any) {
    console.error('[SPIDI Status Error]', err);
    return NextResponse.json(
      { error: err.message || 'Error al verificar estado de pago.' },
      { status: 500 }
    );
  }
}
