// src/app/api/spidi/webhook/route.ts
// Receptor oficial de Webhooks SPIDI con validación criptográfica HMAC-SHA256 e idempotencia.

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifySpidiWebhookSignature } from '@/lib/spidi';
import { failSession, isPaidStatus, settleSession, type SpidiTxRow } from '@/lib/spidiSettlement';

const TX_COLUMNS =
  'session_id, phase, reservation_pin, reservation_id, status, bank_reference_id, amount_usd';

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
      return NextResponse.json({ error: 'Firma inválida o cabeceras incompletas.' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);
    const event: string | undefined = payload?.event;
    const data = payload?.data || {};
    const sessionId: string | undefined = data?.session_id || data?.id;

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
      return NextResponse.json({ success: true, event, received: true, ignored: 'sin session_id' });
    }

    const { data: txData } = await supabaseAdmin
      .from('spidi_transactions')
      .select(TX_COLUMNS)
      .eq('session_id', sessionId)
      .maybeSingle();

    const tx = txData as SpidiTxRow | null;
    if (!tx || !tx.phase) {
      console.warn('[SPIDI Webhook] Sesión desconocida o sin fase, se ignora:', sessionId);
      return NextResponse.json({ success: true, event, received: true, ignored: 'sesion_desconocida' });
    }

    const bankRef: string | null =
      data?.session_payment?.bank_reference_id ||
      data?.bank_reference_id ||
      data?.session_payment?.payment_details?.bank_reference ||
      null;

    switch (event) {
      case 'payment_session.paid': {
        if (!isPaidStatus(tx.status)) {
          await settleSession(tx, 'paid', bankRef, idempotencyKey);
        }
        break;
      }

      case 'payment_session.accredited': {
        await settleSession(tx, 'accredited', bankRef || tx.bank_reference_id, idempotencyKey);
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
