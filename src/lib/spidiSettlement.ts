import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { SpidiPhase } from '@/lib/spidi';
import { creditWalletAtomic, debitWalletAtomic } from '@/lib/walletServer';
import { markReservationStockReserved, reserveStoreProductStock } from '@/lib/stockServer';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SpidiTxStatus = 'created' | 'paid' | 'accredited' | 'failed' | 'expired' | 'superseded';

export const TERMINAL_RESERVATION_STATUSES = new Set([
  'completed',
  'COMPLETED_IN_STORE',
  'completada',
  'ATTENDED_NO_SALE',
  'cancelled',
  'cancelada',
  'REJECTED_OUT_OF_STOCK',
  'EXPIRED_NO_SHOW',
]);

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
  remoteAmount: number | null;
  remoteCurrency: string | null;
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

  const rawAmt =
    sp?.amount_reference ??
    remote?.amount_reference ??
    sp?.payment_details?.amount_reference ??
    null;
  const remoteAmount =
    rawAmt !== null && rawAmt !== undefined && Number.isFinite(Number(rawAmt))
      ? Number(rawAmt)
      : null;

  const rawCur =
    sp?.currency_reference ??
    remote?.currency_reference ??
    sp?.payment_details?.currency_reference ??
    null;
  const remoteCurrency = rawCur ? String(rawCur).trim().toUpperCase() : null;

  return {
    bankRef,
    transactionUrl,
    paymentMethod,
    cryptoOrderId,
    receiverCredits,
    receiverCreditsSummary,
    remoteAmount,
    remoteCurrency,
  };
}

/**
 * Libera un hold de Billetera Aura retenido al crear una sesión SPIDI cuando
 * esta pasa a superseded / failed / expired sin haberse pagado.
 */
export async function releaseSessionWalletHold(
  sessionId: string,
  reason: 'superseded' | 'failed' | 'expired' | 'cancelled'
): Promise<boolean> {
  try {
    const { data: fullTx } = await supabaseAdmin
      .from('spidi_transactions')
      .select('session_id, status, reservation_id, reservation_pin, metadata')
      .eq('session_id', sessionId)
      .maybeSingle();

    if (!fullTx || isPaidStatus(fullTx.status)) return false;

    const meta = ((fullTx.metadata as Record<string, unknown> | null) || {}) as Record<string, any>;
    const walletAppliedUsd = Number(meta.walletAppliedUsd || 0);
    const walletUserId = typeof meta.walletUserId === 'string' ? meta.walletUserId : '';
    const wasDebitedAtCheckout = Boolean(meta.walletDebitedAtCheckout);
    const alreadyReleased = Boolean(meta.walletHoldReleased);

    if (!wasDebitedAtCheckout || alreadyReleased || walletAppliedUsd <= 0 || !UUID_RE.test(walletUserId)) {
      return false;
    }

    const creditRes = await creditWalletAtomic({
      userId: walletUserId,
      reservationId: fullTx.reservation_id,
      amountUsd: walletAppliedUsd,
      type: 'CREDIT_FROM_FIT_ISSUE',
      description: `Saldo Billetera liberado (sesión SPIDI ${reason}, PIN #${fullTx.reservation_pin || 'Aura'})`,
      refTag: `spidi_release_${sessionId}`,
    });

    if (creditRes.ok) {
      await supabaseAdmin
        .from('spidi_transactions')
        .update({
          metadata: {
            ...meta,
            walletHoldReleased: true,
            walletHoldReleasedReason: reason,
            walletHoldReleasedAt: new Date().toISOString(),
          },
          updated_at: new Date().toISOString(),
        })
        .eq('session_id', sessionId);
      return true;
    }
    return false;
  } catch (err) {
    console.warn('[SPIDI Settlement] Error liberando hold de billetera:', err);
    return false;
  }
}

/**
 * Registra eventos de acreditación al comercio receptor (Split) en spidi_transactions.
 * Especialmente crítico cuando `payment_session.accreditation_to_recipient_failed` ocurre en producción.
 */
