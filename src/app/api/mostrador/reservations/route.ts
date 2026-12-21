import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, COOKIE_MOSTRADOR, verificarTokenSesion } from '@/lib/sessionToken';
import { releaseReservationHeldStock } from '@/lib/stockServer';
import { releaseSessionWalletHold } from '@/lib/spidiSettlement';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Permite leer el panel de Mostrador POS incluso si la tienda está SUSPENDED,
 * para que el cajero siempre pueda ver y entregar apartados SPIDI ya pagados.
 */
async function canReadMostradorReservations(req: NextRequest, storeId: string): Promise<boolean> {
  const masterToken = req.cookies.get(COOKIE_MASTER)?.value;
  const masterSession = verificarTokenSesion<{ role: string }>(masterToken);
  if (masterSession?.role === 'master') return true;

  const posToken = req.cookies.get(COOKIE_MOSTRADOR)?.value;
  const posSession = verificarTokenSesion<{ storeId?: string; store_id?: string }>(posToken);
  if (posSession && (posSession.storeId === storeId || posSession.store_id === storeId)) {
    return true;
  }

  try {
    const user = await getServerAuthUser(req);
    if (!user) return false;
    const [{ data: store }, { data: prof }] = await Promise.all([
      supabaseAdmin.from('stores').select('owner_id').eq('id', storeId).maybeSingle(),
      supabaseAdmin.from('profiles').select('role, is_blocked').eq('id', user.id).maybeSingle(),
    ]);
    if (prof?.is_blocked) return false;
    if (prof?.role === 'admin') return true;
    return Boolean(store?.owner_id && store.owner_id === user.id);
  } catch {
    return false;
  }
}

/**
 * Limpieza automática de solicitudes de Semáforo abandonadas (>10m) y selecciones
 * sin pagar vencidas (`STOCK_VERIFIED` / `ultimo_par` sin pago SPIDI ni modo 3h confirmado).
 */
async function sweepExpiredPendingTickets(rows: any[]): Promise<Set<string>> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const sweptIds = new Set<string>();

  for (const r of rows) {
    const st = String(r.status || '');
    const expMs = r.expires_at ? new Date(r.expires_at).getTime() : NaN;
    if (Number.isNaN(expMs) || expMs > nowMs) continue;

    const isPaid =
      r.spidi_split_status === 'paid' ||
      r.spidi_split_status === 'accredited' ||
      r.spidi_store_status === 'paid' ||
      r.spidi_store_status === 'accredited' ||
      r.aura_fee_status === 'paid';

    if (isPaid) continue;

    const isWaitingCheck =
      st === 'pending' || st === 'pendiente' || st === 'PENDING_STOCK_CHECK';
    const isUnchosenVerified =
      (st === 'STOCK_VERIFIED' || st === 'ultimo_par') &&
      r.current_step !== 'OPTION_A_TICKET' &&
      r.aura_fee_mode !== 'circulos';

    if (!isWaitingCheck && !isUnchosenVerified) continue;

    // Liberar sesiones SPIDI creadas sin pagar y holds de billetera
    const { data: openTx } = await supabaseAdmin
      .from('spidi_transactions')
      .select('session_id')
      .eq('reservation_id', r.id)
      .eq('status', 'created');

    if (openTx && openTx.length > 0) {
      await supabaseAdmin
        .from('spidi_transactions')
        .update({ status: 'expired', updated_at: nowIso })
        .eq('reservation_id', r.id)
        .eq('status', 'created');
      for (const tx of openTx) {
        await releaseSessionWalletHold(tx.session_id, 'expired');
      }
    }

    const { error: updErr } = await supabaseAdmin
      .from('reservations')
      .update({ status: 'cancelled', updated_at: nowIso })
      .eq('id', r.id)
      .eq('status', st);

    if (!updErr) {
      await releaseReservationHeldStock(r);
      sweptIds.add(r.id);
    }
  }

  return sweptIds;
}

export async function GET(req: NextRequest) {
  try {
    const storeId = req.nextUrl.searchParams.get('storeId')?.trim() || '';
    const pin = req.nextUrl.searchParams.get('pin')?.trim().toUpperCase() || '';

    if (!UUID_RE.test(storeId)) {
      return NextResponse.json({ error: 'storeId inválido.' }, { status: 400 });
    }

    const authorized = await canReadMostradorReservations(req, storeId);
    if (!authorized) {
      return NextResponse.json({ error: 'Sesión de mostrador requerida.' }, { status: 401 });
    }

    let query = supabaseAdmin
      .from('reservations')
      .select('*, products(name, image_url, category_archetype)')
      .eq('store_id', storeId)
      .order('created_at', { ascending: false });

    if (pin) {
      query = query.eq('pin_code', pin).limit(5);
    } else {
      query = query.limit(60);
    }

    const { data, error } = await query;
    let rows: any[] = data || [];

    if (error) {
      let fb = supabaseAdmin
        .from('reservations')
        .select('*')
        .eq('store_id', storeId)
        .order('created_at', { ascending: false });
      fb = pin ? fb.eq('pin_code', pin).limit(5) : fb.limit(60);
      const fbRes = await fb;
      if (fbRes.error) {
        return NextResponse.json({ error: fbRes.error.message }, { status: 500 });
      }
      rows = fbRes.data || [];
    }

    if (!pin && rows.length > 0) {
      const swept = await sweepExpiredPendingTickets(rows);
      if (swept.size > 0) {
        rows = rows.map((r) => (swept.has(r.id) ? { ...r, status: 'cancelled' } : r));
      }
    }

    return NextResponse.json(
      { reservations: rows },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error consultando reservas de mostrador.' },
      { status: 500 }
    );
  }
}
