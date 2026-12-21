import { NextRequest, NextResponse } from 'next/server';
import {
  COOKIE_MASTER,
  compararSeguro,
  crearTokenSesion,
  verificarTokenSesion,
} from '@/lib/sessionToken';

const DURACION_MASTER_SEG = 8 * 60 * 60; // 8 horas
const BLOQUEO_MS = 5 * 60 * 1000; // 5 minutos tras 3 fallos
const intentosPorIp = new Map<string, { intentos: number; bloqueadoHasta: number }>();

function obtenerCredencialesMaster() {
  const llave = process.env.MASTER_VAULT_KEY;
  const pin = process.env.MASTER_VAULT_PIN;

  if (llave && pin) return { llave, pin };

  if (process.env.NODE_ENV === 'production') {
    return null;
  }

  return {
    llave: llave || 'AURA-HQ-2026-CUMANA-MASTER-KEY',
    pin: pin || '882026',
  };
}

function obtenerIpCliente(req: NextRequest): string {
  return (
    req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip')?.trim() ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'local'
  );
}

export async function GET(req: NextRequest) {
  const token = req.cookies.get(COOKIE_MASTER)?.value;
  const sesion = verificarTokenSesion<{ role: string }>(token);
  return NextResponse.json({ authenticated: Boolean(sesion && sesion.role === 'master') });
}

export async function POST(req: NextRequest) {
  try {
    const credenciales = obtenerCredencialesMaster();
    if (!credenciales) {
      return NextResponse.json(
        { error: 'Faltan MASTER_VAULT_KEY y MASTER_VAULT_PIN en el servidor.' },
        { status: 503 }
      );
    }

    const ip = obtenerIpCliente(req);
    const registro = intentosPorIp.get(ip) || { intentos: 0, bloqueadoHasta: 0 };

    if (registro.bloqueadoHasta > Date.now()) {
      const segundos = Math.ceil((registro.bloqueadoHasta - Date.now()) / 1000);
      return NextResponse.json(
        {
          error: 'Terminal bloqueada temporalmente por intentos fallidos.',
          lockoutSeconds: segundos,
        },
        { status: 429 }
      );
    }

    const body = await req.json();
    const llaveIngresada = String(body?.vaultKey || '').trim();
    const pinIngresado = String(body?.vaultPin || '').trim();

    const llaveValida = compararSeguro(llaveIngresada, credenciales.llave);
    const pinValido = compararSeguro(pinIngresado, credenciales.pin);

    if (!llaveValida || !pinValido) {
      const nuevosIntentos = registro.intentos + 1;
      if (nuevosIntentos >= 3) {
        intentosPorIp.set(ip, { intentos: 0, bloqueadoHasta: Date.now() + BLOQUEO_MS });
        return NextResponse.json(
          {
            error: 'Demasiados intentos fallidos. Terminal bloqueada por 5 minutos.',
            lockoutSeconds: Math.ceil(BLOQUEO_MS / 1000),
          },
          { status: 429 }
        );
      }

      intentosPorIp.set(ip, { intentos: nuevosIntentos, bloqueadoHasta: 0 });
      return NextResponse.json(
        { error: `Credenciales incorrectas. Intentos restantes: ${3 - nuevosIntentos}` },
        { status: 401 }
      );
    }

    intentosPorIp.delete(ip);

    const token = crearTokenSesion({ role: 'master' }, DURACION_MASTER_SEG);
    const res = NextResponse.json({ authenticated: true });
    res.cookies.set(COOKIE_MASTER, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: DURACION_MASTER_SEG,
    });
    return res;
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al autenticar bóveda.' }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(COOKIE_MASTER, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return res;
}
