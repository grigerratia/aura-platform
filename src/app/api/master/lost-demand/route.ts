import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';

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

    const { data: lostData, error: lostErr } = await supabaseAdmin
      .from('lost_demand_logs')
      .select('*, stores(name)')
      .order('created_at', { ascending: false })
      .limit(500);

    if (!lostErr && lostData && lostData.length > 0) {
      const logs = lostData.map((l: Record<string, any>) => ({
        id: l.id,
        store_id: l.store_id,
        store_name: l.stores?.name || l.store_name || 'Tienda Afiliada',
        product_id: l.product_id,
        product_name: l.product_name,
        category: l.category || 'Explorar',
        selected_variant: l.selected_variant || null,
        customer_phone: l.customer_phone || null,
        reason: l.reason || 'OUT_OF_STOCK',
        created_at: l.created_at,
      }));
      return NextResponse.json({ logs });
    }

    // Fallback seguro usando supabaseAdmin si lost_demand_logs aún está vacío
    const { data: resData } = await supabaseAdmin
      .from('reservations')
      .select('id, store_id, product_id, product_name, selected_size, customer_phone, status, created_at, stores(name)')
      .or('store_stock_status.eq.agotado,status.in.(rechazada,sin_stock)')
      .order('created_at', { ascending: false })
      .limit(300);

    const fallbackLogs = (resData || []).map((r: Record<string, any>) => ({
      id: r.id,
      store_id: r.store_id,
      store_name: r.stores?.name || 'Tienda Afiliada',
      product_id: r.product_id,
      product_name: r.product_name,
      category: 'Explorar',
      selected_variant: r.selected_size || null,
      customer_phone: r.customer_phone || null,
      reason: 'OUT_OF_STOCK (Botón Rojo)',
      created_at: r.created_at,
    }));

    return NextResponse.json({ logs: fallbackLogs });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error consultando demanda perdida.' },
      { status: 500 }
    );
  }
}
