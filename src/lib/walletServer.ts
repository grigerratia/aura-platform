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
    msg.includes('function') && msg.includes('does not exist')
  );
}

/**
 * Mapea tipos extendidos a los valores del CHECK clásico de wallet_transactions
 * si la migración Fase 2 aún no se aplicó en la instancia de Supabase.
 */
function fallbackLegacyWalletType(type: string, isDebit: boolean): string {
  const allowedLegacy = new Set(['CREDIT_FROM_FIT_ISSUE', 'APPLIED_TO_UNLOCK', 'MANUAL_ADJUSTMENT']);
  if (allowedLegacy.has(type)) return type;
  if (type === 'master_refund' || type === 'REFUND_CANCEL') return 'CREDIT_FROM_FIT_ISSUE';
  if (type === 'master_credit' || type === 'master_debit') return 'MANUAL_ADJUSTMENT';
  return isDebit ? 'APPLIED_TO_UNLOCK' : 'CREDIT_FROM_FIT_ISSUE';
}

async function insertWalletTxSafe(params: {
  userId: string;
  reservationId?: string | null;
  amountUsd: number;
  type: string;
  description: string;
}): Promise<boolean> {
  const cleanResId =
    params.reservationId && UUID_RE.test(params.reservationId) ? params.reservationId : null;
  const row = {
    user_id: params.userId,
    reservation_id: cleanResId,
    amount_usd: Number(params.amountUsd.toFixed(2)),
    type: params.type,
    description: params.description,
  };

  const { error } = await supabaseAdmin.from('wallet_transactions').insert(row);
  if (!error) return true;

  // Si falló por CHECK constraint antiguo, reintentar con tipo clásico equivalente
  const legacyType = fallbackLegacyWalletType(params.type, params.amountUsd < 0);
  if (legacyType !== params.type) {
    const { error: retryErr } = await supabaseAdmin
      .from('wallet_transactions')
      .insert({ ...row, type: legacyType });
    if (!retryErr) return true;
    console.error('[WalletServer] Error insertando wallet_transactions (fallback):', retryErr.message);
    return false;
  }

  console.error('[WalletServer] Error insertando wallet_transactions:', error.message);
  return false;
}

export interface WalletOpResult {
  ok: boolean;
  applied: boolean;
  amountUsd: number;
  newBalance: number;
  error?: string;
}

/**
 * Débito atómico de Billetera Aura.
 * Usa RPC SQL `debit_wallet_atomic` cuando existe; si aún no se aplicó la migración,
 * usa Compare-And-Swap (CAS) optimista contra `profiles.wallet_credit_usd`.
 */
