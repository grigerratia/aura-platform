import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

const VALID_REASONS = new Set([
  'wrong_price_or_stock',
  'prohibited_item',
  'fake_or_scam',
  'offensive_content',
  'other',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Rate limit simple en memoria por IP (máx 6 reportes cada 10 minutos)
const rateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 6;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const prev = (rateBuckets.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (prev.length >= RATE_MAX) {
    rateBuckets.set(ip, prev);
    return true;
  }
  prev.push(now);
  rateBuckets.set(ip, prev);
  return false;
}

export async function POST(req: NextRequest) {
  try {
    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip') ||
      'unknown';

    if (isRateLimited(ip)) {
      return NextResponse.json(
        { error: 'Has enviado varios reportes recientemente. Intenta de nuevo en unos minutos.' },
        { status: 429 }
      );
    }

    const body = await req.json();
    const targetType = String(body?.targetType || '').trim();
    const targetId = String(body?.targetId || '').trim();
    const targetName = String(body?.targetName || '').trim().slice(0, 160) || null;
    const rawStoreId = String(body?.storeId || '').trim();
    const storeId = UUID_RE.test(rawStoreId) ? rawStoreId : null;
    const reason = String(body?.reason || '').trim();
    const details = String(body?.details || '').trim().slice(0, 500) || null;
    const reporterContact = String(body?.reporterContact || '').trim().slice(0, 120) || null;

    if (targetType !== 'product' && targetType !== 'store') {
      return NextResponse.json({ error: 'Tipo de reporte inválido.' }, { status: 400 });
    }
    if (!targetId || targetId.length > 120) {
      return NextResponse.json({ error: 'Identificador del elemento inválido.' }, { status: 400 });
    }
    if (!VALID_REASONS.has(reason)) {
      return NextResponse.json({ error: 'Selecciona un motivo válido.' }, { status: 400 });
    }

    let reporterUserId: string | null = null;
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      reporterUserId = data?.user?.id || null;
    } catch {
      // Permitir reportes sin sesión iniciada (requisito frecuente en revisiones de Google Play)
    }

    const { error } = await supabaseAdmin.from('content_reports').insert({
      target_type: targetType,
      target_id: targetId,
      target_name: targetName,
      store_id: storeId,
      reason,
      details,
      reporter_user_id: reporterUserId,
      reporter_contact: reporterContact,
      status: 'OPEN',
    });

    if (error) {
      const msg = String(error.message || '');
      if (msg.includes('content_reports') && (msg.includes('does not exist') || msg.includes('schema cache'))) {
        return NextResponse.json(
          {
            error:
              'El buzón de reportes está en mantenimiento. Escríbenos a soporte@aura.grigerdev.com para atención inmediata.',
          },
          { status: 503 }
        );
      }
      return NextResponse.json(
        { error: 'No pudimos registrar tu reporte en este momento.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Reporte enviado. Nuestro equipo de moderación lo revisará a la brevedad.',
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error procesando el reporte.' },
      { status: 500 }
    );
  }
}
