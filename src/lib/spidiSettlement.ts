// src/lib/spidiSettlement.ts
// Liquidación por fase: cada sesión SPIDI solo afecta a SU fase (aura_fee o store_payment).
// Prioriza reservation_id (UUID) para evitar colisiones de PIN de 4 dígitos.

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { SpidiPhase } from '@/lib/spidi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SpidiTxStatus = 'created' | 'paid' | 'accredited' | 'failed' | 'expired' | 'superseded';

export interface SpidiTxRow {
  session_id: string;
  phase: SpidiPhase | null;
  reservation_pin: string | null;
  reservation_id: string | null;
  status: SpidiTxStatus;
  bank_reference_id: string | null;
  amount_usd: number | null;
  expected_amount_usd?: number | null;
  payment_url?: string | null;
  payment_qr?: string | null;
}

export const isPaidStatus = (status?: string | null) => status === 'paid' || status === 'accredited';

export async function settleSession(
  tx: SpidiTxRow,
  status: 'paid' | 'accredited',
  bankRef: string | null,
  idempotencyKey?: string | null
): Promise<SpidiTxRow> {
  const ahora = new Date().toISOString();
  const ref = bankRef || `SPIDI-${tx.session_id.slice(-6).toUpperCase()}`;
  const tieneUuidReserva = Boolean(tx.reservation_id && UUID_RE.test(tx.reservation_id));

  const txUpdate: Record<string, unknown> = {
    status,
    bank_reference_id: ref,
    updated_at: ahora,
  };
  if (idempotencyKey) txUpdate.idempotency_key = idempotencyKey;

  const { error: txErr } = await supabaseAdmin
    .from('spidi_transactions')
    .update(txUpdate)
    .eq('session_id', tx.session_id);
  if (txErr) throw new Error(`No se pudo actualizar spidi_transactions: ${txErr.message}`);

  if (tx.phase === 'aura_fee' && (tieneUuidReserva || tx.reservation_pin)) {
    const modeQuery = supabaseAdmin.from('reservations').select('id, aura_fee_mode');
    const { data: resMeta } = tieneUuidReserva
      ? await modeQuery.eq('id', tx.reservation_id!).maybeSingle()
      : await modeQuery.eq('pin_code', tx.reservation_pin!).order('created_at', { ascending: false }).limit(1).maybeSingle();

    const updateAuraPayload: Record<string, unknown> = {
      spidi_aura_session_id: tx.session_id,
      aura_fee_status: 'paid',
      aura_fee_verified_at: ahora,
      aura_fee_reference: ref,
      spidi_status: status,
      spidi_bank_reference: ref,
      updated_at: ahora,
    };

    if (resMeta?.aura_fee_mode === 'manadas') {
      updateAuraPayload.status = 'confirmed';
      updateAuraPayload.current_step = 'OPTION_A_TICKET';
    }

    const consultaAura = supabaseAdmin.from('reservations').update(updateAuraPayload);
    const { error } = resMeta?.id
      ? await consultaAura.eq('id', resMeta.id)
      : tieneUuidReserva
      ? await consultaAura.eq('id', tx.reservation_id!)
      : await consultaAura.eq('pin_code', tx.reservation_pin!);

    if (error) console.warn('[SPIDI Settlement] reservations (aura_fee):', error.message);
  } else if (tx.phase === 'store_payment') {
    const resQuery = supabaseAdmin
      .from('reservations')
      .select('id, total_price, unlock_fee_usd, store_payment_mode');

    const { data: resRow } = tieneUuidReserva
      ? await resQuery.eq('id', tx.reservation_id!).maybeSingle()
      : tx.reservation_pin
      ? await resQuery.eq('pin_code', tx.reservation_pin).order('created_at', { ascending: false }).limit(1).maybeSingle()
      : await resQuery.eq('spidi_store_session_id', tx.session_id).maybeSingle();

    const { data: fullTx } = await supabaseAdmin
      .from('spidi_transactions')
      .select('amount_usd, expected_amount_usd, metadata')
      .eq('session_id', tx.session_id)
      .maybeSingle();

    const totalUsd = Number(resRow?.total_price || 0);
    const auraFeeUsd = Number(resRow?.unlock_fee_usd || +(totalUsd * 0.05).toFixed(2));
    const paidInPhase2 = Number(
      fullTx?.expected_amount_usd || fullTx?.amount_usd || tx.amount_usd || 0
    );
    const mode = resRow?.store_payment_mode || (fullTx?.metadata as Record<string, unknown> | null)?.storeMode;

    const remainingStoreBalance =
      mode === 'full_95' || (totalUsd > 0 && paidInPhase2 >= totalUsd - auraFeeUsd - 0.05)
        ? 0
        : Math.max(0, +(totalUsd - auraFeeUsd - paidInPhase2).toFixed(2));

    const expiresAt7d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const updatePayload: Record<string, unknown> = {
      spidi_store_session_id: tx.session_id,
      status: 'confirmed',
      payment_method: 'pago_movil',
      payment_type: 'apartado_7d',
      current_step: 'OPTION_B_CONFIRMED',
      payment_reference: ref,
      spidi_store_status: status,
      spidi_store_bank_reference: ref,
      store_pay_balance_usd: remainingStoreBalance,
      expires_at: expiresAt7d,
      updated_at: ahora,
    };

    if (paidInPhase2 > 0) {
      updatePayload.initial_deposit = paidInPhase2;
    }

    const updateQuery = supabaseAdmin.from('reservations').update(updatePayload);
    const { error } = resRow?.id
      ? await updateQuery.eq('id', resRow.id)
      : tx.reservation_pin
      ? await updateQuery.eq('pin_code', tx.reservation_pin)
      : await updateQuery.eq('spidi_store_session_id', tx.session_id);

    if (error) console.warn('[SPIDI Settlement] reservations (store_payment):', error.message);
  }

  return { ...tx, status, bank_reference_id: ref };
}

export async function failSession(tx: SpidiTxRow, status: 'failed' | 'expired'): Promise<SpidiTxRow> {
  if (isPaidStatus(tx.status)) return tx;
  const ahora = new Date().toISOString();

  await supabaseAdmin
    .from('spidi_transactions')
    .update({ status, updated_at: ahora })
    .eq('session_id', tx.session_id);

  if (tx.phase === 'aura_fee') {
    await supabaseAdmin
      .from('reservations')
      .update({ spidi_status: status })
      .eq('spidi_aura_session_id', tx.session_id);
  } else if (tx.phase === 'store_payment') {
    await supabaseAdmin
      .from('reservations')
      .update({ spidi_store_status: status })
      .eq('spidi_store_session_id', tx.session_id);
  }

  return { ...tx, status };
}