export async function debitWalletAtomic(params: {
  userId: string;
  reservationId?: string | null;
  amountUsd: number;
  type?: string;
  description: string;
  refTag?: string;
}): Promise<WalletOpResult> {
  const { userId, reservationId, description, refTag } = params;
  const amount = Number(Number(params.amountUsd || 0).toFixed(2));
  const txType = params.type || 'APPLIED_TO_UNLOCK';

  if (!UUID_RE.test(userId) || amount <= 0) {
    return { ok: false, applied: false, amountUsd: 0, newBalance: 0, error: 'Parámetros inválidos' };
  }

  const taggedDesc = refTag && !description.includes(refTag) ? `${description} [${refTag}]` : description;

  // Deduplicación previa por refTag en descripción si existe
  if (refTag) {
    const { data: dup } = await supabaseAdmin
      .from('wallet_transactions')
      .select('id')
      .eq('user_id', userId)
      .ilike('description', `%[${refTag}]%`)
      .limit(1)
      .maybeSingle();

    if (dup) {
      const { data: prof } = await supabaseAdmin
        .from('profiles')
        .select('wallet_credit_usd')
        .eq('id', userId)
        .maybeSingle();
      return {
        ok: true,
        applied: false,
        amountUsd: 0,
        newBalance: Number(prof?.wallet_credit_usd || 0),
      };
    }
  }

  // 1. Intentar RPC atómico en PostgreSQL (con p_reference_key de Fase 3, o fallback de 5 args de Fase 2)
  const cleanResId = reservationId && UUID_RE.test(reservationId) ? reservationId : null;
  let { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('debit_wallet_atomic', {
    p_user_id: userId,
    p_reservation_id: cleanResId,
    p_amount_usd: amount,
    p_type: txType,
    p_description: taggedDesc,
    p_reference_key: refTag || null,
  });

  if (rpcErr && isMissingRpcError(rpcErr)) {
    const legacyRpc = await supabaseAdmin.rpc('debit_wallet_atomic', {
      p_user_id: userId,
      p_reservation_id: cleanResId,
      p_amount_usd: amount,
      p_type: txType,
      p_description: taggedDesc,
    });
    rpcData = legacyRpc.data;
    rpcErr = legacyRpc.error;
  }

  if (!rpcErr && rpcData) {
    const res = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    const applied = res?.applied !== undefined ? Boolean(res.applied) : Boolean(res?.ok);
    return {
      ok: Boolean(res?.ok),
      applied,
      amountUsd: applied ? amount : 0,
      newBalance: Number(res?.new_balance ?? 0),
      error: res?.ok ? undefined : String(res?.error || 'Saldo insuficiente'),
    };
  }

  if (rpcErr && !isMissingRpcError(rpcErr)) {
    console.warn('[WalletServer] RPC debit_wallet_atomic error, usando fallback CAS:', rpcErr.message);
  }

  // 2. Fallback Compare-And-Swap (máx 4 intentos contra concurrencia)
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: prof, error: readErr } = await supabaseAdmin
      .from('profiles')
      .select('wallet_credit_usd')
      .eq('id', userId)
      .maybeSingle();

    if (readErr || !prof) {
      return { ok: false, applied: false, amountUsd: 0, newBalance: 0, error: 'Perfil no encontrado' };
    }

    const current = Number(Number(prof.wallet_credit_usd || 0).toFixed(2));
    if (current + 0.0001 < amount) {
      return { ok: false, applied: false, amountUsd: 0, newBalance: current, error: 'Saldo insuficiente' };
    }

    const next = Number(Math.max(0, current - amount).toFixed(2));
    const { data: updated, error: updErr } = await supabaseAdmin
      .from('profiles')
      .update({ wallet_credit_usd: next })
      .eq('id', userId)
      .eq('wallet_credit_usd', prof.wallet_credit_usd)
      .select('wallet_credit_usd')
      .maybeSingle();

    if (!updErr && updated) {
      await insertWalletTxSafe({
        userId,
        reservationId: cleanResId,
        amountUsd: -amount,
        type: txType,
        description: taggedDesc,
      });
      return {
        ok: true,
        applied: true,
        amountUsd: amount,
        newBalance: Number(updated.wallet_credit_usd ?? next),
      };
    }
  }

  return {
    ok: false,
    applied: false,
    amountUsd: 0,
    newBalance: 0,
    error: 'Conflicto de concurrencia al debitar billetera. Intenta de nuevo.',
  };
}

/**
 * Crédito atómico a Billetera Aura (reembolsos, liberación de hold SPIDI, ajustes Master).
 */
export async function creditWalletAtomic(params: {
  userId: string;
  reservationId?: string | null;
  amountUsd: number;
  type?: string;
  description: string;
  refTag?: string;
}): Promise<WalletOpResult> {
  const { userId, reservationId, description, refTag } = params;
  const amount = Number(Number(params.amountUsd || 0).toFixed(2));
  const txType = params.type || 'CREDIT_FROM_FIT_ISSUE';

  if (!UUID_RE.test(userId) || amount <= 0) {
    return { ok: false, applied: false, amountUsd: 0, newBalance: 0, error: 'Parámetros inválidos' };
  }

  const taggedDesc = refTag && !description.includes(refTag) ? `${description} [${refTag}]` : description;

  if (refTag) {
    const { data: dup } = await supabaseAdmin
      .from('wallet_transactions')
      .select('id')
      .eq('user_id', userId)
      .ilike('description', `%[${refTag}]%`)
      .limit(1)
      .maybeSingle();

    if (dup) {
      const { data: prof } = await supabaseAdmin
        .from('profiles')
        .select('wallet_credit_usd')
        .eq('id', userId)
        .maybeSingle();
      return {
        ok: true,
        applied: false,
        amountUsd: 0,
        newBalance: Number(prof?.wallet_credit_usd || 0),
      };
    }
  }

  const cleanResId = reservationId && UUID_RE.test(reservationId) ? reservationId : null;
  let { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('credit_wallet_atomic', {
    p_user_id: userId,
    p_reservation_id: cleanResId,
    p_amount_usd: amount,
    p_type: txType,
    p_description: taggedDesc,
    p_reference_key: refTag || null,
  });

  if (rpcErr && isMissingRpcError(rpcErr)) {
    const legacyRpc = await supabaseAdmin.rpc('credit_wallet_atomic', {
      p_user_id: userId,
      p_reservation_id: cleanResId,
      p_amount_usd: amount,
      p_type: txType,
      p_description: taggedDesc,
    });
    rpcData = legacyRpc.data;
    rpcErr = legacyRpc.error;
  }

  if (!rpcErr && rpcData) {
    const res = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    const applied = res?.applied !== undefined ? Boolean(res.applied) : Boolean(res?.ok);
    return {
      ok: Boolean(res?.ok),
      applied,
      amountUsd: applied ? amount : 0,
      newBalance: Number(res?.new_balance ?? 0),
      error: res?.ok ? undefined : String(res?.error || 'Error acreditando saldo'),
    };
  }

  if (rpcErr && !isMissingRpcError(rpcErr)) {
    console.warn('[WalletServer] RPC credit_wallet_atomic error, usando fallback CAS:', rpcErr.message);
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: prof, error: readErr } = await supabaseAdmin
      .from('profiles')
      .select('wallet_credit_usd')
      .eq('id', userId)
      .maybeSingle();

    if (readErr || !prof) {
      return { ok: false, applied: false, amountUsd: 0, newBalance: 0, error: 'Perfil no encontrado' };
    }

    const current = Number(Number(prof.wallet_credit_usd || 0).toFixed(2));
    const next = Number((current + amount).toFixed(2));

    const { data: updated, error: updErr } = await supabaseAdmin
      .from('profiles')
      .update({ wallet_credit_usd: next })
      .eq('id', userId)
      .eq('wallet_credit_usd', prof.wallet_credit_usd)
      .select('wallet_credit_usd')
      .maybeSingle();

    if (!updErr && updated) {
      await insertWalletTxSafe({
        userId,
        reservationId: cleanResId,
        amountUsd: amount,
        type: txType,
        description: taggedDesc,
      });
      return {
        ok: true,
        applied: true,
        amountUsd: amount,
        newBalance: Number(updated.wallet_credit_usd ?? next),
      };
    }
  }

  return {
    ok: false,
    applied: false,
    amountUsd: 0,
    newBalance: 0,
    error: 'Conflicto de concurrencia al acreditar billetera.',
  };
}

