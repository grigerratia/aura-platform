import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';
import {
  awardAuraPointsAtomic,
  creditWalletAtomic,
  debitWalletAtomic,
} from '@/lib/walletServer';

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

export async function GET(req: NextRequest) {
  try {
    if (!isMasterAuthorized(req)) {
      return NextResponse.json({ error: 'Sesión Master no autorizada.' }, { status: 401 });
    }

    const [profilesRes, storesRes, reservationsRes] = await Promise.all([
      supabaseAdmin
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false }),
      supabaseAdmin.from('stores').select('id, name, owner_id'),
      supabaseAdmin.from('reservations').select('user_id, status'),
    ]);

    if (profilesRes.error) {
      return NextResponse.json({ error: profilesRes.error.message }, { status: 500 });
    }

    const storesByOwner = new Map<string, string[]>();
    for (const s of storesRes.data || []) {
      if (!s.owner_id) continue;
      const list = storesByOwner.get(s.owner_id) || [];
      list.push(s.name);
      storesByOwner.set(s.owner_id, list);
    }

    const statsByUser = new Map<
      string,
      { total: number; completed: number; noShows: number }
    >();
    for (const r of reservationsRes.data || []) {
      if (!r.user_id) continue;
      const cur = statsByUser.get(r.user_id) || { total: 0, completed: 0, noShows: 0 };
      cur.total += 1;
      const st = String(r.status || '');
      const stLower = st.toLowerCase();
      if (COMPLETED_STATUSES.has(st)) cur.completed += 1;
      if (stLower === 'no_show' || stLower === 'expired_no_show') cur.noShows += 1;
      statsByUser.set(r.user_id, cur);
    }

    const users = (profilesRes.data || []).map((u: Record<string, any>) => {
      const ownedStores = storesByOwner.get(u.id) || [];
      const activity = statsByUser.get(u.id) || { total: 0, completed: 0, noShows: 0 };
      const isMerchant = ownedStores.length > 0 || u.role === 'owner' || u.role === 'merchant';

      return {
        id: u.id,
        full_name: u.full_name || 'Sin nombre',
        id_doc: u.id_doc || null,
        phone: u.phone || null,
        role: isMerchant ? 'merchant' : 'buyer',
        owned_stores: ownedStores,
        trust_score: Number(u.trust_score || 0),
        wallet_credit_usd: Number(u.wallet_credit_usd || 0),
        is_blocked: Boolean(u.is_blocked),
        block_reason: u.block_reason || null,
        blocked_at: u.blocked_at || null,
        created_at: u.created_at || null,
        total_orders: activity.total,
        completed_orders: activity.completed,
        no_show_count: Math.max(Number(u.no_show_count_30d || 0), activity.noShows),
      };
    });

    return NextResponse.json({ users });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error cargando usuarios.' },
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
    const userId = String(body?.userId || '').trim();

    if (!userId) {
      return NextResponse.json({ error: 'Falta userId.' }, { status: 400 });
    }

    if (action === 'set_block') {
      const block = Boolean(body?.block);
      const reason = String(body?.reason || '').trim().slice(0, 260);
      if (block && !reason) {
        return NextResponse.json({ error: 'Indica el motivo de suspensión.' }, { status: 400 });
      }

      const { error } = await supabaseAdmin
        .from('profiles')
        .update({
          is_blocked: block,
          block_reason: block ? reason : null,
          blocked_at: block ? new Date().toISOString() : null,
        })
        .eq('id', userId);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, is_blocked: block });
    }

    if (action === 'adjust_wallet') {
      const deltaUsd = Number(body?.deltaUsd || 0);
      const reason = String(body?.reason || '').trim().slice(0, 220);

      if (!Number.isFinite(deltaUsd) || deltaUsd === 0 || Math.abs(deltaUsd) > 1000) {
        return NextResponse.json({ error: 'Monto inválido.' }, { status: 400 });
      }
      if (!reason) {
        return NextResponse.json({ error: 'Indica el motivo del ajuste.' }, { status: 400 });
      }

      if (deltaUsd > 0) {
        const res = await creditWalletAtomic({
          userId,
          amountUsd: Number(deltaUsd.toFixed(2)),
          type: 'master_credit',
          description: `Soporte Aura: ${reason}`,
        });
        if (!res.ok) {
          return NextResponse.json(
            { error: res.error || 'No se pudo acreditar el saldo.' },
            { status: res.error === 'Perfil no encontrado' ? 404 : 500 }
          );
        }
        return NextResponse.json({ success: true, wallet_credit_usd: res.newBalance });
      }

      // Débito: acotar al saldo disponible para que el movimiento registrado coincida con lo debitado
      const { data: prof, error: profErr } = await supabaseAdmin
        .from('profiles')
        .select('id, wallet_credit_usd')
        .eq('id', userId)
        .single();

      if (profErr || !prof) {
        return NextResponse.json({ error: 'Usuario no encontrado.' }, { status: 404 });
      }

      const available = Number(Number(prof.wallet_credit_usd || 0).toFixed(2));
      const realDebit = Number(Math.min(available, Math.abs(deltaUsd)).toFixed(2));
      if (realDebit <= 0) {
        return NextResponse.json(
          { error: 'El usuario no tiene saldo disponible para debitar.' },
          { status: 400 }
        );
      }

      const res = await debitWalletAtomic({
        userId,
        amountUsd: realDebit,
        type: 'master_debit',
        description: `Soporte Aura: ${reason}`,
      });

      if (!res.ok) {
        return NextResponse.json(
          { error: res.error || 'No se pudo debitar la billetera.' },
          { status: 409 }
        );
      }

      return NextResponse.json({ success: true, wallet_credit_usd: res.newBalance });
    }

    if (action === 'adjust_points') {
      const deltaPoints = Math.trunc(Number(body?.deltaPoints || 0));
      const reason = String(body?.reason || '').trim().slice(0, 220);

      if (!Number.isFinite(deltaPoints) || deltaPoints === 0 || Math.abs(deltaPoints) > 1000) {
        return NextResponse.json({ error: 'Cantidad de puntos inválida.' }, { status: 400 });
      }
      if (!reason) {
        return NextResponse.json({ error: 'Indica el motivo del ajuste.' }, { status: 400 });
      }

      const ptRes = await awardAuraPointsAtomic({
        userId,
        eventType: 'master_adjustment',
        delta: deltaPoints,
        description: `Soporte Aura: ${reason}`,
        referenceKey: `master-pts-${userId}-${Date.now()}`,
      });

      return NextResponse.json({ success: true, trust_score: ptRes.newPoints });
    }

    return NextResponse.json({ error: 'Acción no reconocida.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error procesando ajuste de usuario.' },
      { status: 500 }
    );
  }
}
