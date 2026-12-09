import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';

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
  'rejected',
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
        .limit(180),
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
        .limit(200);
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
    for (const tx of spidiTxList) {
      if (tx.reservation_id && !spidiByResId.has(tx.reservation_id)) {
        spidiByResId.set(tx.reservation_id, tx);
      }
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

      const isPaid =
        PAID_SPIDI_STATUSES.has(spidiSplit) ||
        PAID_SPIDI_STATUSES.has(spidiStore) ||
        (auraFeeUsd > 0 && PAID_SPIDI_STATUSES.has(String(r.aura_fee_status || '').toLowerCase()));

      const bankRef =
        spidiTx?.bank_reference ||
        spidiTx?.crypto_order_id ||
        r.spidi_bank_reference ||
        r.aura_fee_reference ||
        r.payment_reference ||
        null;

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

      const { error } = await supabaseAdmin
        .from('reservations')
        .update({ status: 'cancelled' })
        .eq('id', reservationId);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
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

      const { data: profile, error: profErr } = await supabaseAdmin
        .from('profiles')
        .select('id, wallet_credit_usd')
        .eq('id', userId)
        .single();

      if (profErr || !profile) {
        return NextResponse.json({ error: 'Perfil de usuario no encontrado.' }, { status: 404 });
      }

      const nextBalance = Number((Number(profile.wallet_credit_usd || 0) + amountUsd).toFixed(2));
      const { error: updErr } = await supabaseAdmin
        .from('profiles')
        .update({ wallet_credit_usd: nextBalance })
        .eq('id', userId);

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 500 });
      }

      await supabaseAdmin.from('wallet_transactions').insert({
        user_id: userId,
        reservation_id: reservationId || null,
        amount_usd: Number(amountUsd.toFixed(2)),
        type: 'master_refund',
        description: `Reembolso Master: ${reason}`,
      });

      return NextResponse.json({ success: true, newBalance: nextBalance });
    }

    return NextResponse.json({ error: 'Acción no reconocida.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error procesando operación.' },
      { status: 500 }
    );
  }
}
