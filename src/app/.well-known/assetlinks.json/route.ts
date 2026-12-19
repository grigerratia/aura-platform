import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Digital Asset Links para Google Play Store (TWA / Bubblewrap).
 * Configura en Vercel Environment Variables cuando generes el paquete Android:
 * - TWA_PACKAGE_NAME (ej. ve.com.aura.app)
 * - TWA_SHA256_FINGERPRINTS (uno o varios separados por coma desde Play Console -> App Integrity)
 */
export async function GET() {
  const packageName = (process.env.TWA_PACKAGE_NAME || '').trim();
  const fingerprints = (process.env.TWA_SHA256_FINGERPRINTS || '')
    .split(',')
    .map((fp) => fp.trim())
    .filter(Boolean);

  const payload =
    packageName && fingerprints.length > 0
      ? [
          {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: {
              namespace: 'android_app',
              package_name: packageName,
              sha256_cert_fingerprints: fingerprints,
            },
          },
        ]
      : [];

  return NextResponse.json(payload, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
}
