import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  buildSpidiIdentifier,
  computeManadaAuraFeeUsd,
  computePhaseAmountUsd,
  computeSplitBreakdownUsd,
  createSpidiButtonSession,
  getSpidiConfig,
  isSpidiPhase,
  type SpidiPhase,
  type SpidiSplitConfig,
  type SplitPaymentMode,
  type StorePaymentMode,
} from '@/lib/spidi';
import { isPaidStatus } from '@/lib/spidiSettlement';
import { getServerEffectivePricing } from '@/lib/pricingServer';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { reservationId, productName } = body;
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
    if (!cleanPin) {
      return NextResponse.json({ error: 'Se requiere el PIN de la reserva.' }, { status: 400 });
    }

    const reservationQuery = supabaseAdmin.from('reservations').select('*');
    const { data: reservation } =
      reservationId && UUID_RE.test(String(reservationId))
        ? await reservationQuery.eq('id', reservationId).maybeSingle()
        : await reservationQuery
            .eq('pin_code', cleanPin)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

    if (!reservation) {
      return NextResponse.json(
        { error: 'No se encontró la reserva asociada al pago.' },
        { status: 404 }
      );
    }

    const priceUsd = Number(reservation.total_price || reservation.price_usd);
    if (!priceUsd || isNaN(priceUsd) || priceUsd <= 0) {
      return NextResponse.json(
        { error: 'La reserva no tiene un precio válido.' },
        { status: 400 }
      );
    }

    const isManada = reservation.aura_fee_mode === 'manadas';
    if (isManada && phase !== 'aura_fee') {
      return NextResponse.json(
        { error: 'En Manadas el pago mayorista se realiza directo en la tienda.' },
        { status: 400 }
      );
    }

    const pricing = await getServerEffectivePricing();
    let amountUsd = 0;
    let storeAmountUsd: number | null = null;
    let auraFeeUsd: number | null = null;
    let remainingBalanceUsd: number | null = null;
    let recipientAgreementId: string | null = null;
    let splitConfig: SpidiSplitConfig | undefined;

    if (phase === 'split_payment') {
      // Verificar que no exista ya un pago completado para esta reserva
      if (
        isPaidStatus(reservation.spidi_split_status) ||
        isPaidStatus(reservation.spidi_store_status)
      ) {
        return NextResponse.json(
          { error: 'Esta reserva ya fue pagada y confirmada.' },
          { status: 409 }
        );
      }

      if (!reservation.store_id) {
        return NextResponse.json(
          { error: 'La reserva no tiene una tienda asociada.' },
          { status: 400 }
        );
      }

      const { data: store } = await supabaseAdmin
        .from('stores')
        .select('id, name, spidi_recipient_agreement_id')
        .eq('id', reservation.store_id)
        .maybeSingle();

      if (!store?.spidi_recipient_agreement_id) {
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
      amountUsd = breakdown.totalUsd;
      storeAmountUsd = breakdown.storeAmountUsd;
      auraFeeUsd = breakdown.auraFeeUsd;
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
            observations: `${splitMode === 'full_100' ? 'Pago total' : 'Apartado 7d'} PIN #${cleanPin} - ${labelProd}`.slice(0, 500),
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
        const { data: auraByPin } = await supabaseAdmin
          .from('spidi_transactions')
          .select('status')
          .eq('reservation_pin', cleanPin)
          .eq('phase', 'aura_fee')
          .in('status', ['paid', 'accredited'])
          .limit(1)
          .maybeSingle();
        auraPaid = Boolean(auraByPin);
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
      amountUsd = computePhaseAmountUsd(priceUsd, phase, legacyStoreMode);
    } else {
      if (reservation.aura_fee_status === 'paid') {
        return NextResponse.json(
          { error: 'El desbloqueo de Aura ya fue pagado.' },
          { status: 409 }
        );
      }
      amountUsd = isManada
        ? Number(reservation.unlock_fee_usd) > 0
          ? Number(reservation.unlock_fee_usd)
          : computeManadaAuraFeeUsd(priceUsd, pricing)
        : computePhaseAmountUsd(priceUsd, 'aura_fee', legacyStoreMode);
    }

    const identifier = buildSpidiIdentifier(cleanPin, phase);
    const prodLabel = String(productName || reservation.product_name || 'Reserva');
    const description =
      phase === 'split_payment'
        ? `${splitMode === 'full_100' ? 'Compra total' : 'Apartado 7 días'} Aura: ${prodLabel}`.slice(0, 120)
        : phase === 'aura_fee'
        ? `${isManada ? 'Desbloqueo Manada 3%' : 'Desbloqueo Aura'}: ${prodLabel}`.slice(0, 100)
        : `Apartado en tienda: ${prodLabel}`.slice(0, 100);

    const config = getSpidiConfig();
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/+$/, '');

    await supabaseAdmin
      .from('spidi_transactions')
      .update({ status: 'superseded', updated_at: new Date().toISOString() })
      .eq('reservation_pin', cleanPin)
      .eq('phase', phase)
      .eq('status', 'created');

    let sessionData;
    try {
      const spidiRes = await createSpidiButtonSession({
        amountUsd,
        identifier,
        description,
        phase,
        durationMinutes: 20,
        successUrl: `${baseUrl}/pago-exitoso?phase=${phase}&pin=${encodeURIComponent(cleanPin)}`,
        failureUrl: `${baseUrl}/pago-fallido?phase=${phase}&pin=${encodeURIComponent(cleanPin)}`,
        webhookUrl: `${baseUrl}/api/spidi/webhook`,
        split: splitConfig,
      });
      sessionData = spidiRes.data;
    } catch (spidiErr: any) {
      console.error('[SPIDI Checkout] Error al crear sesión SPIDI:', spidiErr?.message || spidiErr);
      return NextResponse.json(
        { error: 'La pasarela de pagos no está disponible en este momento. Intenta de nuevo.' },
        { status: 502 }
      );
    }

    const sessionId = sessionData.session_id;

    const txRecord: Record<string, unknown> = {
      session_id: sessionId,
      reservation_id: UUID_RE.test(String(reservation.id)) ? reservation.id : null,
      reservation_pin: cleanPin,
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
        recipientAgreementId,
        productName: prodLabel,
        auraFeeRate: pricing.auraFeeRate,
        campaignName: pricing.activeCampaignName,
      },
    };

    const { error: insertErr } = await supabaseAdmin.from('spidi_transactions').insert(txRecord);
    if (insertErr) {
      console.error('[SPIDI Checkout] No se pudo registrar la sesión:', insertErr.message);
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
            unlock_fee_usd: auraFeeUsd,
          }
        : phase === 'aura_fee'
        ? { spidi_aura_session_id: sessionId, spidi_status: 'created' }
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
