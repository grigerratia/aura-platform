import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  COOKIE_MOSTRADOR,
  compararSeguro,
  crearTokenSesion,
  verificarTokenSesion,
} from '@/lib/sessionToken';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DURACION_TURNO_SEG = 12 * 60 * 60; // 12 horas
const MAX_INTENTOS = 5;
const BLOQUEO_MS = 15 * 60 * 1000; // 15 minutos

const intentosMostrador = new Map<string, { fallos: number; bloqueadoHasta: number }>();

function claveIntento(req: NextRequest, storeId: string): string {
  const ip =
    req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip')?.trim() ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'local';
  return `${storeId}:${ip}`;
}

export async function GET(req: NextRequest) {
  const storeId = req.nextUrl.searchParams.get('storeId')?.trim();
  if (!storeId || !UUID_RE.test(storeId)) {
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

    if (!UUID_RE.test(storeId) || !pinIngresado) {
      return NextResponse.json({ error: 'Tienda o PIN inválidos.' }, { status: 400 });
    }

    const key = claveIntento(req, storeId);
    const ahora = Date.now();
    const estado = intentosMostrador.get(key);
    if (estado && estado.bloqueadoHasta > ahora) {
      const seg = Math.ceil((estado.bloqueadoHasta - ahora) / 1000);
      return NextResponse.json(
        { error: `Demasiados intentos fallidos. Espera ${seg}s.` },
        { status: 429 }
      );
    }

    const { data: tienda, error } = await supabaseAdmin
      .from('stores')
      .select('id, owner_id, cashier_access_pin, verification_status')
      .eq('id', storeId)
      .maybeSingle();

    if (error || !tienda) {
      return NextResponse.json({ error: 'Tienda no encontrada.' }, { status: 404 });
    }

    const isSuspended = String(tienda.verification_status || '').toUpperCase() === 'SUSPENDED';

    if (tienda.owner_id) {
      const { data: ownerProf } = await supabaseAdmin
        .from('profiles')
        .select('is_blocked')
        .eq('id', tienda.owner_id)
        .maybeSingle();
      if (ownerProf?.is_blocked && !isSuspended) {
        return NextResponse.json(
          { error: 'La cuenta de este comercio se encuentra suspendida.' },
          { status: 403 }
        );
      }
    }

    const pinReal = String(tienda.cashier_access_pin || '').trim();
    if (!pinReal || pinReal.length < 4) {
      return NextResponse.json(
        { error: 'El comercio aún no ha configurado un PIN válido de Mostrador.' },
        { status: 403 }
      );
    }
    if (!compararSeguro(pinIngresado, pinReal)) {
      const fallos = (estado?.fallos || 0) + 1;
      const bloqueadoHasta = fallos >= MAX_INTENTOS ? ahora + BLOQUEO_MS : 0;
      if (intentosMostrador.size > 5000) intentosMostrador.clear();
      intentosMostrador.set(key, { fallos, bloqueadoHasta });

      const restantes = Math.max(0, MAX_INTENTOS - fallos);
      return NextResponse.json(
        {
          error:
            restantes > 0
              ? `PIN incorrecto. Te quedan ${restantes} intentos.`
              : 'Mostrador bloqueado por 15 minutos por intentos fallidos.',
        },
        { status: restantes > 0 ? 401 : 429 }
      );
    }

    intentosMostrador.delete(key);

    const token = crearTokenSesion({ role: 'mostrador', storeId: tienda.id }, DURACION_TURNO_SEG);
    const res = NextResponse.json({ authenticated: true, suspended: isSuspended });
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
