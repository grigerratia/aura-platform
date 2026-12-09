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
  store_amount_usd?: number | null;
  aura_fee_usd?: number | null;
  spidi_transaction_url?: string | null;
  payment_method?: string | null;
  crypto_order_id?: string | null;
  receiver_credits?: Record<string, unknown> | null;
  receiver_credits_summary?: Record<string, unknown> | null;
  payment_url?: string | null;
  payment_qr?: string | null;
}

export interface SpidiSettlementExtra {
  transactionUrl?: string | null;
  paymentMethod?: string | null;
  cryptoOrderId?: string | null;
  receiverCredits?: Record<string, unknown> | null;
  receiverCreditsSummary?: Record<string, unknown> | null;
}

export const isPaidStatus = (status?: string | null) =>
  status === 'paid' || status === 'accredited';

export function extractSpidiPaymentMeta(remote: any): {
  bankRef: string | null;
  transactionUrl: string | null;
  paymentMethod: string | null;
  cryptoOrderId: string | null;
  receiverCredits: Record<string, unknown> | null;
  receiverCreditsSummary: Record<string, unknown> | null;
} {
  const sp = remote?.session_payment || remote || {};
  const bankRef: string | null =
    sp?.payment_details?.bank_reference_id ||
    sp?.bank_reference_id ||
    sp?.receiver_credits?.owner?.bank_reference_id ||
    sp?.payment_details?.bank_reference ||
    remote?.bank_reference_id ||
    null;

  const transactionUrl: string | null =
    sp?.spidi_transaction_url || remote?.spidi_transaction_url || null;

  const paymentMethod: string | null =
    sp?.payment_method || remote?.payment_method || null;

  const cryptoOrderId: string | null =
    sp?.crypto_details?.crypto_order_id || remote?.crypto_details?.crypto_order_id || null;

  const receiverCredits: Record<string, unknown> | null =
    sp?.receiver_credits || remote?.receiver_credits || null;

  const receiverCreditsSummary: Record<string, unknown> | null =
    sp?.receiver_credits_summary || remote?.receiver_credits_summary || null;

  return {
    bankRef,
    transactionUrl,
    paymentMethod,
    cryptoOrderId,
    receiverCredits,
    receiverCreditsSummary,
  };
}

async function applyWalletDebitIdempotent(params: {
  userId: string;
  reservationId: string | null;
  pin: string | null;
  amountUsd: number;
}): Promise<boolean> {
  const { userId, reservationId, pin, amountUsd } = params;
  if (!userId || !UUID_RE.test(userId) || amountUsd <= 0) return false;

  try {
    if (reservationId && UUID_RE.test(reservationId)) {
      const { data: existing } = await supabaseAdmin
        .from('wallet_transactions')
        .select('id')
        .eq('user_id', userId)
        .eq('reservation_id', reservationId)
        .eq('type', 'APPLIED_TO_UNLOCK')
        .limit(1)
        .maybeSingle();
      if (existing) return true;
    }

    const { data: prof } = await supabaseAdmin
      .from('profiles')
      .select('wallet_credit_usd')
      .eq('id', userId)
      .maybeSingle();

    const currentCredit = Number(prof?.wallet_credit_usd || 0);
    const actualDebit = Number(Math.min(currentCredit, amountUsd).toFixed(2));
    if (actualDebit <= 0) return false;

    const newCredit = Number(Math.max(0, currentCredit - actualDebit).toFixed(2));
    await supabaseAdmin
      .from('profiles')
      .update({ wallet_credit_usd: newCredit })
      .eq('id', userId);

    await supabaseAdmin.from('wallet_transactions').insert({
      user_id: userId,
      reservation_id: reservationId && UUID_RE.test(reservationId) ? reservationId : null,
      amount_usd: -actualDebit,
      type: 'APPLIED_TO_UNLOCK',
      description: `Saldo Billetera aplicado en pago SPIDI (PIN #${pin || 'Aura'})`,
    });

    return true;
  } catch (err) {
    console.warn('[SPIDI Settlement] Error aplicando débito de billetera:', err);
    return false;
  }
}

