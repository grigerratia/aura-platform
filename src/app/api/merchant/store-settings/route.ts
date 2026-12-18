import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

const SAFE_BASIC_BADGES = new Set([
  'Pago Móvil',
  'Punto de Venta',
  'Efectivo USD',
  'Delivery Local',
]);

const CASHEA_BADGE = 'Acepta Cashea';

async function resolveOwnedStore(userId: string, requestedStoreId?: string | null) {
  let query = supabaseAdmin.from('stores').select('*').eq('owner_id', userId);
  if (requestedStoreId) {
    query = query.eq('id', requestedStoreId);
  }
  const { data, error } = await query.limit(1).maybeSingle();
  if (error || !data) return null;
  return data;
}

function hasCasheaBadge(badges: unknown): boolean {
  if (!Array.isArray(badges)) return false;
  return badges.some((b) => String(b).toLowerCase().includes('cashea'));
}

export async function GET(req: NextRequest) {
  try {
    const user = await getServerAuthUser(req);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const storeIdParam = req.nextUrl.searchParams.get('storeId');
    const store = await resolveOwnedStore(user.id, storeIdParam);
    if (!store) {
      return NextResponse.json({ error: 'Tienda no encontrada o sin permiso.' }, { status: 404 });
    }

    const { data: requests } = await supabaseAdmin
      .from('store_change_requests')
      .select('*')
      .eq('store_id', store.id)
      .order('created_at', { ascending: false })
      .limit(12);

    return NextResponse.json({
      store,
      requests: requests || [],
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error consultando configuración.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getServerAuthUser(req);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const body = await req.json();
    const storeId = body?.storeId ? String(body.storeId).trim() : null;
    const action = String(body?.action || 'update_basic');

    const store = await resolveOwnedStore(user.id, storeId);
    if (!store) {
      return NextResponse.json({ error: 'No tienes permiso sobre esta tienda.' }, { status: 403 });
    }

    // 1. Campos operativos editables libremente (lista blanca estricta)
    if (action === 'update_basic') {
      const description = String(body?.description ?? '').trim().slice(0, 500);
      const schedule = String(body?.schedule ?? '').trim().slice(0, 120);
      const reference_point = String(body?.reference_point ?? '').trim().slice(0, 180);

      let instagram_handle = String(body?.instagram_handle ?? '').trim().slice(0, 60);
      if (instagram_handle && !instagram_handle.startsWith('@')) {
        instagram_handle = `@${instagram_handle.replace(/^@+/, '')}`;
      }

      const rawPin =
        body?.cashier_access_pin !== undefined
          ? String(body.cashier_access_pin).replace(/\D/g, '')
          : null;
      if (rawPin !== null && (rawPin.length < 4 || rawPin.length > 6)) {
        return NextResponse.json(
          { error: 'El PIN de mostrador debe tener entre 4 y 6 dígitos numéricos.' },
          { status: 400 }
        );
      }

      const requestedBasicBadges: string[] = Array.isArray(body?.basic_badges)
        ? body.basic_badges
            .map((b: unknown) => String(b).trim())
            .filter((b: string) => SAFE_BASIC_BADGES.has(b))
        : [];

      // Regla anti-engaño: Cashea nunca se activa por esta vía; solo se conserva si ya estaba activo
      // o se apaga si el comercio marca explícitamente disable_cashea = true.
      const currentlyHasCashea = hasCasheaBadge(store.badges);
      const disableCashea = Boolean(body?.disable_cashea);
      const finalBadges = Array.from(
        new Set([
          ...requestedBasicBadges,
          ...(currentlyHasCashea && !disableCashea ? [CASHEA_BADGE] : []),
        ])
      );

      const updatePayload: Record<string, any> = {
        description,
        schedule,
        reference_point,
        instagram_handle: instagram_handle || null,
        badges: finalBadges,
      };

      if (rawPin !== null && rawPin.length >= 4) {
        updatePayload.cashier_access_pin = rawPin;
      }

      const { data: updatedStore, error: updateErr } = await supabaseAdmin
        .from('stores')
        .update(updatePayload)
        .eq('id', store.id)
        .select('*')
        .single();

      if (updateErr || !updatedStore) {
        return NextResponse.json(
          { error: updateErr?.message || 'No se pudo guardar la configuración.' },
          { status: 500 }
        );
      }

      return NextResponse.json({ success: true, store: updatedStore });
    }

    // 2. Desactivar Cashea de forma inmediata (honesto: nunca requiere espera)
    if (action === 'disable_cashea') {
      const currentBadges = Array.isArray(store.badges) ? store.badges : [];
      const nextBadges = currentBadges.filter(
        (b: unknown) => !String(b).toLowerCase().includes('cashea')
      );

      const { data: updatedStore, error: updateErr } = await supabaseAdmin
        .from('stores')
        .update({ badges: nextBadges })
        .eq('id', store.id)
        .select('*')
        .single();

      if (updateErr || !updatedStore) {
        return NextResponse.json(
          { error: updateErr?.message || 'No se pudo actualizar Cashea.' },
          { status: 500 }
        );
      }

      return NextResponse.json({ success: true, store: updatedStore });
    }

    // 3. Solicitud de cambio sensible (Cashea, Ubicación/GPS o WhatsApp)
    if (action === 'request_sensitive') {
      const requestType = String(body?.request_type || '');
      if (!['cashea', 'location', 'whatsapp'].includes(requestType)) {
        return NextResponse.json({ error: 'Tipo de solicitud inválido.' }, { status: 400 });
      }

      let payload: Record<string, any> = {};

      if (requestType === 'cashea') {
        if (hasCasheaBadge(store.badges)) {
          return NextResponse.json(
            { error: 'Tu tienda ya tiene Cashea activo.' },
            { status: 400 }
          );
        }
        payload = {
          accepts_cashea: true,
          evidence_note: String(body?.payload?.evidence_note || '').trim().slice(0, 260),
        };
      } else if (requestType === 'whatsapp') {
        const cleanPhone = String(body?.payload?.owner_whatsapp || '').replace(/\D/g, '');
        if (cleanPhone.length < 10 || cleanPhone.length > 15) {
          return NextResponse.json(
            { error: 'Ingresa un número de WhatsApp válido con código de país (ej: 584121234567).' },
            { status: 400 }
          );
        }
        payload = {
          owner_whatsapp: cleanPhone,
          reason: String(body?.payload?.reason || '').trim().slice(0, 200),
        };
      } else if (requestType === 'location') {
        const city = String(body?.payload?.city || store.city || 'Cumaná').trim().slice(0, 60);
        const zone = String(body?.payload?.zone || '').trim().slice(0, 80);
        const address = String(body?.payload?.address || '').trim().slice(0, 240);
        const latNorm =
          body?.payload?.latitude !== undefined && body?.payload?.latitude !== null
            ? String(body.payload.latitude).trim().replace(',', '.')
            : '';
        const lngNorm =
          body?.payload?.longitude !== undefined && body?.payload?.longitude !== null
            ? String(body.payload.longitude).trim().replace(',', '.')
            : '';
        const latitude = latNorm !== '' && Number.isFinite(Number(latNorm)) ? Number(latNorm) : null;
        const longitude = lngNorm !== '' && Number.isFinite(Number(lngNorm)) ? Number(lngNorm) : null;

        if (!zone && !address) {
          return NextResponse.json(
            { error: 'Indica al menos la zona o dirección física nueva.' },
            { status: 400 }
          );
        }

        payload = {
          city,
          zone,
          address,
          latitude,
          longitude,
        };
      }

      // Si ya había una solicitud pendiente del mismo tipo, la reemplazamos para evitar duplicados
      await supabaseAdmin
        .from('store_change_requests')
        .delete()
        .eq('store_id', store.id)
        .eq('request_type', requestType)
        .eq('status', 'pending');

      const { data: createdRequest, error: insertErr } = await supabaseAdmin
        .from('store_change_requests')
        .insert({
          store_id: store.id,
          owner_id: user.id,
          request_type: requestType,
          payload,
          status: 'pending',
        })
        .select('*')
        .single();

      if (insertErr || !createdRequest) {
        return NextResponse.json(
          { error: insertErr?.message || 'No se pudo registrar la solicitud.' },
          { status: 500 }
        );
      }

      return NextResponse.json({ success: true, request: createdRequest });
    }

    return NextResponse.json({ error: 'Acción no reconocida.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error procesando configuración.' },
      { status: 500 }
    );
  }
}
