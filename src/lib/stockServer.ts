import { supabaseAdmin } from '@/lib/supabaseAdmin';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMissingRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

/**
 * Descuenta / aparta unidades en `store_products` de forma atómica.
 * Usa RPC `reserve_store_product_stock` si Fase 3 SQL está instalada, o CAS optimista como respaldo.
 */
export async function reserveStoreProductStock(params: {
  storeId: string;
  productId: string;
  units?: number;
  forceDeactivate?: boolean;
}): Promise<{ ok: boolean; remainingStock: number; error?: string }> {
  const { storeId, productId, forceDeactivate = false } = params;
  const units = Math.max(1, Math.trunc(Number(params.units || 1)));

  if (!UUID_RE.test(storeId) || !UUID_RE.test(productId)) {
    return { ok: false, remainingStock: 0, error: 'Identificadores inválidos' };
  }

  const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('reserve_store_product_stock', {
    p_store_id: storeId,
    p_product_id: productId,
    p_units: units,
    p_force_deactivate: forceDeactivate,
  });

  if (!rpcErr && rpcData) {
    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    return {
      ok: Boolean(row?.ok),
      remainingStock: Number(row?.remaining_stock ?? 0),
      error: row?.ok ? undefined : String(row?.error || 'Stock insuficiente'),
    };
  }

  if (rpcErr && !isMissingRpcError(rpcErr)) {
    console.warn('[StockServer] RPC reserve_store_product_stock fallback:', rpcErr.message);
  }

  // Fallback CAS optimista si la migración Fase 3 aún no fue ejecutada
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: sp, error: readErr } = await supabaseAdmin
      .from('store_products')
      .select('id, stock, is_active')
      .eq('store_id', storeId)
      .eq('product_id', productId)
      .maybeSingle();

    if (readErr || !sp) {
      return { ok: false, remainingStock: 0, error: 'Producto no encontrado en inventario' };
    }

    const curStock = Number(sp.stock ?? 0);
    if (sp.is_active === false || curStock < units) {
      return { ok: false, remainingStock: Math.max(0, curStock), error: 'Stock insuficiente en estante' };
    }

    const nextStock = forceDeactivate ? 0 : Math.max(0, curStock - units);
    const nextActive = nextStock > 0 && !forceDeactivate;

    const { data: updated, error: updErr } = await supabaseAdmin
      .from('store_products')
      .update({ stock: nextStock, is_active: nextActive })
      .eq('id', sp.id)
      .eq('stock', curStock)
      .select('stock')
      .maybeSingle();

    if (!updErr && updated) {
      return { ok: true, remainingStock: Number(updated.stock ?? nextStock) };
    }
  }

  return { ok: false, remainingStock: 0, error: 'Conflicto de concurrencia al apartar stock' };
}

/**
 * Restaura unidades previamente apartadas en `store_products` y reactiva `is_active = true`.
 */
export async function restoreStoreProductStock(params: {
  storeId: string;
  productId: string;
  units?: number;
}): Promise<{ ok: boolean; newStock: number }> {
  const { storeId, productId } = params;
  const units = Math.max(1, Math.trunc(Number(params.units || 1)));

  if (!UUID_RE.test(storeId) || !UUID_RE.test(productId)) {
    return { ok: false, newStock: 0 };
  }

  const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('restore_store_product_stock', {
    p_store_id: storeId,
    p_product_id: productId,
    p_units: units,
  });

  if (!rpcErr && rpcData) {
    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    return {
      ok: Boolean(row?.ok),
      newStock: Number(row?.new_stock ?? 0),
    };
  }

  if (rpcErr && !isMissingRpcError(rpcErr)) {
    console.warn('[StockServer] RPC restore_store_product_stock fallback:', rpcErr.message);
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: sp } = await supabaseAdmin
      .from('store_products')
      .select('id, stock')
      .eq('store_id', storeId)
      .eq('product_id', productId)
      .maybeSingle();

    if (!sp) return { ok: false, newStock: 0 };

    const curStock = Math.max(0, Number(sp.stock ?? 0));
    const nextStock = curStock + units;

    const { data: updated, error: updErr } = await supabaseAdmin
      .from('store_products')
      .update({ stock: nextStock, is_active: true })
      .eq('id', sp.id)
      .eq('stock', sp.stock)
      .select('stock')
      .maybeSingle();

    if (!updErr && updated) {
      return { ok: true, newStock: Number(updated.stock ?? nextStock) };
    }
  }

  return { ok: false, newStock: 0 };
}

/**
 * Marca `reservations.stock_reserved` de forma tolerante por si la columna aún no fue migrada.
 */
export async function markReservationStockReserved(
  reservationId: string,
  reserved: boolean
): Promise<boolean> {
  if (!UUID_RE.test(reservationId)) return false;
  const { error } = await supabaseAdmin
    .from('reservations')
    .update({ stock_reserved: reserved })
    .eq('id', reservationId);
  if (error) {
    return false;
  }
  return true;
}

/**
 * Restaura de forma idempotente el stock apartado de una reserva (incluyendo `ultimo_par` legado).
 */
export async function releaseReservationHeldStock(reservation: Record<string, any> | null | undefined): Promise<void> {
  if (!reservation?.id || !reservation?.store_id || !reservation?.product_id) return;

  // Extraer unidades (1 para reservas individuales; N si es Círculo "[CÍRCULO xN]")
  let units = 1;
  if (reservation.aura_fee_mode === 'circulos') {
    const match = String(reservation.customer_name || '').match(/\[C[ÍI]RCULO\s+x(\d+)\]/i);
    if (match?.[1]) {
      units = Math.max(1, Number(match[1]));
    }
  }

  // 1. Si tiene la bandera explícita stock_reserved = true, liberarla con UPDATE condicional atómico
  if (reservation.stock_reserved === true) {
    const { data: claimed, error: claimErr } = await supabaseAdmin
      .from('reservations')
      .update({ stock_reserved: false })
      .eq('id', reservation.id)
      .eq('stock_reserved', true)
      .select('id');

    if (!claimErr && claimed && claimed.length > 0) {
      await restoreStoreProductStock({
        storeId: String(reservation.store_id),
        productId: String(reservation.product_id),
        units,
      });
    }
    return;
  }

  // 2. Compatibilidad con reservas legadas `ultimo_par` previas a la columna stock_reserved
  if (reservation.status === 'ultimo_par' || reservation.payment_type === 'ultimo_par') {
    await supabaseAdmin
      .from('store_products')
      .update({ is_active: true, stock: 1 })
      .eq('store_id', reservation.store_id)
      .eq('product_id', reservation.product_id)
      .eq('stock', 0)
      .eq('is_active', false);
  }
}