export async function settleSession(
  tx: SpidiTxRow,
  status: 'paid' | 'accredited',
  bankRef: string | null,
  idempotencyKey?: string | null,
  extra?: SpidiSettlementExtra
): Promise<SpidiTxRow> {
  const ahora = new Date().toISOString();
  const ref = bankRef || tx.bank_reference_id || `SPIDI-${tx.session_id.slice(-6).toUpperCase()}`;
  const tieneUuidReserva = Boolean(tx.reservation_id && UUID_RE.test(tx.reservation_id));

  const transactionUrl = extra?.transactionUrl || tx.spidi_transaction_url || null;
  const paymentMethod = extra?.paymentMethod || tx.payment_method || null;
  const cryptoOrderId = extra?.cryptoOrderId || tx.crypto_order_id || null;
  const receiverCredits = extra?.receiverCredits || tx.receiver_credits || null;
  const receiverCreditsSummary =
    extra?.receiverCreditsSummary || tx.receiver_credits_summary || null;

  const txUpdate: Record<string, unknown> = {
    status,
    bank_reference_id: ref,
    updated_at: ahora,
  };
  if (idempotencyKey) txUpdate.idempotency_key = idempotencyKey;
  if (transactionUrl) txUpdate.spidi_transaction_url = transactionUrl;
  if (paymentMethod) txUpdate.payment_method = paymentMethod;
  if (cryptoOrderId) txUpdate.crypto_order_id = cryptoOrderId;
  if (receiverCredits) txUpdate.receiver_credits = receiverCredits;
  if (receiverCreditsSummary) txUpdate.receiver_credits_summary = receiverCreditsSummary;

  const { error: txErr } = await supabaseAdmin
    .from('spidi_transactions')
    .update(txUpdate)
    .eq('session_id', tx.session_id);

  if (txErr) {
    const minimalUpdate: Record<string, unknown> = {
      status,
      bank_reference_id: ref,
      updated_at: ahora,
    };
    if (idempotencyKey) minimalUpdate.idempotency_key = idempotencyKey;
    if (transactionUrl) minimalUpdate.spidi_transaction_url = transactionUrl;
    const { error: fallbackErr } = await supabaseAdmin
      .from('spidi_transactions')
      .update(minimalUpdate)
      .eq('session_id', tx.session_id);
    if (fallbackErr) {
      throw new Error(`No se pudo actualizar spidi_transactions: ${fallbackErr.message}`);
    }
  }

  // Leer metadata completa para verificar si se aplicó saldo de Billetera Aura
  const { data: fullTx } = await supabaseAdmin
    .from('spidi_transactions')
    .select('amount_usd, expected_amount_usd, store_amount_usd, aura_fee_usd, metadata')
    .eq('session_id', tx.session_id)
    .maybeSingle();

  const meta = (fullTx?.metadata as Record<string, unknown> | null) || {};
  const walletAppliedUsd = Number(meta.walletAppliedUsd || 0);
  const walletUserId = typeof meta.walletUserId === 'string' ? meta.walletUserId : '';
  let walletDebited = false;
  if (walletAppliedUsd > 0 && walletUserId) {
    walletDebited = await applyWalletDebitIdempotent({
      userId: walletUserId,
      reservationId: tx.reservation_id,
      pin: tx.reservation_pin,
      amountUsd: walletAppliedUsd,
    });
  }

  // 1. PAGO ÚNICO CON SPLIT (tienda + Aura en una sola sesión)
  if (tx.phase === 'split_payment') {
    const resQuery = supabaseAdmin
      .from('reservations')
      .select('id, total_price, unlock_fee_usd, store_payment_mode');

    const { data: resRow } = tieneUuidReserva
      ? await resQuery.eq('id', tx.reservation_id!).maybeSingle()
      : tx.reservation_pin
      ? await resQuery
          .eq('pin_code', tx.reservation_pin)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      : await resQuery.eq('spidi_split_session_id', tx.session_id).maybeSingle();

    const totalPriceUsd = Number(resRow?.total_price || 0);
    const paidTotalUsd = Number(
      fullTx?.expected_amount_usd || fullTx?.amount_usd || tx.amount_usd || 0
    );
    const auraFeeUsd = Number(
      fullTx?.aura_fee_usd || tx.aura_fee_usd || meta.auraFeeUsd || resRow?.unlock_fee_usd || 0
    );
    const storeAmountPaidUsd = Number(
      fullTx?.store_amount_usd ||
        tx.store_amount_usd ||
        meta.storeAmountUsd ||
        Math.max(0, Number((paidTotalUsd - auraFeeUsd).toFixed(2)))
    );
    const mode = String(resRow?.store_payment_mode || meta.storeMode || 'deposit_35');
    const isFull =
      mode === 'full_100' ||
      mode === 'full_95' ||
      (totalPriceUsd > 0 && storeAmountPaidUsd >= totalPriceUsd - 0.05);

    const remainingBalanceUsd = isFull
      ? 0
      : Math.max(0, Number((totalPriceUsd - storeAmountPaidUsd).toFixed(2)));

    const expiresAt7d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const updatePayload: Record<string, unknown> = {
      status: 'confirmed',
      payment_method: 'pago_movil',
      payment_type: 'apartado_7d',
      current_step: 'OPTION_B_CONFIRMED',
      payment_reference: ref,
      aura_fee_status: 'paid',
      aura_fee_verified_at: ahora,
      aura_fee_reference: ref,
      unlock_fee_usd: Number((auraFeeUsd + walletAppliedUsd).toFixed(2)),
      paid_with_wallet: walletDebited || walletAppliedUsd > 0,
      initial_deposit: paidTotalUsd,
      store_pay_balance_usd: remainingBalanceUsd,
      spidi_status: status,
      spidi_bank_reference: ref,
      spidi_store_status: status,
      spidi_store_bank_reference: ref,
      spidi_split_session_id: tx.session_id,
      spidi_split_status: status,
      expires_at: expiresAt7d,
      updated_at: ahora,
    };
    if (transactionUrl) updatePayload.spidi_transaction_url = transactionUrl;

    const targetId = resRow?.id || (tieneUuidReserva ? tx.reservation_id : null);
    const applyUpdate = async (payload: Record<string, unknown>) => {
      const q = supabaseAdmin.from('reservations').update(payload);
      return targetId
        ? q.eq('id', targetId)
        : tx.reservation_pin
        ? q.eq('pin_code', tx.reservation_pin)
        : q.eq('spidi_split_session_id', tx.session_id);
    };

    const { error } = await applyUpdate(updatePayload);
    if (error) {
      console.warn('[SPIDI Settlement] Fallback split_payment:', error.message);
      const { spidi_split_session_id, spidi_split_status, spidi_transaction_url, ...safePayload } =
        updatePayload;
      void spidi_split_session_id;
      void spidi_split_status;
      void spidi_transaction_url;
      await applyUpdate(safePayload);
    }
  } else if (tx.phase === 'aura_fee' && (tieneUuidReserva || tx.reservation_pin)) {
    const modeQuery = supabaseAdmin.from('reservations').select('id, aura_fee_mode');
    const { data: resMeta } = tieneUuidReserva
      ? await modeQuery.eq('id', tx.reservation_id!).maybeSingle()
      : await modeQuery
          .eq('pin_code', tx.reservation_pin!)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

    const updateAuraPayload: Record<string, unknown> = {
      spidi_aura_session_id: tx.session_id,
      aura_fee_status: 'paid',
      aura_fee_verified_at: ahora,
      aura_fee_reference: ref,
      paid_with_wallet: walletDebited || walletAppliedUsd > 0,
      spidi_status: status,
      spidi_bank_reference: ref,
      updated_at: ahora,
    };
    if (transactionUrl) updateAuraPayload.spidi_transaction_url = transactionUrl;

    if (resMeta?.aura_fee_mode === 'circulos') {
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
      ? await resQuery
          .eq('pin_code', tx.reservation_pin)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      : await resQuery.eq('spidi_store_session_id', tx.session_id).maybeSingle();

    const totalUsd = Number(resRow?.total_price || 0);
    const auraFeeUsd = Number(resRow?.unlock_fee_usd || +(totalUsd * 0.04).toFixed(2));
    const paidInPhase2 = Number(
      fullTx?.expected_amount_usd || fullTx?.amount_usd || tx.amount_usd || 0
    );
    const mode = resRow?.store_payment_mode || meta.storeMode;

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
    if (transactionUrl) updatePayload.spidi_transaction_url = transactionUrl;
    if (paidInPhase2 > 0) updatePayload.initial_deposit = paidInPhase2;

    const updateQuery = supabaseAdmin.from('reservations').update(updatePayload);
    const { error } = resRow?.id
      ? await updateQuery.eq('id', resRow.id)
      : tx.reservation_pin
      ? await updateQuery.eq('pin_code', tx.reservation_pin)
      : await updateQuery.eq('spidi_store_session_id', tx.session_id);

    if (error) console.warn('[SPIDI Settlement] reservations (store_payment):', error.message);
  }

  return {
    ...tx,
    status,
    bank_reference_id: ref,
    spidi_transaction_url: transactionUrl,
    payment_method: paymentMethod,
    crypto_order_id: cryptoOrderId,
    receiver_credits: receiverCredits,
    receiver_credits_summary: receiverCreditsSummary,
  };
}

export async function failSession(
  tx: SpidiTxRow,
  status: 'failed' | 'expired'
): Promise<SpidiTxRow> {
  if (isPaidStatus(tx.status)) return tx;
  const ahora = new Date().toISOString();

  await supabaseAdmin
    .from('spidi_transactions')
    .update({ status, updated_at: ahora })
    .eq('session_id', tx.session_id);

  if (tx.phase === 'split_payment') {
    await supabaseAdmin
      .from('reservations')
      .update({ spidi_split_status: status, spidi_status: status })
      .eq('spidi_split_session_id', tx.session_id);
  } else if (tx.phase === 'aura_fee') {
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
