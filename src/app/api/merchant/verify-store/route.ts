import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RIF_OR_CI_RE = /^[VEJGP]-?\d{6,10}(-?\d)?$/i;

/**
 * POST /api/merchant/verify-store
 * Recibe los recaudos KYB de un comercio (foto de fachada real, RIF/CI e Instagram opcional)
 * y transiciona de forma segura `verification_status` a `PENDING_REVIEW` desde el servidor
 * (compatible con el trigger de protección Fase 2 que impide auto-verificación desde el cliente).
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getServerAuthUser(req);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const body = await req.json();
    const storeId = String(body?.storeId || '').trim();
    const storefrontPhotoUrl = String(body?.storefront_photo_url || '').trim();
    const rawRif = String(body?.rif_or_id_number || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '');
    const rawIg = String(body?.instagram_handle || '').trim();
    const instagramHandle = rawIg
      ? rawIg.startsWith('@')
        ? rawIg
        : `@${rawIg.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/+$/, '')}`
      : null;

    if (!UUID_RE.test(storeId)) {
      return NextResponse.json({ error: 'Tienda inválida.' }, { status: 400 });
    }

    if (!storefrontPhotoUrl || !/^https?:\/\//i.test(storefrontPhotoUrl)) {
      return NextResponse.json(
        { error: 'Sube una foto real de la fachada o interior de tu local.' },
        { status: 400 }
      );
    }

    if (/\.svg(\?|$)/i.test(storefrontPhotoUrl)) {
      return NextResponse.json(
        { error: 'Usa un formato de fotografía real (JPG, PNG o WebP).' },
        { status: 400 }
      );
    }

    const expectedHost = (() => {
      try {
        return process.env.NEXT_PUBLIC_SUPABASE_URL
          ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
          : '';
      } catch {
        return '';
      }
    })();

    if (expectedHost) {
      let photoHost = '';
      try {
        photoHost = new URL(storefrontPhotoUrl).hostname;
      } catch {
        photoHost = '';
      }
      if (photoHost !== expectedHost) {
        return NextResponse.json(
          { error: 'Sube la foto directamente desde tu dispositivo en este formulario.' },
          { status: 400 }
        );
      }
    }

    if (!RIF_OR_CI_RE.test(rawRif)) {
      return NextResponse.json(
        { error: 'Ingresa un RIF o Cédula válido (ej. J-40123456-7 o V-20123456).' },
        { status: 400 }
      );
    }

    const { data: store, error: storeErr } = await supabaseAdmin
      .from('stores')
      .select('id, owner_id, verification_status')
      .eq('id', storeId)
      .maybeSingle();

    if (storeErr || !store) {
      return NextResponse.json({ error: 'Tienda no encontrada.' }, { status: 404 });
    }

    if (store.owner_id !== user.id) {
      return NextResponse.json(
        { error: 'No autorizado para enviar la verificación de esta tienda.' },
        { status: 403 }
      );
    }

    const curStatus = String(store.verification_status || '').toUpperCase();
    if (curStatus === 'SUSPENDED') {
      return NextResponse.json(
        { error: 'Esta tienda está pausada. Contacta a soporte de Aura.' },
        { status: 403 }
      );
    }

    const nextStatus = curStatus === 'VERIFIED' ? 'VERIFIED' : 'PENDING_REVIEW';

    const { error: updErr } = await supabaseAdmin
      .from('stores')
      .update({
        storefront_photo_url: storefrontPhotoUrl,
        rif_or_id_number: rawRif,
        rif: rawRif,
        instagram_handle: instagramHandle,
        verification_status: nextStatus,
      })
      .eq('id', store.id);

    if (updErr) {
      return NextResponse.json(
        { error: updErr.message || 'No se pudo guardar la solicitud de verificación.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      verification_status: nextStatus,
      storefront_photo_url: storefrontPhotoUrl,
      rif_or_id_number: rawRif,
      instagram_handle: instagramHandle,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error interno enviando verificación.' },
      { status: 500 }
    );
  }
}
