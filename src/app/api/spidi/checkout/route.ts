import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  buildSpidiIdentifier,
  computeCirculoAuraFeeUsd,
  computePhaseAmountUsd,
  computeSplitBreakdownUsd,
  createSpidiButtonSession,
  getSpidiConfig,
  getSpidiSessionStatus,
  isSpidiPhase,
  type SpidiPhase,
  type SpidiSplitConfig,
  type SplitPaymentMode,
  type StorePaymentMode,
} from '@/lib/spidi';
import {
  extractSpidiPaymentMeta,
  isPaidStatus,
  releaseSessionWalletHold,
  settleSession,
  TERMINAL_RESERVATION_STATUSES,
  type SpidiTxRow,
} from '@/lib/spidiSettlement';
import { getServerEffectivePricing } from '@/lib/pricingServer';
import { isStoreVerified } from '@/lib/storeStatus';
import { getEffectiveProduct } from '@/lib/flashDeals';
import { creditWalletAtomic, debitWalletAtomic } from '@/lib/walletServer';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Calcula el precio autoritativo en servidor para evitar manipulación de `reservations.total_price`.
 */
async function resolveAuthoritativePriceUsd(
  reservation: Record<string, any>,
  isCirculo: boolean
): Promise<number> {
  const fallbackPrice = Number(reservation.total_price || reservation.price_usd || 0);

  if (isCirculo && UUID_RE.test(String(reservation.id || ''))) {
    const { data: member } = await supabaseAdmin
      .from('circulo_members')
      .select('units_requested, group_id, circulo_groups(wholesale_price_usd)')
      .eq('reservation_id', reservation.id)
      .maybeSingle();

    const group = (member as any)?.circulo_groups;
    const wholesaleUnit = Number(group?.wholesale_price_usd || 0);
    const units = Math.max(1, Number(member?.units_requested || 1));
    if (wholesaleUnit > 0) {
      return Number((wholesaleUnit * units).toFixed(2));
    }
    return fallbackPrice;
  }

  if (
    UUID_RE.test(String(reservation.store_id || '')) &&
    UUID_RE.test(String(reservation.product_id || ''))
  ) {
    const { data: sp } = await supabaseAdmin
      .from('store_products')
      .select('*, products(*)')
      .eq('store_id', reservation.store_id)
      .eq('product_id', reservation.product_id)
      .maybeSingle();

    if (sp) {
      const rawProd = ((sp as any).products || {}) as Record<string, any>;
      const meta = ((sp as any).metadata && typeof (sp as any).metadata === 'object'
        ? (sp as any).metadata
        : {}) as Record<string, any>;
      const specs = (rawProd.specs && typeof rawProd.specs === 'object' ? rawProd.specs : {}) as Record<
        string,
        any
      >;

      const regularPrice = Number(rawProd.regular_price_usd || sp.price || rawProd.price || 0);
      const effective = getEffectiveProduct({
        id: reservation.product_id,
        name: rawProd.name || reservation.product_name || 'Producto',
        price: Number(sp.price || rawProd.price || 0),
        regular_price_usd: regularPrice,
        aura_price_usd: Number(sp.price || rawProd.aura_price_usd || rawProd.price || 0),
        discount_percent: Number(sp.discount_percent || 0),
        has_discount: Boolean(sp.has_discount || meta.has_discount || Number(sp.discount_percent || 0) > 0),
        discount_ends_at: sp.discount_ends_at || meta.discount_ends_at || specs.discount_ends_at || null,
      });

      const serverPrice = Number(effective.aura_price_usd || effective.price || 0);
      // Respetar el precio de oferta congelado cuando se creó la reserva si la ventana sigue vigente
      const reservationStillValid = Boolean(
        reservation.expires_at && new Date(reservation.expires_at).getTime() > Date.now()
      );
      if (
        reservationStillValid &&
        fallbackPrice > 0 &&
        fallbackPrice < serverPrice &&
        fallbackPrice <= regularPrice
      ) {
        return Number(fallbackPrice.toFixed(2));
      }
      if (serverPrice > 0) {
        return Number(serverPrice.toFixed(2));
      }
    }
  }

  return fallbackPrice;
}

