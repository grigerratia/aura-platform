import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/serverAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

/**
 * DELETE /api/account/delete
 * Permite al usuario autenticado eliminar permanentemente su cuenta (requisito Google Play).
 * - Bloquea si existen apartados SPIDI pagados sin retirar o tiendas activas con pedidos abiertos.
 * - Anonimiza PII en reservas históricas para no romper integridad contable de SPIDI.
 * - Elimina perfil, listas personales y cuenta de Supabase Auth.
 */
export async function DELETE(req: NextRequest) {
  try {
    const user = await getServerAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { error: 'Debes iniciar sesión para eliminar tu cuenta.' },
        { status: 401 }
      );
    }

    // 1. Impedir borrado si tiene apartados SPIDI o Círculos pagados aún activos sin retirar
    const { data: openPaid } = await supabaseAdmin
      .from('reservations')
      .select('id, pin_code')
      .eq('user_id', user.id)
      .or(
        'spidi_split_status.in.(paid,accredited),spidi_store_status.in.(paid,accredited),aura_fee_status.eq.paid'
      )
      .not(
        'status',
        'in',
        '("completed","COMPLETED_IN_STORE","completada","cancelled","cancelada","ATTENDED_NO_SALE","EXPIRED_NO_SHOW")'
      )
      .limit(1);

    if (openPaid && openPaid.length > 0) {
      return NextResponse.json(
        {
          error:
            'Tienes un apartado pagado con SPIDI aún pendiente de retiro. Retíralo o coordina soporte antes de eliminar tu cuenta.',
        },
        { status: 409 }
      );
    }

    // 2. Verificar si es dueño de tienda activa
    const { data: ownedStores } = await supabaseAdmin
      .from('stores')
      .select('id, name, verification_status')
      .eq('owner_id', user.id)
      .neq('verification_status', 'SUSPENDED')
      .limit(1);

    if (ownedStores && ownedStores.length > 0) {
      return NextResponse.json(
        {
          error:
            'Tu cuenta administra un comercio activo en Aura. Solicita primero pausar o transferir tu vitrina desde soporte.',
        },
        { status: 409 }
      );
    }

    // 3. Anonimizar PII en reservas históricas conservando trazabilidad contable
    await supabaseAdmin
      .from('reservations')
      .update({
        customer_name: 'Usuario eliminado',
        customer_phone: '',
        user_id: null,
      })
      .eq('user_id', user.id);

    // 4. Limpiar tablas personales del usuario (best-effort por si alguna tabla opcional no existe)
    await Promise.allSettled([
      supabaseAdmin.from('product_waitlist').delete().eq('user_id', user.id),
      supabaseAdmin.from('store_favorites').delete().eq('user_id', user.id),
      supabaseAdmin.from('circulo_members').delete().eq('user_id', user.id).eq('status', 'JOINED'),
      supabaseAdmin.from('profiles').delete().eq('id', user.id),
    ]);

    // 5. Eliminar usuario en Supabase Auth
    const { error: deleteErr } = await supabaseAdmin.auth.admin.deleteUser(user.id);
    if (deleteErr) {
      console.error('[Account Delete] Error eliminando usuario en Auth:', deleteErr.message);
      return NextResponse.json(
        { error: 'No se pudo completar la eliminación de la cuenta. Intenta más tarde.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('[Account Delete Error]', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al eliminar la cuenta.' },
      { status: 500 }
    );
  }
}
