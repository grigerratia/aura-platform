import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';

const RESERVED_SLUGS = new Set([
  'admin',
  'master',
  'api',
  'negocios',
  'mostrador',
  'perfil',
  'login',
  'producto',
  'pago-exitoso',
  'pago-fallido',
  'auth',
  'checkout',
  'reservas',
  'circulos',
  'privacidad',
  'terminos',
  'registro',
  'offline',
  'recuperar',
]);

export async function POST(req: NextRequest) {
  let createdAuthUserId: string | null = null;
  try {
    const token = req.cookies.get(COOKIE_MASTER)?.value;
    const sesion = verificarTokenSesion<{ role: string }>(token);
    if (!sesion || sesion.role !== 'master') {
      return NextResponse.json({ error: 'Sesión Master no autorizada.' }, { status: 401 });
    }

    const body = await req.json();
    const storeName = String(body?.store_name || '').trim();
    const cleanSlug = String(body?.slug || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '');

    if (!storeName || !cleanSlug || cleanSlug.length < 2) {
      return NextResponse.json(
        { error: 'Indica un nombre comercial y un slug válido (mínimo 2 caracteres).' },
        { status: 400 }
      );
    }

    if (RESERVED_SLUGS.has(cleanSlug)) {
      return NextResponse.json(
        { error: `El slug "${cleanSlug}" está reservado por el sistema. Elige otro.` },
        { status: 400 }
      );
    }

    let finalOwnerId = String(body?.existing_owner_id || '').trim();

    if (body?.owner_mode === 'new') {
      if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        return NextResponse.json(
          { error: 'Configura SUPABASE_SERVICE_ROLE_KEY en el servidor para crear dueños nuevos.' },
          { status: 503 }
        );
      }

      const { data: usuarioCreado, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email: String(body.owner_email || '').trim(),
        password: String(body.owner_password || ''),
        email_confirm: true,
        user_metadata: {
          full_name: String(body.owner_full_name || '').trim(),
          phone: String(body.owner_phone || '').trim(),
          role: 'owner',
        },
      });

      if (authErr || !usuarioCreado?.user) {
        return NextResponse.json(
          { error: authErr?.message || 'No se pudo crear el usuario administrador.' },
          { status: 400 }
        );
      }
      finalOwnerId = usuarioCreado.user.id;
      createdAuthUserId = usuarioCreado.user.id;
    } else if (!finalOwnerId) {
      return NextResponse.json(
        { error: 'Debes seleccionar un dueño existente para la tienda.' },
        { status: 400 }
      );
    }

    const telefonoLimpio = String(body?.owner_whatsapp || '').replace(/\D/g, '');
    const defaultCashierPin = String(Math.floor(1000 + Math.random() * 9000));

    const { data: tiendaCreada, error: storeErr } = await supabaseAdmin
      .from('stores')
      .insert([{
        name: storeName,
        slug: cleanSlug,
        owner_whatsapp: telefonoLimpio || null,
        description: String(body.description || '').trim(),
        aura_plan_id: body.aura_plan_id || null,
        special_plan: body.special_plan ? Number(body.special_plan) : null,
        logo_url: body.logo_url || null,
        verification_status: 'VERIFIED',
        banner_url: body.banner_url || null,
        owner_id: finalOwnerId,
        cashier_access_pin: defaultCashierPin,
        plan_tier: String(body?.plan_tier || 'VITRINA_20'),
        subscription_status: 'ACTIVE',
      }])
      .select('id, name, slug, cashier_access_pin')
      .single();

    if (storeErr || !tiendaCreada) {
      if (createdAuthUserId) {
        await supabaseAdmin.auth.admin.deleteUser(createdAuthUserId).catch(() => {});
      }
      return NextResponse.json(
        { error: storeErr?.message || 'Error al registrar la tienda.' },
        { status: 400 }
      );
    }

    await supabaseAdmin.from('profiles').upsert({
      id: finalOwnerId,
      role: 'owner',
      store_id: tiendaCreada.id,
      ...(body?.owner_full_name ? { full_name: String(body.owner_full_name).trim() } : {}),
    });

    return NextResponse.json({ success: true, store: tiendaCreada });
  } catch (err: any) {
    if (createdAuthUserId) {
      await supabaseAdmin.auth.admin.deleteUser(createdAuthUserId).catch(() => {});
    }
    return NextResponse.json({ error: err.message || 'Error interno al crear tienda.' }, { status: 500 });
  }
}
