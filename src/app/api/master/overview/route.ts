import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';
import { getStoreStatusInfo } from '@/lib/storeStatus';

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

const PAID_SPIDI_STATUSES = new Set(['paid', 'accredited', 'approved']);

export async function GET(req: NextRequest) {
  try {
    if (!isMasterAuthorized(req)) {
      return NextResponse.json({ error: 'Sesión Master no autorizada.' }, { status: 401 });
    }

    const [storesRes, profilesRes, plansRes, reservationsRes] = await Promise.all([
      supabaseAdmin
        .from('stores')
        .select('*, aura_plans(price)')
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('aura_plans')
        .select('*')
        .eq('is_active', true)
        .order('price', { ascending: true }),
      supabaseAdmin
        .from('reservations')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(2000),
    ]);

    let pendingStoreRequestsCount = 0;
    try {
      const { count } = await supabaseAdmin
        .from('store_change_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      pendingStoreRequestsCount = count || 0;
    } catch {
      pendingStoreRequestsCount = 0;
    }

    const stores = storesRes.data || [];
    const profiles = profilesRes.data || [];
    const plans = plansRes.data || [];
    const reservations = reservationsRes.data || [];

    let verifiedStoresCount = 0;
    let pendingStoresCount = 0;
    let suspendedStoresCount = 0;
    let subscriptionRevenue = 0;

    const ownerStoreNameById = new Map<string, string>();

    for (const s of stores as Record<string, any>[]) {
      const st = getStoreStatusInfo(s);
      if (st.key === 'verified') {
        verifiedStoresCount += 1;
        const subStatus = String(s.subscription_status || 'ACTIVE').toUpperCase();
        if (subStatus === 'ACTIVE') {
          const planPrice =
            s.special_plan !== null && s.special_plan !== undefined && Number(s.special_plan) > 0
              ? Number(s.special_plan)
              : Number(s.aura_plans?.price || 0);
          subscriptionRevenue += planPrice;
        }
      } else if (st.key === 'suspended') {
        suspendedStoresCount += 1;
      } else {
        pendingStoresCount += 1;
      }

      if (s.owner_id && !ownerStoreNameById.has(s.owner_id)) {
        ownerStoreNameById.set(s.owner_id, s.name);
      }
    }

    let completedGMV = 0;
    let completedOrdersCount = 0;
    let realAuraFeesUSD = 0;
    let spidiPaidCount = 0;
    let free3hCount = 0;

    for (const r of reservations as Record<string, any>[]) {
      const price = Number(r.total_price ?? r.price_usd ?? 0);
      const status = String(r.status || '');
      const isCompleted = COMPLETED_STATUSES.has(status);

      if (isCompleted) {
        completedGMV += price;
        completedOrdersCount += 1;
      }

      const spidiSplit = String(r.spidi_split_status || r.spidi_status || '').toLowerCase();
      const spidiStore = String(r.spidi_store_status || '').toLowerCase();
      const feeStatus = String(r.aura_fee_status || '').toLowerCase();
      const explicitFee = Number(r.aura_fee_usd ?? r.unlock_fee_usd ?? 0);
      const isRefundedOrNoSale =
        status === 'ATTENDED_NO_SALE' ||
        feeStatus === 'refunded_to_wallet' ||
        spidiSplit === 'refunded';

      const isPaidThroughSpidi =
        !isRefundedOrNoSale &&
        (PAID_SPIDI_STATUSES.has(spidiSplit) ||
          PAID_SPIDI_STATUSES.has(spidiStore) ||
          (explicitFee > 0 && PAID_SPIDI_STATUSES.has(feeStatus)));

      if (isPaidThroughSpidi) {
        spidiPaidCount += 1;
        if (explicitFee > 0) {
          realAuraFeesUSD += explicitFee;
        }
      } else if (
        !r.spidi_session_id &&
        !String(r.payment_type || '').includes('apartado') &&
        r.aura_fee_mode !== 'circulos'
      ) {
        free3hCount += 1;
      }
    }

    let blockedUsersCount = 0;
    let merchantUsersCount = 0;
    const enrichedProfiles = (profiles as Record<string, any>[]).map((p) => {
      if (p.is_blocked) blockedUsersCount += 1;
      const ownedStoreName = ownerStoreNameById.get(p.id) || null;
      if (ownedStoreName || p.role === 'owner' || p.role === 'merchant') {
        merchantUsersCount += 1;
      }
      return {
        ...p,
        owned_store_name: ownedStoreName,
      };
    });

    return NextResponse.json({
      stats: {
        stores: stores.length,
        verifiedStores: verifiedStoresCount,
        pendingStores: pendingStoresCount,
        suspendedStores: suspendedStoresCount,
        pendingStoreRequests: pendingStoreRequestsCount,
        users: profiles.length,
        merchantUsers: merchantUsersCount,
        buyerUsers: Math.max(0, profiles.length - merchantUsersCount),
        blockedUsersCount,
        subscriptionRevenue: Number(subscriptionRevenue.toFixed(2)),
        realAuraFeesUSD: Number(realAuraFeesUSD.toFixed(2)),
        totalRevenueUSD: Number((subscriptionRevenue + realAuraFeesUSD).toFixed(2)),
        completedGMV: Number(completedGMV.toFixed(2)),
        completedOrdersCount,
        spidiPaidCount,
        free3hCount,
      },
      stores,
      profiles: enrichedProfiles,
      plans,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error cargando resumen de Master.' },
      { status: 500 }
    );
  }
}
