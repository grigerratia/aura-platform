import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getSpidiSessionStatus, isSpidiPhase, type SpidiPhase } from '@/lib/spidi';
import {
  extractSpidiPaymentMeta,
  failSession,
  isPaidStatus,
  settleSession,
  type SpidiTxRow,
} from '@/lib/spidiSettlement';

const TX_COLUMNS =
  'session_id, phase, reservation_pin, reservation_id, status, bank_reference_id, amount_usd, expected_amount_usd, store_amount_usd, aura_fee_usd, spidi_transaction_url, receiver_credits, receiver_credits_summary, payment_url, payment_qr, created_at';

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

async function refreshFromSpidi(tx: SpidiTxRow): Promise<SpidiTxRow> {
  if (tx.status === 'failed' || tx.status === 'expired' || tx.status === 'superseded') {
    return tx;
  }

  // Si ya está acreditado con comprobante y liquidaciones, no volver a golpear SPIDI
  if (
    tx.status === 'accredited' &&
    tx.spidi_transaction_url &&
    tx.receiver_credits
  ) {
    return tx;
  }

  try {
    const remote = await getSpidiSessionStatus(tx.session_id);
    const remoteState: string | undefined = remote?.status;

    if (remoteState === 'paid' || remoteState === 'accredited') {
      const meta = extractSpidiPaymentMeta(remote);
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

async function latestTxForPhase(pin: string, phase: SpidiPhase): Promise<SpidiTxRow | null> {
  const { data } = await supabaseAdmin
    .from('spidi_transactions')
    .select(TX_COLUMNS)
    .eq('reservation_pin', pin)
    .eq('phase', phase)
    .neq('status', 'superseded')
    .order('created_at', { ascending: false });

  const rows = (data || []) as SpidiTxRow[];
  return rows.find((r) => isPaidStatus(r.status)) || rows[0] || null;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const sessionId = searchParams.get('sessionId')?.trim();
    const pin = searchParams.get('pin')?.trim();
    const phaseParam = searchParams.get('phase');

    if (!sessionId && !pin) {
      return NextResponse.json(
        { error: 'Se requiere sessionId o pin para consultar el estado.' },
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

      const tx = await refreshFromSpidi(data as SpidiTxRow);
      return NextResponse.json({ ...toPhaseState(tx), phase: tx.phase });
    }

    if (pin && isSpidiPhase(phaseParam)) {
      const latest = await latestTxForPhase(pin, phaseParam);
      const tx = latest ? await refreshFromSpidi(latest) : null;
      return NextResponse.json({ ...toPhaseState(tx), phase: phaseParam });
    }

    if (pin) {
      const [splitLatest, auraLatest, storeLatest] = await Promise.all([
        latestTxForPhase(pin, 'split_payment'),
        latestTxForPhase(pin, 'aura_fee'),
        latestTxForPhase(pin, 'store_payment'),
      ]);

      const [splitTx, auraTx, storeTx] = await Promise.all([
        splitLatest ? refreshFromSpidi(splitLatest) : Promise.resolve(null),
        auraLatest ? refreshFromSpidi(auraLatest) : Promise.resolve(null),
        storeLatest ? refreshFromSpidi(storeLatest) : Promise.resolve(null),
      ]);

      return NextResponse.json({
        pin,
        splitPayment: toPhaseState(splitTx),
        auraFee: toPhaseState(auraTx),
        storePayment: toPhaseState(storeTx),
      });
    }

    return NextResponse.json({ error: 'Parámetros inválidos.' }, { status: 400 });
  } catch (err: any) {
    console.error('[SPIDI Status Error]', err);
    return NextResponse.json(
      { error: err.message || 'Error al verificar estado de pago.' },
      { status: 500 }
    );
  }
}
