import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';
import { creditWalletAtomic } from '@/lib/walletServer';
import { releaseSessionWalletHold } from '@/lib/spidiSettlement';

function isMasterAuthorized(req: NextRequest): boolean {
  const token = req.cookies.get(COOKIE_MASTER)?.value;
  const sesion = verificarTokenSesion<{ role: string }>(token);
  return Boolean(sesion && sesion.role === 'master');
}

const COMPLETED_STATUSES = new Set([
  'completed',
  'COMPLETED_IN_STORE',
  'completada',
  'entregada',
]);

const CANCELLED_STATUSES = new Set([
  'cancelled',
  'canceled',
  'cancelada',
  'expired',
  'expirada',
  'no_show',
  'expired_no_show',
  'rejected',
  'attended_no_sale',
]);

const PAID_SPIDI_STATUSES = new Set(['paid', 'accredited', 'approved']);

export async function GET(req: NextRequest) {
  try {
    if (!isMasterAuthorized(req)) {
      return NextResponse.json({ error: 'Sesión Master no autorizada.' }, { status: 401 });
    }

    const [resQuery, storesQuery, productsQuery, profilesQuery] = await Promise.all([
      supabaseAdmin
        .from('reservations')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
      supabaseAdmin.from('stores').select('id, name, slug'),
      supabaseAdmin.from('products').select('id, name'),
      supabaseAdmin.from('profiles').select('id, full_name, phone, id_doc'),
    ]);

    let spidiTxList: Record<string, any>[] = [];
    try {
      const { data } = await supabaseAdmin
        .from('spidi_transactions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(600);
      spidiTxList = data || [];
    } catch {
      spidiTxList = [];
    }

    const storesById = new Map<string, Record<string, any>>();
    for (const s of storesQuery.data || []) storesById.set(s.id, s);

    const productsById = new Map<string, Record<string, any>>();
    for (const p of productsQuery.data || []) productsById.set(p.id, p);

    const profilesById = new Map<string, Record<string, any>>();
    for (const u of profilesQuery.data || []) profilesById.set(u.id, u);

    const spidiByResId = new Map<string, Record<string, any>>();
    const spidiAlertsByResId = new Map<
      string,
      { accreditationFailed: boolean; accreditationError: string | null; supersededIncident: boolean }
    >();
    for (const tx of spidiTxList) {
      if (!tx.reservation_id) continue;
      if (!spidiByResId.has(tx.reservation_id)) {
        spidiByResId.set(tx.reservation_id, tx);
      }
      const prev = spidiAlertsByResId.get(tx.reservation_id) || {
        accreditationFailed: false,
        accreditationError: null,
        supersededIncident: false,
      };
      if (String(tx.recipient_accreditation_status || '').toLowerCase() === 'failed') {
        prev.accreditationFailed = true;
        prev.accreditationError = tx.recipient_accreditation_error || prev.accreditationError;
      }
      if (
        tx.metadata &&
        typeof tx.metadata === 'object' &&
        (tx.metadata.superseded_payment_incident || tx.metadata.superseded_paid_incident)
      ) {
        prev.supersededIncident = true;
      }
      spidiAlertsByResId.set(tx.reservation_id, prev);
    }

    const operations = (resQuery.data || []).map((r: Record<string, any>) => {
      const store = r.store_id ? storesById.get(r.store_id) : null;
      const product = r.product_id ? productsById.get(r.product_id) : null;
      const profile = r.user_id ? profilesById.get(r.user_id) : null;
      const spidiTx = spidiByResId.get(r.id) || null;

      const rawStatus = String(r.status || 'pending');
      const statusGroup: 'completed' | 'cancelled' | 'active' = COMPLETED_STATUSES.has(rawStatus)
        ? 'completed'
        : CANCELLED_STATUSES.has(rawStatus.toLowerCase())
        ? 'cancelled'
        : 'active';

      const spidiSplit = String(
        spidiTx?.status || r.spidi_split_status || r.spidi_status || ''
      ).toLowerCase();
      const spidiStore = String(r.spidi_store_status || '').toLowerCase();
      const hasSpidi = Boolean(
        spidiTx ||
          r.spidi_session_id ||
          PAID_SPIDI_STATUSES.has(spidiSplit) ||
          PAID_SPIDI_STATUSES.has(spidiStore) ||
          String(r.payment_type || '').includes('apartado') ||
          String(r.payment_type || '').includes('full')
      );

      const isCirculo =
        r.aura_fee_mode === 'circulos' || String(r.payment_type || '').includes('circulo');

      const channel: 'spidi' | 'circulo' | 'free_3h' = isCirculo
        ? 'circulo'
        : hasSpidi
        ? 'spidi'
        : 'free_3h';

      const totalUsd = Number(r.total_price ?? r.price_usd ?? 0);
      const spidiPaidUsd = Number(
        spidiTx?.amount_usd ?? r.spidi_paid_usd ?? r.initial_deposit ?? 0
      );
      const auraFeeUsd =
        channel === 'free_3h'
          ? 0
          : Number(r.aura_fee_usd ?? r.unlock_fee_usd ?? 0);

      const isRefunded =
        rawStatus === 'ATTENDED_NO_SALE' ||
        String(r.aura_fee_status || '').toLowerCase() === 'refunded_to_wallet' ||
        String(r.spidi_split_status || '').toLowerCase() === 'refunded';

      const isPaid =
        !isRefunded &&
        (PAID_SPIDI_STATUSES.has(spidiSplit) ||
          PAID_SPIDI_STATUSES.has(spidiStore) ||
          (auraFeeUsd > 0 && PAID_SPIDI_STATUSES.has(String(r.aura_fee_status || '').toLowerCase())));

      const bankRef =
        spidiTx?.bank_reference_id ||
        spidiTx?.bank_reference ||
        spidiTx?.crypto_order_id ||
        r.spidi_bank_reference ||
        r.aura_fee_reference ||
        r.payment_reference ||
        null;

      const alerts = spidiAlertsByResId.get(r.id);

      return {
        id: r.id,
        pin: r.pin_code || r.pin || String(r.id).slice(0, 6).toUpperCase(),
        channel,
        paymentType: r.payment_type || (channel === 'free_3h' ? 'retiro_3h' : 'spidi'),
        productName: product?.name || r.product_name || 'Producto sin título',
        storeName: store?.name || r.store_name || 'Tienda sin asignar',
        userId: r.user_id || null,
        customerName: profile?.full_name || r.customer_name || 'Comprador',
        customerPhone: profile?.phone || r.customer_phone || null,
        totalUsd: Number(totalUsd.toFixed(2)),
        spidiPaidUsd: Number(spidiPaidUsd.toFixed(2)),
        auraFeeUsd: Number(auraFeeUsd.toFixed(2)),
        isPaid,
        isRefunded,
        accreditationFailed: Boolean(alerts?.accreditationFailed),
        accreditationError: alerts?.accreditationError || null,
        supersededIncident: Boolean(alerts?.supersededIncident),
        spidiStatus: spidiSplit || (hasSpidi ? 'pending' : 'none'),
        paymentMethod: spidiTx?.payment_method || null,
        bankRef,
        rawStatus,
        statusGroup,
        createdAt: r.created_at,
      };
    });

    return NextResponse.json({ operations });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error cargando operaciones.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!isMasterAuthorized(req)) {
      return NextResponse.json({ error: 'Sesión Master no autorizada.' }, { status: 401 });
    }

    const body = await req.json();
    const action = String(body?.action || '');

    if (action === 'cancel_reservation') {
      const reservationId = String(body?.reservationId || '').trim();
      if (!reservationId) {
        return NextResponse.json({ error: 'Falta reservationId.' }, { status: 400 });
      }

      const { data: resRow, error: fetchErr } = await supabaseAdmin
        .from('reservations')
        .select('*')
        .eq('id', reservationId)
        .maybeSingle();

      if (fetchErr || !resRow) {
        return NextResponse.json({ error: 'Reserva no encontrada.' }, { status: 404 });
      }

      if (COMPLETED_STATUSES.has(String(resRow.status || ''))) {
        return NextResponse.json(
          { error: 'No se puede cancelar una operación ya entregada/completada.' },
          { status: 409 }
        );
      }

      const nowIso = new Date().toISOString();

      // 1. Liberar cualquier retención de billetera en sesiones SPIDI pendientes
      const { data: openTxs } = await supabaseAdmin
        .from('spidi_transactions')
        .select('session_id')
        .eq('reservation_id', reservationId)
        .eq('status', 'created');

      for (const tx of openTxs || []) {
        if (tx.session_id) {
          await supabaseAdmin
            .from('spidi_transactions')
            .update({ status: 'expired', updated_at: nowIso })
            .eq('session_id', tx.session_id)
            .eq('status', 'created');
          await releaseSessionWalletHold(tx.session_id, 'cancelled').catch(() => {});
        }
      }

      const { error } = await supabaseAdmin
        .from('reservations')
        .update({ status: 'cancelled', updated_at: nowIso })
        .eq('id', reservationId);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      // 2. Restaurar stock en store_products si la reserva tenía stock apartado o ultimo_par
      const { releaseReservationHeldStock } = await import('@/lib/stockServer');
      await releaseReservationHeldStock(resRow);

      // 3. Si pertenecía a un Círculo, cancelar participación del miembro
      if (resRow.aura_fee_mode === 'circulos') {
        await supabaseAdmin
          .from('circulo_members')
          .update({ status: 'CANCELLED', updated_at: nowIso })
          .eq('reservation_id', reservationId);
      }

      return NextResponse.json({ success: true });
    }

    if (action === 'refund_to_wallet') {
      const reservationId = String(body?.reservationId || '').trim();
      const userId = String(body?.userId || '').trim();
      const amountUsd = Number(body?.amountUsd || 0);
      const reason = String(body?.reason || '').trim().slice(0, 220);

      if (!userId || !Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 1000) {
        return NextResponse.json({ error: 'Usuario o monto de reembolso inválido.' }, { status: 400 });
      }
      if (!reason) {
        return NextResponse.json({ error: 'Indica el motivo del reembolso.' }, { status: 400 });
      }

      if (reservationId) {
        const { data: targetRes } = await supabaseAdmin
          .from('reservations')
          .select('id, aura_fee_status')
          .eq('id', reservationId)
          .maybeSingle();

        if (String(targetRes?.aura_fee_status || '').toLowerCase() === 'refunded_to_wallet') {
          return NextResponse.json(
            { error: 'Esta operación ya tiene un reembolso acreditado a Billetera Aura.' },
            { status: 409 }
          );
        }
      }

      const creditRes = await creditWalletAtomic({
        userId,
        reservationId: reservationId || null,
        amountUsd: Number(amountUsd.toFixed(2)),
        type: 'master_refund',
        description: `Reembolso Master: ${reason}`,
        refTag: reservationId ? `master_refund_${reservationId}` : undefined,
      });

      if (!creditRes.ok) {
        return NextResponse.json(
          { error: creditRes.error || 'No se pudo abonar el reembolso a la billetera.' },
          { status: creditRes.error === 'Perfil no encontrado' ? 404 : 500 }
        );
      }

      if (!creditRes.applied) {
        return NextResponse.json(
          { error: 'Este reembolso ya fue procesado anteriormente.' },
          { status: 409 }
        );
      }

      if (reservationId) {
        await supabaseAdmin
          .from('reservations')
          .update({ aura_fee_status: 'refunded_to_wallet' })
          .eq('id', reservationId);
      }

      return NextResponse.json({ success: true, newBalance: creditRes.newBalance });
    }

    return NextResponse.json({ error: 'Acción no reconocida.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error procesando operación.' },
      { status: 500 }
    );
  }
}
