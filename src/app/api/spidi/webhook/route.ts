import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  getSpidiSessionStatus,
  validateSpidiAmountAndCurrency,
  verifySpidiWebhookSignature,
} from '@/lib/spidi';
import {
  extractSpidiPaymentMeta,
  failSession,
  isPaidStatus,
  recordRecipientAccreditationEvent,
  settleSession,
  type SpidiTxRow,
} from '@/lib/spidiSettlement';

const TX_COLUMNS =
  'session_id, phase, reservation_pin, reservation_id, status, bank_reference_id, amount_usd, expected_amount_usd, store_amount_usd, aura_fee_usd, spidi_transaction_url, receiver_credits, receiver_credits_summary, metadata';

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();

    const signature = req.headers.get('spidi-signature');
    const timestamp = req.headers.get('spidi-timestamp');
    const idempotencyKey = req.headers.get('idempotency-key');

    const freshSignatureOk = verifySpidiWebhookSignature(rawBody, timestamp, signature, undefined, 300);
    let delayedRetrySignatureOk = false;

    if (!freshSignatureOk) {
      // Soportar reintentos tardíos de SPIDI (hasta 24h) solo si el HMAC es válido y confirmamos contra API de SPIDI
      delayedRetrySignatureOk = verifySpidiWebhookSignature(
        rawBody,
        timestamp,
        signature,
        undefined,
        86400
      );
      if (!delayedRetrySignatureOk) {
        console.warn('[SPIDI Webhook] Firma inválida, timestamp expirado o cabeceras faltantes.', {
          hasTimestamp: Boolean(timestamp),
          hasSignature: Boolean(signature),
        });
        return NextResponse.json(
          { error: 'Firma inválida, timestamp vencido o cabeceras incompletas.' },
          { status: 401 }
        );
      }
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

    const tx = txData as (SpidiTxRow & { metadata?: Record<string, any> | null }) | null;
    if (!tx || !tx.phase) {
      console.warn('[SPIDI Webhook] Sesión desconocida o sin fase, se ignora:', sessionId);
      return NextResponse.json({
        success: true,
        event,
        received: true,
        ignored: 'sesion_desconocida',
      });
    }

    const existingMeta: Record<string, any> =
      tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
    const processedKeys: string[] = Array.isArray(existingMeta.processedIdempotencyKeys)
      ? existingMeta.processedIdempotencyKeys
      : [];

    if (idempotencyKey && processedKeys.includes(idempotencyKey)) {
      return NextResponse.json({
        success: true,
        message: 'Aviso deduplicado en historial de sesión.',
        deduplicated: true,
      });
    }

    // Si es un reintento tardío (>5m), confirmar estado vivo directamente contra la API de SPIDI
    if (delayedRetrySignatureOk && (event === 'payment_session.paid' || event === 'payment_session.accredited')) {
      try {
        const liveSession = await getSpidiSessionStatus(sessionId);
        const liveSt = String(liveSession?.status || '').toLowerCase();
        if (liveSt !== 'paid' && liveSt !== 'accredited') {
          return NextResponse.json(
            { error: 'Estado remoto SPIDI no confirma pago en reintento tardío.' },
            { status: 409 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: 'No se pudo verificar estado remoto de reintento tardío.' },
          { status: 503 }
        );
      }
    }

    const meta = extractSpidiPaymentMeta(data);

    switch (event) {
      case 'payment_session.paid':
      case 'payment_session.accredited': {
        const targetStatus: 'paid' | 'accredited' =
          event === 'payment_session.accredited' ? 'accredited' : 'paid';

        if (targetStatus === 'paid' && isPaidStatus(tx.status)) {
          break;
        }

        // Validar integridad de monto y moneda USD antes de liquidar dinero real
        const check = validateSpidiAmountAndCurrency({
          remoteAmount: meta.remoteAmount,
          remoteCurrency: meta.remoteCurrency,
          expectedAmountUsd: tx.expected_amount_usd ?? tx.amount_usd,
        });
        if (!check.ok) {
          console.error(
            `[SPIDI Webhook] BLOQUEADO por inconsistencia de monto/moneda (${sessionId}): ${check.reason}`
          );
          // Preservar metadata existente (walletAppliedUsd / walletUserId) para no perder holds de billetera
          await supabaseAdmin
            .from('spidi_transactions')
            .update({
              metadata: {
                ...existingMeta,
                amountMismatchIncident: {
                  event,
                  reason: check.reason,
                  remoteAmount: meta.remoteAmount,
                  remoteCurrency: meta.remoteCurrency,
                  detectedAt: new Date().toISOString(),
                },
              },
              updated_at: new Date().toISOString(),
            })
            .eq('session_id', sessionId);
          break;
        }

        await settleSession(
          tx,
          targetStatus,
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

        if (idempotencyKey) {
          const nextKeys = Array.from(new Set([...processedKeys, idempotencyKey])).slice(-20);
          const { data: freshTx } = await supabaseAdmin
            .from('spidi_transactions')
            .select('metadata')
            .eq('session_id', sessionId)
            .maybeSingle();
          const baseMeta =
            freshTx?.metadata && typeof freshTx.metadata === 'object'
              ? freshTx.metadata
              : existingMeta;
          await supabaseAdmin
            .from('spidi_transactions')
            .update({
              metadata: { ...baseMeta, processedIdempotencyKeys: nextKeys },
            })
            .eq('session_id', sessionId);
        }
        break;
      }

      case 'payment_session.accreditation_to_recipient_completed': {
        await recordRecipientAccreditationEvent(sessionId, 'completed', data?.credit || data || null);
        break;
      }

      case 'payment_session.accreditation_to_recipient_failed': {
        console.error(
          `[SPIDI Webhook] ALERTA CRITICA: Falló acreditación al comercio receptor para sesión ${sessionId}`,
          data?.credit || data
        );
        await recordRecipientAccreditationEvent(sessionId, 'failed', data?.credit || data || null);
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