export async function recordRecipientAccreditationEvent(
  sessionId: string,
  status: 'completed' | 'failed',
  creditPayload: unknown
): Promise<void> {
  const ahora = new Date().toISOString();
  const { data: existing } = await supabaseAdmin
    .from('spidi_transactions')
    .select('metadata')
    .eq('session_id', sessionId)
    .maybeSingle();

  const currentMeta = ((existing?.metadata as Record<string, unknown> | null) || {}) as Record<
    string,
    unknown
  >;
  const nextMeta = {
    ...currentMeta,
    recipientAccreditationStatus: status,
    recipientAccreditationUpdatedAt: ahora,
    recipientAccreditationPayload: creditPayload || null,
  };

  const fullUpdate: Record<string, unknown> = {
    metadata: nextMeta,
    recipient_accreditation_status: status,
    recipient_accreditation_error: status === 'failed' ? creditPayload || { failed: true } : null,
    updated_at: ahora,
  };

  const { error } = await supabaseAdmin
    .from('spidi_transactions')
    .update(fullUpdate)
    .eq('session_id', sessionId);

  if (error) {
    // Fallback si aún no se aplicó la migración con columnas dedicadas
    await supabaseAdmin
      .from('spidi_transactions')
      .update({ metadata: nextMeta, updated_at: ahora })
      .eq('session_id', sessionId);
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

  // Leer metadata completa antes de actualizar
  const { data: fullTx } = await supabaseAdmin
    .from('spidi_transactions')
    .select('status, amount_usd, expected_amount_usd, store_amount_usd, aura_fee_usd, metadata')
    .eq('session_id', tx.session_id)
    .maybeSingle();

  const meta = ((fullTx?.metadata as Record<string, unknown> | null) || {}) as Record<string, any>;

  // PROTECCIÓN CRÍTICA: Si la sesión fue marcada superseded, NO sobrescribir la reserva activa.
  // Se registra incidente para auditoría/soporte en Master HQ.
  if (tx.status === 'superseded' || fullTx?.status === 'superseded') {
    console.error('[SPIDI Settlement] INCIDENTE: Pago recibido en sesión superseded:', tx.session_id);
    await supabaseAdmin
      .from('spidi_transactions')
      .update({
        bank_reference_id: ref,
        metadata: {
          ...meta,
          superseded_payment_incident: {
            receivedStatus: status,
            bankRef: ref,
            transactionUrl: extra?.transactionUrl || null,
            detectedAt: ahora,
          },
        },
        updated_at: ahora,
      })
      .eq('session_id', tx.session_id);
    return tx;
  }

  const transactionUrl = extra?.transactionUrl || tx.spidi_transaction_url || null;
  const paymentMethod = extra?.paymentMethod || tx.payment_method || null;
  const cryptoOrderId = extra?.cryptoOrderId || tx.crypto_order_id || null;
  const receiverCredits = extra?.receiverCredits || tx.receiver_credits || null;
  const receiverCreditsSummary =
    extra?.receiverCreditsSummary || tx.receiver_credits_summary || null;

  const walletAppliedUsd = Number(meta.walletAppliedUsd || 0);
  const walletUserId = typeof meta.walletUserId === 'string' ? meta.walletUserId : '';
  let walletDebited = Boolean(meta.walletDebitedAtCheckout);
  let walletShortfallUsd = 0;

  // Para sesiones antiguas o sin hold previo en checkout, debitar atómicamente con refTag por session_id
  if (!walletDebited && walletAppliedUsd > 0 && UUID_RE.test(walletUserId)) {
    const debitRes = await debitWalletAtomic({
      userId: walletUserId,
      reservationId: tx.reservation_id,
      amountUsd: walletAppliedUsd,
      type: 'APPLIED_TO_UNLOCK',
      description: `Saldo Billetera aplicado en pago SPIDI (PIN #${tx.reservation_pin || 'Aura'})`,
      refTag: `spidi_debit_${tx.session_id}`,
    });
    if (debitRes.ok) {
      walletDebited = true;
    } else {
      walletShortfallUsd = walletAppliedUsd;
      console.error(
        `[SPIDI Settlement] ALERTA: Faltante de billetera ($${walletAppliedUsd}) al liquidar sesión ${tx.session_id}: ${debitRes.error}`
      );
    }
  }

  const nextMeta =
    walletShortfallUsd > 0
      ? { ...meta, walletDebitShortfallUsd: walletShortfallUsd, walletShortfallDetectedAt: ahora }
      : meta;

  const txUpdate: Record<string, unknown> = {
    status,
    bank_reference_id: ref,
    metadata: nextMeta,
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

  const effectivePaymentMethod = paymentMethod || 'pago_movil';

  // 1. PAGO ÚNICO CON SPLIT (tienda + Aura en una sola sesión)
  if (tx.phase === 'split_payment') {
    const resQuery = supabaseAdmin
      .from('reservations')
      .select('id, status, store_id, product_id, stock_reserved, payment_type, total_price, unlock_fee_usd, store_payment_mode, expires_at');

    const { data: resRow } = tieneUuidReserva
      ? await resQuery.eq('id', tx.reservation_id!).maybeSingle()
      : await resQuery.eq('spidi_split_session_id', tx.session_id).maybeSingle();

    if (!resRow) {
      console.warn('[SPIDI Settlement] Reserva no encontrada por UUID/session_id para split:', tx.session_id);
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

    // PROTECCIÓN CRÍTICA: Nunca reabrir una reserva ya entregada, cancelada o cerrada
    if (TERMINAL_RESERVATION_STATUSES.has(String(resRow.status || ''))) {
      const metadataOnlyUpdate: Record<string, unknown> = {
        spidi_status: status,
        spidi_split_status: status,
        spidi_bank_reference: ref,
        spidi_store_status: status,
        spidi_store_bank_reference: ref,
        updated_at: ahora,
      };
      if (transactionUrl) metadataOnlyUpdate.spidi_transaction_url = transactionUrl;
      await supabaseAdmin.from('reservations').update(metadataOnlyUpdate).eq('id', resRow.id);
    } else {
      const totalPriceUsd = Number(resRow.total_price || 0);
      const paidTotalUsd = Number(
        fullTx?.expected_amount_usd || fullTx?.amount_usd || tx.amount_usd || 0
      );
      const auraFeeUsd = Number(
        fullTx?.aura_fee_usd || tx.aura_fee_usd || meta.auraFeeUsd || resRow.unlock_fee_usd || 0
      );
      const storeAmountPaidUsd = Number(
        fullTx?.store_amount_usd ||
          tx.store_amount_usd ||
          meta.storeAmountUsd ||
          Math.max(0, Number((paidTotalUsd - auraFeeUsd).toFixed(2)))
      );
      const mode = String(resRow.store_payment_mode || meta.storeMode || 'deposit_35');
      const isFull =
        mode === 'full_100' ||
        mode === 'full_95' ||
        (totalPriceUsd > 0 && storeAmountPaidUsd >= totalPriceUsd - 0.05);

      const remainingBalanceUsd = isFull
        ? 0
        : Math.max(0, Number((totalPriceUsd - storeAmountPaidUsd).toFixed(2)));

      // Solo fijar expiración +7d la primera vez (cuando aún no era paid/accredited)
      const expiresAt7d =
        isPaidStatus(tx.status) && resRow.expires_at
          ? resRow.expires_at
          : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

      const updatePayload: Record<string, unknown> = {
        status: 'confirmed',
        payment_method: effectivePaymentMethod,
        payment_type: 'apartado_7d',
        current_step: 'OPTION_B_CONFIRMED',
        payment_reference: ref,
        aura_fee_status: 'paid',
        aura_fee_verified_at: ahora,
        aura_fee_reference: ref,
        unlock_fee_usd: Number((auraFeeUsd + (walletDebited ? walletAppliedUsd : 0)).toFixed(2)),
        paid_with_wallet: walletDebited && walletAppliedUsd > 0,
        initial_deposit: storeAmountPaidUsd,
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

      const { error } = await supabaseAdmin
        .from('reservations')
        .update(updatePayload)
        .eq('id', resRow.id);

      if (error) {
        console.warn('[SPIDI Settlement] Fallback split_payment:', error.message);
        const {
          spidi_split_session_id,
          spidi_split_status,
          spidi_transaction_url,
          ...safePayload
        } = updatePayload;
        void spidi_split_session_id;
        void spidi_split_status;
        void spidi_transaction_url;
        const { error: retryErr } = await supabaseAdmin
          .from('reservations')
          .update(safePayload)
          .eq('id', resRow.id);
        if (retryErr) {
          console.error('[SPIDI Settlement] Fallback split_payment también falló:', retryErr.message);
        }
      }

      // Si aún no había stock apartado (p. ej. checkout directo), apartar 1 unidad al liquidar SPIDI
      if (
        resRow.stock_reserved !== true &&
        resRow.status !== 'ultimo_par' &&
        resRow.payment_type !== 'ultimo_par' &&
        resRow.store_id &&
        resRow.product_id
      ) {
        const hold = await reserveStoreProductStock({
          storeId: String(resRow.store_id),
          productId: String(resRow.product_id),
          units: 1,
        });
        if (hold.ok) {
          await markReservationStockReserved(resRow.id, true);
        }
      }
    }
  } else if (tx.phase === 'aura_fee') {
    const modeQuery = supabaseAdmin.from('reservations').select('id, status, aura_fee_mode');
    const { data: resMeta } = tieneUuidReserva
      ? await modeQuery.eq('id', tx.reservation_id!).maybeSingle()
      : await modeQuery.eq('spidi_aura_session_id', tx.session_id).maybeSingle();

    if (resMeta) {
      const isTerminal = TERMINAL_RESERVATION_STATUSES.has(String(resMeta.status || ''));
      const updateAuraPayload: Record<string, unknown> = {
        spidi_aura_session_id: tx.session_id,
        aura_fee_status: 'paid',
        aura_fee_verified_at: ahora,
        aura_fee_reference: ref,
        paid_with_wallet: walletDebited && walletAppliedUsd > 0,
        spidi_status: status,
        spidi_bank_reference: ref,
        updated_at: ahora,
      };
      if (transactionUrl) updateAuraPayload.spidi_transaction_url = transactionUrl;

      if (!isTerminal && resMeta.aura_fee_mode === 'circulos') {
        updateAuraPayload.status = 'confirmed';
        updateAuraPayload.current_step = 'OPTION_A_TICKET';
      }

      const { error } = await supabaseAdmin
        .from('reservations')
        .update(updateAuraPayload)
        .eq('id', resMeta.id);

      if (error) console.warn('[SPIDI Settlement] reservations (aura_fee):', error.message);
    }
  } else if (tx.phase === 'store_payment') {
    const resQuery = supabaseAdmin
      .from('reservations')
      .select('id, status, total_price, unlock_fee_usd, store_payment_mode, expires_at');

    const { data: resRow } = tieneUuidReserva
      ? await resQuery.eq('id', tx.reservation_id!).maybeSingle()
      : await resQuery.eq('spidi_store_session_id', tx.session_id).maybeSingle();

    if (resRow) {
      if (TERMINAL_RESERVATION_STATUSES.has(String(resRow.status || ''))) {
        const metaOnly: Record<string, unknown> = {
          spidi_store_status: status,
          spidi_store_bank_reference: ref,
          updated_at: ahora,
        };
        if (transactionUrl) metaOnly.spidi_transaction_url = transactionUrl;
        await supabaseAdmin.from('reservations').update(metaOnly).eq('id', resRow.id);
      } else {
        const totalUsd = Number(resRow.total_price || 0);
        const paidInPhase2 = Number(
          fullTx?.expected_amount_usd || fullTx?.amount_usd || tx.amount_usd || 0
        );
        const mode = resRow.store_payment_mode || meta.storeMode;

        // Fase 1 ya cobró auraFeeUsd por separado; el comercio recibe el 100% de totalUsd
        const remainingStoreBalance =
          mode === 'full_95' || mode === 'full_100' || (totalUsd > 0 && paidInPhase2 >= totalUsd - 0.05)
            ? 0
            : Math.max(0, +(totalUsd - paidInPhase2).toFixed(2));

        const expiresAt7d =
          isPaidStatus(tx.status) && resRow.expires_at
            ? resRow.expires_at
            : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

        const updatePayload: Record<string, unknown> = {
          spidi_store_session_id: tx.session_id,
          status: 'confirmed',
          payment_method: effectivePaymentMethod,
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

        const { error } = await supabaseAdmin
          .from('reservations')
          .update(updatePayload)
          .eq('id', resRow.id);

        if (error) console.warn('[SPIDI Settlement] reservations (store_payment):', error.message);
      }
    }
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

  // Devolver el hold de Billetera Aura retenido si la sesión expiró o falló sin cobrarse
  await releaseSessionWalletHold(tx.session_id, status);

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
