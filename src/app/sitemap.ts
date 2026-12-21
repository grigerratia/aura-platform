import type { MetadataRoute } from 'next';
import { supabaseAdmin, supabaseAdminStatus } from '@/lib/supabaseAdmin';
import { isStoreVerified } from '@/lib/storeStatus';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://aura.grigerdev.com').replace(
    /\/+$/,
    ''
  );
  const now = new Date();

  const entries: MetadataRoute.Sitemap = [
    { url: baseUrl, lastModified: now, changeFrequency: 'hourly', priority: 1.0 },
    { url: `${baseUrl}/negocios/registro`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${baseUrl}/terminos`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${baseUrl}/privacidad`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
  ];

  if (supabaseAdminStatus.ok) {
    try {
      const { data: stores } = await supabaseAdmin
        .from('stores')
        .select('slug, verification_status, created_at')
        .limit(300);

      for (const s of stores || []) {
        if (s.slug && isStoreVerified(s)) {
          entries.push({
            url: `${baseUrl}/${s.slug}`,
            lastModified: s.created_at ? new Date(s.created_at) : now,
            changeFrequency: 'daily',
            priority: 0.8,
          });
        }
      }
    } catch {
      // Mantener sitemap base si no hay red en tiempo de compilación
    }
  }

  return entries;
}