export async function POST(req: NextRequest) {
  try {
    // 1. Autenticación obligatoria en TODAS las fases SPIDI
    const user = await getServerAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { error: 'Inicia sesión para iniciar el pago con SPIDI.' },
        { status: 401 }
      );
    }

    const { data: userProfile } = await supabaseAdmin
      .from('profiles')
      .select('wallet_credit_usd, is_blocked, block_reason')
      .eq('id', user.id)
      .maybeSingle();

    if (userProfile?.is_blocked) {
      return NextResponse.json(
        { error: userProfile.block_reason || 'Tu cuenta está suspendida temporalmente.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { reservationId, productName } = body;
    const useWallet = Boolean(body.useWallet);
    const phase: SpidiPhase | undefined = isSpidiPhase(body.phase) ? body.phase : undefined;
    const rawMode = String(body.storeMode || 'deposit_35');
    const splitMode: SplitPaymentMode =
      rawMode === 'full_100' || rawMode === 'full_95' ? 'full_100' : 'deposit_35';
    const legacyStoreMode: StorePaymentMode =
      rawMode === 'full_95' || rawMode === 'full_100' ? 'full_95' : 'deposit_30';
    const cleanPin = body.pin ? String(body.pin).trim() : '';

    if (!phase) {
      return NextResponse.json({ error: 'Fase de pago inválida.' }, { status: 400 });
    }
    if (!cleanPin && !UUID_RE.test(String(reservationId || ''))) {
      return NextResponse.json({ error: 'Se requiere el identificador o PIN de la reserva.' }, { status: 400 });
    }

    const reservationQuery = supabaseAdmin.from('reservations').select('*');
    const { data: reservation } =
      reservationId && UUID_RE.test(String(reservationId))
        ? await reservationQuery.eq('id', reservationId).maybeSingle()
        : await reservationQuery
            .eq('pin_code', cleanPin)
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

    if (!reservation) {
      return NextResponse.json(
        { error: 'No se encontró la reserva asociada al pago.' },
        { status: 404 }
      );
    }

    // 2. Propiedad estricta de la reserva
    if (!reservation.user_id || reservation.user_id !== user.id) {
      return NextResponse.json(
        { error: 'No tienes permiso para pagar esta reserva.' },
        { status: 403 }
      );
    }

    // 3. No permitir iniciar pagos en reservas terminales (entregadas o canceladas)
    if (TERMINAL_RESERVATION_STATUSES.has(String(reservation.status || ''))) {
      return NextResponse.json(
        { error: 'Esta reserva ya fue cerrada o cancelada.' },
        { status: 409 }
      );
    }

    const resolvedPin = cleanPin || String(reservation.pin_code || '').trim();
    const isCirculo = reservation.aura_fee_mode === 'circulos';
    if (isCirculo && phase !== 'aura_fee') {
      return NextResponse.json(
        { error: 'En Circulos el pago mayorista se realiza directo en la tienda.' },
        { status: 400 }
      );
    }

    // 4. Verificar tienda activa y verificada
    let store: Record<string, any> | null = null;
    if (reservation.store_id) {
      const { data: storeData, error: storeErr } = await supabaseAdmin
        .from('stores')
        .select('*')
        .eq('id', reservation.store_id)
        .maybeSingle();
      if (storeErr) {
        console.error('[SPIDI Checkout] Error leyendo tienda:', storeErr.message);
      }
      store = storeData;
      if (!store || !isStoreVerified(store)) {
        return NextResponse.json(
          { error: 'Esta tienda no está habilitada actualmente para recibir pagos.' },
          { status: 403 }
        );
      }
    }

    // 5. Precio autoritativo desde catálogo / grupo en servidor (nunca confiar ciegamente en cliente)
    const priceUsd = await resolveAuthoritativePriceUsd(reservation, isCirculo);
    if (!priceUsd || isNaN(priceUsd) || priceUsd <= 0) {
      return NextResponse.json(
        { error: 'La reserva no tiene un precio válido.' },
        { status: 400 }
      );
    }

    // Sincronizar si el total guardado en la reserva difiere del precio real de catálogo
    if (Math.abs(Number(reservation.total_price || 0) - priceUsd) > 0.01) {
      await supabaseAdmin
        .from('reservations')
        .update({ total_price: priceUsd, updated_at: new Date().toISOString() })
        .eq('id', reservation.id);
    }

    // 6. Verificar sesiones previas 'created' de esta reserva antes de reemplazarlas o liberar billetera
    const { data: priorCreated } = await supabaseAdmin
      .from('spidi_transactions')
      .select(
        'session_id, phase, reservation_pin, reservation_id, status, bank_reference_id, amount_usd, expected_amount_usd, store_amount_usd, aura_fee_usd, spidi_transaction_url'
      )
      .eq('reservation_id', reservation.id)
      .eq('phase', phase)
      .eq('status', 'created');

    if (priorCreated && priorCreated.length > 0) {
      for (const prev of priorCreated) {
        try {
          const remote = await getSpidiSessionStatus(prev.session_id);
          const remoteSt = String(remote?.status || '').toLowerCase();
          if (remoteSt === 'paid' || remoteSt === 'accredited') {
            const meta = extractSpidiPaymentMeta(remote);
            await settleSession(
              prev as SpidiTxRow,
              remoteSt as 'paid' | 'accredited',
              meta.bankRef || prev.bank_reference_id,
              null,
              {
                transactionUrl: meta.transactionUrl,
                paymentMethod: meta.paymentMethod,
                cryptoOrderId: meta.cryptoOrderId,
                receiverCredits: meta.receiverCredits,
                receiverCreditsSummary: meta.receiverCreditsSummary,
              }
            );
            return NextResponse.json(
              { error: 'Tu pago anterior ya fue procesado con éxito. Recarga tu pase.' },
              { status: 409 }
            );
          }
        } catch {
          // Si la sesión remota no responde o sigue sin pagar, reemplazar normalmente
        }

        await supabaseAdmin
          .from('spidi_transactions')
          .update({ status: 'superseded', updated_at: new Date().toISOString() })
          .eq('session_id', prev.session_id)
          .eq('status', 'created');

        await releaseSessionWalletHold(prev.session_id, 'superseded');
      }
    }

    // Extender ventana activa de pago a 30 min en la reserva mientras paga en SPIDI
    await supabaseAdmin
      .from('reservations')
      .update({
        expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', reservation.id);

    // Releer saldo real de Billetera Aura tras liberar posibles holds previos de esta misma reserva
    const walletUserId = useWallet ? user.id : null;
    let availableWalletCents = 0;
    if (walletUserId) {
      const { data: freshProf } = await supabaseAdmin
        .from('profiles')
        .select('wallet_credit_usd')
        .eq('id', user.id)
        .maybeSingle();
      availableWalletCents = Math.max(0, Math.round(Number(freshProf?.wallet_credit_usd || 0) * 100));
    }

    const pricing = await getServerEffectivePricing();
    let amountUsd = 0;
    let storeAmountUsd: number | null = null;
    let auraFeeUsd: number | null = null;
    let remainingBalanceUsd: number | null = null;
    let walletAppliedUsd = 0;
    let recipientAgreementId: string | null = null;
    let splitConfig: SpidiSplitConfig | undefined;

    if (phase === 'split_payment') {
      if (
        isPaidStatus(reservation.spidi_split_status) ||
        isPaidStatus(reservation.spidi_store_status)
      ) {
        return NextResponse.json(
          { error: 'Esta reserva ya fue pagada y confirmada.' },
          { status: 409 }
        );
      }

      if (!reservation.store_id || !store) {
        return NextResponse.json(
          { error: 'La reserva no tiene una tienda asociada.' },
          { status: 400 }
        );
      }

      if (!store.spidi_recipient_agreement_id) {
        return NextResponse.json(
          {
            error:
              'Esta tienda aún no ha activado su receptor de pagos SPIDI. Selecciona Retiro en tienda (3h) o contacta soporte.',
            code: 'STORE_SPLIT_NOT_CONFIGURED',
          },
          { status: 422 }
        );
      }

      const breakdown = computeSplitBreakdownUsd(priceUsd, splitMode, pricing);
      const baseAuraCents = Math.round(breakdown.auraFeeUsd * 100);
      const storeCents = Math.round(breakdown.storeAmountUsd * 100);

      // En SPIDI Split, el total debe ser estrictamente mayor al monto de la tienda (mín. $0.10 para Aura)
      const maxWalletDiscountCents = Math.max(0, baseAuraCents - 10);
      const appliedWalletCents = Math.min(availableWalletCents, maxWalletDiscountCents);
      walletAppliedUsd = Number((appliedWalletCents / 100).toFixed(2));

      const finalAuraCents = baseAuraCents - appliedWalletCents;
      const finalTotalCents = storeCents + finalAuraCents;

      amountUsd = Number((finalTotalCents / 100).toFixed(2));
      storeAmountUsd = breakdown.storeAmountUsd;
      auraFeeUsd = Number((finalAuraCents / 100).toFixed(2));
      remainingBalanceUsd = breakdown.remainingBalanceUsd;
      const resolvedRecipientId = String(store.spidi_recipient_agreement_id);
      recipientAgreementId = resolvedRecipientId;

      const labelProd = String(productName || reservation.product_name || 'Producto').slice(0, 60);
      splitConfig = {
        distribution: [
          {
            split_recipient_agreement_id: resolvedRecipientId,
            label: String(store.name || 'Comercio Aliado Aura').slice(0, 80),
            amount_reference: storeAmountUsd,
            observations: `${splitMode === 'full_100' ? 'Pago total' : 'Apartado 7d'} PIN #${resolvedPin} - ${labelProd}`.slice(0, 500),
          },
        ],
      };
    } else if (phase === 'store_payment') {
      const auraSessionId = reservation.spidi_aura_session_id;
      let auraPaid = false;
      if (auraSessionId) {
        const { data: auraTx } = await supabaseAdmin
          .from('spidi_transactions')
          .select('status')
          .eq('session_id', auraSessionId)
          .maybeSingle();
        auraPaid = isPaidStatus(auraTx?.status);
      }
      if (!auraPaid) {
        const { data: auraByRes } = await supabaseAdmin
          .from('spidi_transactions')
          .select('status')
          .eq('reservation_id', reservation.id)
          .eq('phase', 'aura_fee')
          .in('status', ['paid', 'accredited'])
          .limit(1)
          .maybeSingle();
        auraPaid = Boolean(auraByRes);
      }
      if (!auraPaid && reservation.aura_fee_status !== 'paid') {
        return NextResponse.json(
          { error: 'Primero debes completar el desbloqueo de Aura (Pago 1).' },
          { status: 409 }
        );
      }

      const alreadyPaidStoreId = reservation.spidi_store_session_id;
      if (alreadyPaidStoreId) {
        const { data: storeTx } = await supabaseAdmin
          .from('spidi_transactions')
          .select('status')
          .eq('session_id', alreadyPaidStoreId)
          .maybeSingle();
        if (isPaidStatus(storeTx?.status)) {
          return NextResponse.json(
            { error: 'El pago a la tienda ya fue confirmado.' },
            { status: 409 }
          );
        }
      }
      amountUsd = computePhaseAmountUsd(priceUsd, phase, legacyStoreMode, pricing);
    } else {
      if (reservation.aura_fee_status === 'paid') {
        return NextResponse.json(
          { error: 'El desbloqueo de Aura ya fue pagado.' },
          { status: 409 }
        );
      }
      // Para Círculos recalcular con pricing dinámico actual
      const rawFeeUsd = isCirculo
        ? computeCirculoAuraFeeUsd(priceUsd, pricing)
        : computePhaseAmountUsd(priceUsd, 'aura_fee', legacyStoreMode, pricing);

      const feeCents = Math.round(rawFeeUsd * 100);

      // Si la Billetera Aura cubre el 100% de la tarifa, debitar ATÓMICAMENTE antes de confirmar
      if (walletUserId && availableWalletCents >= feeCents && feeCents > 0) {
        const debitRes = await debitWalletAtomic({
          userId: walletUserId,
          reservationId: reservation.id,
          amountUsd: rawFeeUsd,
          type: 'APPLIED_TO_UNLOCK',
          description: `Desbloqueo 100% con Billetera Aura (PIN #${resolvedPin})`,
          refTag: `wallet_full_${reservation.id}`,
        });

        if (!debitRes.ok) {
          return NextResponse.json(
            { error: debitRes.error || 'Saldo insuficiente en Billetera Aura.' },
            { status: 409 }
          );
        }

        const nowIso = new Date().toISOString();
        const resUpdate: Record<string, unknown> = {
          unlock_fee_usd: rawFeeUsd,
          aura_fee_status: 'paid',
          aura_fee_verified_at: nowIso,
          aura_fee_reference: `WALLET-${resolvedPin}`,
          paid_with_wallet: true,
          updated_at: nowIso,
        };
        if (isCirculo) {
          resUpdate.status = 'confirmed';
          resUpdate.current_step = 'OPTION_A_TICKET';
        }
        await supabaseAdmin.from('reservations').update(resUpdate).eq('id', reservation.id);

        return NextResponse.json({
          success: true,
          phase,
          paidWithWalletOnly: true,
          walletAppliedUsd: rawFeeUsd,
          amountUsd: 0,
        });
      }

      // Descuento parcial de billetera respetando mínimo operativo SPIDI ($0.50)
      const maxPartialCents = Math.max(0, feeCents - 50);
      const appliedCents = Math.min(availableWalletCents, maxPartialCents);
      walletAppliedUsd = Number((appliedCents / 100).toFixed(2));
      amountUsd = Number(((feeCents - appliedCents) / 100).toFixed(2));
      auraFeeUsd = amountUsd;
    }

    // 7. Retener (debitar atómicamente) el saldo de Billetera Aura ANTES de crear la sesión SPIDI
    //    Evita doble gasto en sesiones concurrentes; si falla SPIDI o expira la sesión se revierte automáticamente.
    const holdNonce = crypto.randomBytes(4).toString('hex');
    let walletHoldDebited = false;
    if (walletAppliedUsd > 0 && walletUserId) {
      const holdRes = await debitWalletAtomic({
        userId: walletUserId,
        reservationId: reservation.id,
        amountUsd: walletAppliedUsd,
        type: 'APPLIED_TO_UNLOCK',
        description: `Reserva de saldo Billetera para pago SPIDI (PIN #${resolvedPin})`,
        refTag: `spidi_hold_${reservation.id}_${holdNonce}`,
      });

      if (!holdRes.ok) {
        return NextResponse.json(
          { error: 'Tu saldo de Billetera Aura cambió. Recarga e intenta nuevamente.' },
          { status: 409 }
        );
      }
      walletHoldDebited = true;
    }

    const rollbackWalletHold = async () => {
      if (!walletHoldDebited || !walletUserId || walletAppliedUsd <= 0) return;
      await creditWalletAtomic({
        userId: walletUserId,
        reservationId: reservation.id,
        amountUsd: walletAppliedUsd,
        type: 'CREDIT_FROM_FIT_ISSUE',
        description: `Reverso automático por fallo al crear sesión SPIDI (PIN #${resolvedPin})`,
        refTag: `spidi_rollback_${reservation.id}_${holdNonce}`,
      });
    };

    const identifier = buildSpidiIdentifier(resolvedPin, phase);
    const prodLabel = String(productName || reservation.product_name || 'Reserva');
    const description =
      phase === 'split_payment'
        ? `${splitMode === 'full_100' ? 'Compra total' : 'Apartado 7 días'} Aura: ${prodLabel}`.slice(0, 120)
        : phase === 'aura_fee'
        ? `${isCirculo ? 'Desbloqueo Círculo' : 'Desbloqueo Aura'}: ${prodLabel}`.slice(0, 100)
        : `Apartado en tienda: ${prodLabel}`.slice(0, 100);

    const config = getSpidiConfig();
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/+$/, '');

    let sessionData;
    try {
      const spidiRes = await createSpidiButtonSession({
        amountUsd,
        identifier,
        description,
        phase,
        durationMinutes: 20,
        successUrl: `${baseUrl}/pago-exitoso?phase=${phase}&pin=${encodeURIComponent(resolvedPin)}&reservationId=${encodeURIComponent(reservation.id)}`,
        failureUrl: `${baseUrl}/pago-fallido?phase=${phase}&pin=${encodeURIComponent(resolvedPin)}`,
        webhookUrl: `${baseUrl}/api/spidi/webhook`,
        split: splitConfig,
      });
      sessionData = spidiRes.data;
    } catch (spidiErr: any) {
      await rollbackWalletHold();
      console.error('[SPIDI Checkout] Error al crear sesión SPIDI:', spidiErr?.message || spidiErr);
      return NextResponse.json(
        { error: 'La pasarela de pagos no está disponible en este momento. Intenta de nuevo.' },
        { status: 502 }
      );
    }

    const sessionId = sessionData.session_id;

    const txRecord: Record<string, unknown> = {
      session_id: sessionId,
      reservation_id: reservation.id,
      reservation_pin: resolvedPin,
      phase,
      account_id: config.accountId,
      agreement_id: sessionData.agreement_id || config.agreementId,
      store_id: reservation.store_id || null,
      split_recipient_agreement_id: recipientAgreementId,
      amount_usd: sessionData.amount_reference,
      expected_amount_usd: amountUsd,
      store_amount_usd: storeAmountUsd,
      aura_fee_usd: auraFeeUsd,
      status: 'created',
      identifier: sessionData.identifier,
      description: sessionData.description,
      payment_url: sessionData.payment_url,
      payment_qr: sessionData.payment_qr,
      metadata: {
        phase,
        storeMode: phase === 'split_payment' ? splitMode : phase === 'store_payment' ? legacyStoreMode : null,
        storeAmountUsd,
        auraFeeUsd,
        remainingBalanceUsd,
        walletAppliedUsd,
        walletUserId: walletAppliedUsd > 0 ? walletUserId : null,
        walletDebitedAtCheckout: walletHoldDebited,
        walletHoldNonce: walletHoldDebited ? holdNonce : null,
        recipientAgreementId,
        productName: prodLabel,
        auraFeeRate: pricing.auraFeeRate,
        campaignName: pricing.activeCampaignName,
      },
    };

    const { error: insertErr } = await supabaseAdmin.from('spidi_transactions').insert(txRecord);
    if (insertErr) {
      await rollbackWalletHold();
      console.error(
        `[SPIDI Checkout] CRITICO: Sesión SPIDI ${sessionId} creada pero falló registro en DB:`,
        insertErr.message
      );
      return NextResponse.json(
        { error: 'No se pudo registrar el pago. Verifica la migración de spidi_transactions.' },
        { status: 500 }
      );
    }

    const reservationUpdate: Record<string, unknown> =
      phase === 'split_payment'
        ? {
            spidi_split_session_id: sessionId,
            spidi_split_status: 'created',
            spidi_status: 'created',
            store_payment_mode: splitMode,
            unlock_fee_usd: Number(((auraFeeUsd || 0) + walletAppliedUsd).toFixed(2)),
          }
        : phase === 'aura_fee'
        ? {
            spidi_aura_session_id: sessionId,
            spidi_status: 'created',
            unlock_fee_usd: Number(((auraFeeUsd || 0) + walletAppliedUsd).toFixed(2)),
          }
        : {
            spidi_store_session_id: sessionId,
            spidi_store_status: 'created',
            store_payment_mode: legacyStoreMode,
          };

    await supabaseAdmin.from('reservations').update(reservationUpdate).eq('id', reservation.id);

    return NextResponse.json({
      success: true,
      phase,
      sessionId,
      paymentUrl: sessionData.payment_url,
      paymentQr: sessionData.payment_qr,
      amountUsd: sessionData.amount_reference,
      storeAmountUsd,
      auraFeeUsd,
      walletAppliedUsd,
      remainingBalanceUsd,
      identifier: sessionData.identifier,
    });
  } catch (err: any) {
    console.error('[SPIDI Checkout Error]', err);
    return NextResponse.json(
      { error: err.message || 'Error interno al generar sesión de pago SPIDI.' },
      { status: 500 }
    );
  }
}
