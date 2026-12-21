import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://aura.grigerdev.com').replace(
    /\/+$/,
    ''
  );

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/master',
          '/mostrador/',
          '/negocios/dashboard',
          '/auth/',
          '/pago-exitoso',
          '/pago-fallido',
          '/perfil',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
