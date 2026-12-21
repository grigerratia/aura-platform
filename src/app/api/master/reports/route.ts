import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';

const VALID_STATUSES = new Set(['OPEN', 'REVIEWED', 'RESOLVED', 'DISMISSED']);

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
      .from('content_reports')
      .select('*, stores(id, name, slug, city, zone, verification_status)')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      const msg = String(error.message || '');
      if (msg.includes('content_reports') && (msg.includes('does not exist') || msg.includes('schema cache'))) {
        return NextResponse.json({ reports: [], needsMigration: true });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ reports: data || [], needsMigration: false });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error cargando reportes.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    if (!isMasterAuthorized(req)) {
      return NextResponse.json({ error: 'Sesión Master no autorizada.' }, { status: 401 });
    }

    const body = await req.json();
    const reportId = String(body?.reportId || '').trim();
    const status = String(body?.status || '').toUpperCase();
    const adminNotes =
      body?.adminNotes !== undefined ? String(body.adminNotes || '').trim().slice(0, 500) : undefined;
    const suspendStore = Boolean(body?.suspendStore);
    const storeId = String(body?.storeId || '').trim();

    if (!reportId || !VALID_STATUSES.has(status)) {
      return NextResponse.json({ error: 'Reporte o estado inválido.' }, { status: 400 });
    }

    const updatePayload: Record<string, unknown> = {
      status,
      resolved_at: status === 'RESOLVED' || status === 'DISMISSED' ? new Date().toISOString() : null,
    };
    if (adminNotes !== undefined) {
      updatePayload.admin_notes = adminNotes || null;
    }

    const { error } = await supabaseAdmin
      .from('content_reports')
      .update(updatePayload)
      .eq('id', reportId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (suspendStore && storeId) {
      await supabaseAdmin
        .from('stores')
        .update({ verification_status: 'SUSPENDED' })
        .eq('id', storeId);
      try {
        revalidatePath('/');
      } catch {}
    }

    return NextResponse.json({ success: true, status, storeSuspended: Boolean(suspendStore && storeId) });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error actualizando reporte.' },
      { status: 500 }
    );
  }
}