/**
 * Otorga o descuenta Puntos Aura de forma estrictamente idempotente y segura contra concurrencia.
 * Inserta el evento primero (aprovechando UNIQUE(reference_key)) antes de modificar `profiles.trust_score`.
 */
export async function awardAuraPointsAtomic(params: {
  userId: string;
  reservationId?: string | null;
  eventType: string;
  delta: number;
  description: string;
  referenceKey: string;
}): Promise<{ applied: boolean; newPoints: number }> {
  const { userId, reservationId, eventType, delta, description, referenceKey } = params;
  const cleanResId = reservationId && UUID_RE.test(reservationId) ? reservationId : null;

  const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('award_aura_points_atomic', {
    p_user_id: userId,
    p_reservation_id: cleanResId,
    p_event_type: eventType,
    p_delta: delta,
    p_description: description,
    p_reference_key: referenceKey,
  });

  if (!rpcErr && rpcData) {
    const res = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    return {
      applied: Boolean(res?.applied),
      newPoints: Number(res?.new_points ?? 0),
    };
  }

  if (rpcErr && !isMissingRpcError(rpcErr)) {
    console.warn('[WalletServer] RPC award_aura_points_atomic error, usando fallback:', rpcErr.message);
  }

  const { data: prof, error: profErr } = await supabaseAdmin
    .from('profiles')
    .select('id, trust_score')
    .eq('id', userId)
    .maybeSingle();

  if (profErr || !prof) {
    throw new Error(`Perfil no encontrado para acreditar puntos (${profErr?.message || userId}).`);
  }

  const currentPoints = Math.max(0, Number(prof.trust_score ?? 0));
  const targetPoints = Math.max(0, currentPoints + delta);

  // 1. Insertar PRIMERO en aura_point_events: UNIQUE(reference_key) garantiza idempotencia en concurrencia
  const { error: evErr } = await supabaseAdmin.from('aura_point_events').insert({
    user_id: userId,
    reservation_id: cleanResId,
    event_type: eventType,
    points_delta: delta,
    balance_after: targetPoints,
    description,
    reference_key: referenceKey,
  });

  if (evErr) {
    if (String(evErr.code || '') === '23505') {
      return { applied: false, newPoints: currentPoints };
    }
    console.warn('[WalletServer] Error insertando aura_point_events:', evErr.message);
    return { applied: false, newPoints: currentPoints };
  }

  // 2. Actualizar trust_score con CAS
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: fresh } = await supabaseAdmin
      .from('profiles')
      .select('trust_score')
      .eq('id', userId)
      .maybeSingle();
    const freshPts = Math.max(0, Number(fresh?.trust_score ?? currentPoints));
    const nextPts = Math.max(0, freshPts + delta);

    const { data: upd, error: updErr } = await supabaseAdmin
      .from('profiles')
      .update({ trust_score: nextPts })
      .eq('id', userId)
      .eq('trust_score', fresh?.trust_score ?? prof.trust_score)
      .select('trust_score')
      .maybeSingle();

    if (!updErr && upd) {
      return { applied: true, newPoints: Number(upd.trust_score ?? nextPts) };
    }
  }

  return { applied: true, newPoints: targetPoints };
}
