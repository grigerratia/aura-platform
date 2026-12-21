// src/app/api/encargo/bot-webhook/route.ts
// Webhook protegido para Bot de WhatsApp (Respuesta Rápida de Comercios al Encargo).

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { isStoreVerified } from '@/lib/storeStatus';

function verificarSecreto(recibido: string, esperado: string): boolean {
  const bufRecibido = Buffer.from(recibido, 'utf8');
  const bufEsperado = Buffer.from(esperado, 'utf8');
  if (bufRecibido.length !== bufEsperado.length) return false;
  return crypto.timingSafeEqual(bufRecibido, bufEsperado);
}

export async function POST(req: NextRequest) {
  try {
    const secretoEsperado = process.env.ENCARGO_BOT_SECRET || process.env.MEGAPHONE_BOT_SECRET;
    if (!secretoEsperado) {
      return NextResponse.json(
        { error: 'Webhook del bot no configurado en el servidor.' },
        { status: 503 }
      );
    }

    const body = await req.json();
    const { storePhone, requestId, priceUsd, note, photoUrl, apiSecret } = body;
    const secretoRecibido = String(req.headers.get('x-bot-secret') || apiSecret || '');

    if (!secretoRecibido || !verificarSecreto(secretoRecibido, secretoEsperado)) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const parsedPrice = Number(priceUsd);
    if (!storePhone || !requestId || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      return NextResponse.json(
        { error: 'Parámetros incompletos o inválidos. Se requiere: storePhone, requestId y priceUsd > 0.' },
        { status: 400 }
      );
    }

    const cleanPhone = String(storePhone).replace(/[^0-9]/g, '');
    const phoneSuffix = cleanPhone.length > 10 ? cleanPhone.slice(-10) : cleanPhone;

    if (phoneSuffix.length < 7) {
      return NextResponse.json({ error: 'Teléfono de tienda inválido.' }, { status: 400 });
    }

    const { data: stores, error: storeErr } = await supabaseAdmin
      .from('stores')
      .select('*')
      .ilike('owner_whatsapp', `%${phoneSuffix}%`)
      .limit(1);

    if (storeErr || !stores || stores.length === 0) {
      return NextResponse.json(
        { error: `No se encontró ninguna vitrina registrada con el número ${storePhone}.` },
        { status: 404 }
      );
    }

    const matchedStore = stores[0];
    if (!isStoreVerified(matchedStore)) {
      return NextResponse.json(
        { error: 'Esta tienda aún no está verificada para responder en Encargo.' },
        { status: 403 }
      );
    }

    const currentQuotaUsed = Number(matchedStore.encargo_quota_used ?? 0);
    const isBasicPlan = !matchedStore.plan_tier || matchedStore.plan_tier === 'VITRINA_20';
    if (isBasicPlan && currentQuotaUsed >= 5) {
      return NextResponse.json(
        {
          error: 'CUOTA_EXCEDIDA',
          message: 'Límite mensual de 5 cotizaciones alcanzado. Actualiza al Plan Acelerador ($45/mes).',
          quotaExceeded: true,
          storeName: matchedStore.name,
        },
        { status: 403 }
      );
    }

    if (!isStoreVerified(matchedStore)) {
      return NextResponse.json(
        { error: 'La tienda aún no está verificada o se encuentra pausada.' },
        { status: 403 }
      );
    }

    const { data: reqRow } = await supabaseAdmin
      .from('encargo_requests')
      .select('id, status, expires_at')
      .eq('id', requestId)
      .maybeSingle();

    const isReqExpired = Boolean(
      reqRow?.expires_at && new Date(reqRow.expires_at).getTime() <= Date.now()
    );

    if (!reqRow || reqRow.status !== 'OPEN' || isReqExpired) {
      return NextResponse.json(
        { error: 'La solicitud de Encargo ya expiró o no está abierta.' },
        { status: 409 }
      );
    }

    const { data: quote, error: qErr } = await supabaseAdmin
      .from('encargo_quotes')
      .insert([
        {
          request_id: requestId,
          store_id: matchedStore.id,
          price_usd: Number(parsedPrice.toFixed(2)),
          quick_note: note ? String(note).slice(0, 90) : null,
          photo_url: photoUrl || null,
          status: 'SENT',
        },
      ])
      .select('*')
      .single();

    if (qErr || !quote) {
      return NextResponse.json(
        { error: qErr?.message || 'Error al registrar cotización.' },
        { status: 400 }
      );
    }

    await supabaseAdmin
      .from('stores')
      .update({ encargo_quota_used: currentQuotaUsed + 1 })
      .eq('id', matchedStore.id);

    return NextResponse.json({
      success: true,
      storeId: matchedStore.id,
      storeName: matchedStore.name,
      quoteId: quote.id,
      message: `Cotización de $${parsedPrice.toFixed(2)} enviada con éxito para la vitrina ${matchedStore.name}.`,
    });
  } catch (err: any) {
    console.error('Error en webhook de Encargo:', err);
    return NextResponse.json(
      { error: err.message || 'Error interno del servidor.' },
      { status: 500 }
    );
  }
}
