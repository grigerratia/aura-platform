import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';

const CASHEA_BADGE = 'Acepta Cashea';

function isMasterAuthorized(req: NextRequest): boolean {
  const token = req.cookies.get(COOKIE_MASTER)?.value;
  const sesion = verificarTokenSesion<{ role: string }>(token);
  return Boolean(sesion && sesion.role === 'master');
}

export async function GET(req: NextRequest) {
  try {
    if (!isMasterAuthorized(req)) {
      return NextResponse.json({ error: 'Sesión Master no autorizada.' }, { status: 401 });
    }

    const { data, error } = await supabaseAdmin
      .from('store_change_requests')
      .select('*, stores(id, name, slug, city, zone, address, owner_whatsapp, badges)')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ requests: data || [] });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error cargando solicitudes.' },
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

    // 1. Verificar, devolver a borrador o pausar una tienda
    if (body?.action === 'set_store_verification') {
      const storeId = String(body?.storeId || '').trim();
      const target = String(body?.status || '').toUpperCase();

      if (!storeId || !['VERIFIED', 'DRAFT_UNVERIFIED', 'SUSPENDED'].includes(target)) {
        return NextResponse.json({ error: 'Tienda o estado inválido.' }, { status: 400 });
      }

      const isVerified = target === 'VERIFIED';
      const { error: updErr } = await supabaseAdmin
        .from('stores')
        .update({
          is_verified: isVerified,
          verification_status: target,
        })
        .eq('id', storeId);

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 500 });
      }

      try {
        revalidatePath('/');
      } catch {}

      return NextResponse.json({
        success: true,
        is_verified: isVerified,
        verification_status: target,
      });
    }

    // 2. Control directo de Cashea desde el directorio de tiendas en Master
    if (body?.action === 'toggle_cashea_direct') {
      const storeId = String(body?.storeId || '').trim();
      const enable = Boolean(body?.enable);
      if (!storeId) {
        return NextResponse.json({ error: 'Falta storeId.' }, { status: 400 });
      }

      const { data: storeRow, error: fetchErr } = await supabaseAdmin
        .from('stores')
        .select('id, badges')
        .eq('id', storeId)
        .single();

      if (fetchErr || !storeRow) {
        return NextResponse.json({ error: 'Tienda no encontrada.' }, { status: 404 });
      }

      const currentBadges = Array.isArray(storeRow.badges) ? storeRow.badges : [];
      const cleaned = currentBadges.filter(
        (b: unknown) => !String(b).toLowerCase().includes('cashea')
      );
      const nextBadges = enable ? [...cleaned, CASHEA_BADGE] : cleaned;

      const { error: updErr } = await supabaseAdmin
        .from('stores')
        .update({ badges: nextBadges })
        .eq('id', storeId);

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 500 });
      }

      try {
        revalidatePath('/');
      } catch {}

      return NextResponse.json({ success: true, badges: nextBadges });
    }

    // 3. Aprobar o rechazar solicitud enviada por un comercio (Cashea, ubicación o WhatsApp)
    const requestId = String(body?.requestId || '').trim();
    const decision = String(body?.decision || '');
    const adminNote = String(body?.admin_note || '').trim().slice(0, 260);

    if (!requestId || !['approve', 'reject'].includes(decision)) {
      return NextResponse.json({ error: 'Solicitud o decisión inválida.' }, { status: 400 });
    }

    const { data: reqRow, error: reqErr } = await supabaseAdmin
      .from('store_change_requests')
      .select('*')
      .eq('id', requestId)
      .single();

    if (reqErr || !reqRow) {
      return NextResponse.json({ error: 'Solicitud no encontrada.' }, { status: 404 });
    }

    if (reqRow.status !== 'pending') {
      return NextResponse.json({ error: 'Esta solicitud ya fue revisada.' }, { status: 409 });
    }

    if (decision === 'approve') {
      const { data: storeRow, error: storeErr } = await supabaseAdmin
        .from('stores')
        .select('*')
        .eq('id', reqRow.store_id)
        .single();

      if (storeErr || !storeRow) {
        return NextResponse.json({ error: 'Tienda asociada no encontrada.' }, { status: 404 });
      }

      const payload = (reqRow.payload || {}) as Record<string, any>;
      const updates: Record<string, any> = {};

      if (reqRow.request_type === 'cashea') {
        const currentBadges = Array.isArray(storeRow.badges) ? storeRow.badges : [];
        const cleaned = currentBadges.filter(
          (b: unknown) => !String(b).toLowerCase().includes('cashea')
        );
        updates.badges = [...cleaned, CASHEA_BADGE];
      } else if (reqRow.request_type === 'whatsapp') {
        const cleanPhone = String(payload.owner_whatsapp || '').replace(/\D/g, '');
        if (!cleanPhone) {
          return NextResponse.json({ error: 'Número de WhatsApp inválido en solicitud.' }, { status: 400 });
        }
        updates.owner_whatsapp = cleanPhone;
      } else if (reqRow.request_type === 'location') {
        if (payload.city) updates.city = String(payload.city).trim();
        if (payload.zone) updates.zone = String(payload.zone).trim();
        if (payload.address) updates.address = String(payload.address).trim();
        if (typeof payload.latitude === 'number' && Number.isFinite(payload.latitude)) {
          updates.latitude = payload.latitude;
        }
        if (typeof payload.longitude === 'number' && Number.isFinite(payload.longitude)) {
          updates.longitude = payload.longitude;
        }
      }

      if (Object.keys(updates).length > 0) {
        const { error: applyErr } = await supabaseAdmin
          .from('stores')
          .update(updates)
          .eq('id', reqRow.store_id);

        if (applyErr) {
          return NextResponse.json({ error: applyErr.message }, { status: 500 });
        }
      }
    }

    const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
    const { error: markErr } = await supabaseAdmin
      .from('store_change_requests')
      .update({
        status: nextStatus,
        admin_note: adminNote || null,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', requestId);

    if (markErr) {
      return NextResponse.json({ error: markErr.message }, { status: 500 });
    }

    try {
      revalidatePath('/');
    } catch {}

    return NextResponse.json({ success: true, status: nextStatus });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error procesando solicitud.' },
      { status: 500 }
    );
  }
}
