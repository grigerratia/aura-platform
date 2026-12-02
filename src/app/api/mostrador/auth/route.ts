import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  COOKIE_MOSTRADOR,
  compararSeguro,
  crearTokenSesion,
  verificarTokenSesion,
} from '@/lib/sessionToken';

const DURACION_TURNO_SEG = 12 * 60 * 60; // 12 horas

export async function GET(req: NextRequest) {
  const storeId = req.nextUrl.searchParams.get('storeId')?.trim();
  if (!storeId) {
    return NextResponse.json({ authenticated: false }, { status: 400 });
  }

  const token = req.cookies.get(COOKIE_MOSTRADOR)?.value;
  const sesion = verificarTokenSesion<{ storeId: string }>(token);
  const authenticated = Boolean(sesion && sesion.storeId === storeId);

  return NextResponse.json({ authenticated });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const storeId = String(body?.storeId || '').trim();
    const pinIngresado = String(body?.pin || '').trim();

    if (!storeId || !pinIngresado) {
      return NextResponse.json({ error: 'Faltan tienda o PIN.' }, { status: 400 });
    }

    const { data: tienda, error } = await supabaseAdmin
      .from('stores')
      .select('id, cashier_access_pin')
      .eq('id', storeId)
      .maybeSingle();

    if (error || !tienda) {
      return NextResponse.json({ error: 'Tienda no encontrada.' }, { status: 404 });
    }

    const pinReal = String(tienda.cashier_access_pin || '1234').trim();
    if (!compararSeguro(pinIngresado, pinReal)) {
      return NextResponse.json({ error: 'PIN incorrecto.' }, { status: 401 });
    }

    const token = crearTokenSesion({ storeId: tienda.id }, DURACION_TURNO_SEG);
    const res = NextResponse.json({ authenticated: true });
    res.cookies.set(COOKIE_MOSTRADOR, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: DURACION_TURNO_SEG,
    });
    return res;
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al validar PIN.' }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(COOKIE_MOSTRADOR, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return res;
}
