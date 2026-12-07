import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifySpidiWebhookSignature } from '@/lib/spidi';
import {
  extractSpidiPaymentMeta,
  failSession,
  isPaidStatus,
  settleSession,
  type SpidiTxRow,
} from '@/lib/spidiSettlement';

const TX_COLUMNS =
  'session_id, phase, reservation_pin, reservation_id, status, bank_reference_id, amount_usd, expected_amount_usd, store_amount_usd, aura_fee_usd, spidi_transaction_url, receiver_credits, receiver_credits_summary';

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();

    const signature = req.headers.get('spidi-signature');
    const timestamp = req.headers.get('spidi-timestamp');
    const idempotencyKey = req.headers.get('idempotency-key');

    if (!verifySpidiWebhookSignature(rawBody, timestamp, signature)) {
      console.warn('[SPIDI Webhook] Firma inválida o cabeceras faltantes.', {
        hasTimestamp: Boolean(timestamp),
        hasSignature: Boolean(signature),
      });
      return NextResponse.json(
        { error: 'Firma inválida o cabeceras incompletas.' },
        { status: 401 }
      );
    }

    const payload = JSON.parse(rawBody);
    const event: string | undefined = payload?.event;
    const data = payload?.data || {};
    const sessionId: string | undefined =
      data?.session_id || data?.session_payment?.session_id || data?.id;

    if (idempotencyKey) {
      const { data: existing } = await supabaseAdmin
        .from('spidi_transactions')
        .select('session_id')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      if (existing) {
        return NextResponse.json({
          success: true,
          message: 'Aviso deduplicado por idempotency-key.',
          deduplicated: true,
        });
      }
    }

    if (!sessionId) {
      return NextResponse.json({
        success: true,
        event,
        received: true,
        ignored: 'sin session_id',
      });
    }

    const { data: txData } = await supabaseAdmin
      .from('spidi_transactions')
      .select(TX_COLUMNS)
      .eq('session_id', sessionId)
      .maybeSingle();

    const tx = txData as SpidiTxRow | null;
    if (!tx || !tx.phase) {
      console.warn('[SPIDI Webhook] Sesión desconocida o sin fase, se ignora:', sessionId);
      return NextResponse.json({
        success: true,
        event,
        received: true,
        ignored: 'sesion_desconocida',
      });
    }

    const meta = extractSpidiPaymentMeta(data);

    switch (event) {
      case 'payment_session.paid': {
        if (!isPaidStatus(tx.status)) {
          await settleSession(tx, 'paid', meta.bankRef, idempotencyKey, {
            transactionUrl: meta.transactionUrl,
            paymentMethod: meta.paymentMethod,
            cryptoOrderId: meta.cryptoOrderId,
            receiverCredits: meta.receiverCredits,
            receiverCreditsSummary: meta.receiverCreditsSummary,
          });
        }
        break;
      }

      case 'payment_session.accredited': {
        await settleSession(
          tx,
          'accredited',
          meta.bankRef || tx.bank_reference_id,
          idempotencyKey,
          {
            transactionUrl: meta.transactionUrl,
            paymentMethod: meta.paymentMethod,
            cryptoOrderId: meta.cryptoOrderId,
            receiverCredits: meta.receiverCredits,
            receiverCreditsSummary: meta.receiverCreditsSummary,
          }
        );
        break;
      }

      case 'payment_session.accreditation_to_recipient_completed':
      case 'payment_session.accreditation_to_recipient_failed': {
        console.info(`[SPIDI Webhook] ${event} para sesión ${sessionId}`, {
          credit: data?.credit || null,
        });
        break;
      }

      case 'payment_session.failed':
      case 'payment_session.expired': {
        await failSession(tx, event === 'payment_session.failed' ? 'failed' : 'expired');
        break;
      }

      default:
        break;
    }

    return NextResponse.json({ success: true, event, received: true });
  } catch (err: any) {
    console.error('[SPIDI Webhook Processing Error]', err);
    return NextResponse.json(
      { error: err.message || 'Error interno al procesar webhook' },
      { status: 500 }
    );
  }
}
