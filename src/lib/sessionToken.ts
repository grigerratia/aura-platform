// Firma y verificación HMAC-SHA256 para cookies HttpOnly de Master y Mostrador.
import crypto from 'crypto';

export const COOKIE_MASTER = 'aura_master_session';
export const COOKIE_MOSTRADOR = 'aura_mostrador_session';

function obtenerSecretoFirma(): string {
  const secreto = process.env.SESSION_SIGNING_SECRET?.trim();
  if (secreto) return secreto;

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      '[Aura Seguridad] Falta SESSION_SIGNING_SECRET en producción. Configúralo como secreto independiente.'
    );
  }

  return 'aura-dev-signing-secret-solo-local';
}

export function crearTokenSesion(datos: Record<string, unknown>, duracionSegundos: number): string {
  const payload = {
    ...datos,
    exp: Date.now() + duracionSegundos * 1000,
  };
  const cuerpo = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const firma = crypto
    .createHmac('sha256', obtenerSecretoFirma())
    .update(cuerpo, 'utf8')
    .digest('hex');

  return `${cuerpo}.${firma}`;
}

export function verificarTokenSesion<T extends Record<string, unknown>>(
  token?: string | null
): (T & { exp: number }) | null {
  if (!token || !token.includes('.')) return null;

  const [cuerpo, firmaRecibida] = token.split('.');
  if (!cuerpo || !firmaRecibida) return null;

  try {
    const firmaEsperada = crypto
      .createHmac('sha256', obtenerSecretoFirma())
      .update(cuerpo, 'utf8')
      .digest('hex');

    const bufRecibida = Buffer.from(firmaRecibida, 'utf8');
    const bufEsperada = Buffer.from(firmaEsperada, 'utf8');
    if (bufRecibida.length !== bufEsperada.length) return null;
    if (!crypto.timingSafeEqual(bufRecibida, bufEsperada)) return null;

    const decodificado = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8'));
    if (typeof decodificado?.exp !== 'number' || decodificado.exp <= Date.now()) {
      return null;
    }
    return decodificado as T & { exp: number };
  } catch {
    return null;
  }
}

export function compararSeguro(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
