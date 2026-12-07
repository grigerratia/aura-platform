// Cliente Supabase exclusivo de servidor (API Routes / Server Actions).
// Nunca importar este archivo desde componentes 'use client'.
import { createClient } from '@supabase/supabase-js';

const urlSupabase = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const claveServicio = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const claveAnonima = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();

function detectServiceRoleStatus(): { ok: boolean; reason: string | null } {
  if (!claveServicio) {
    return {
      ok: false,
      reason: 'Falta SUPABASE_SERVICE_ROLE_KEY en el entorno del servidor (Vercel / .env.local).',
    };
  }
  if (claveAnonima && claveServicio === claveAnonima) {
    return {
      ok: false,
      reason: 'SUPABASE_SERVICE_ROLE_KEY coincide con NEXT_PUBLIC_SUPABASE_ANON_KEY. Usa la clave service_role/secret.',
    };
  }
  // Si es un JWT clásico de Supabase, confirmar que el claim role sea service_role
  if (claveServicio.split('.').length === 3) {
    try {
      const payload = JSON.parse(
        Buffer.from(claveServicio.split('.')[1], 'base64url').toString('utf8')
      ) as { role?: string };
      if (payload?.role && payload.role !== 'service_role') {
        return {
          ok: false,
          reason: `SUPABASE_SERVICE_ROLE_KEY tiene rol "${payload.role}" en lugar de "service_role".`,
        };
      }
    } catch {}
  }
  return { ok: true, reason: null };
}

export const supabaseAdminStatus = detectServiceRoleStatus();

if (!supabaseAdminStatus.ok && process.env.NODE_ENV !== 'test') {
  console.error('[Aura Seguridad]', supabaseAdminStatus.reason);
}

export const supabaseAdmin = createClient(
  urlSupabase,
  claveServicio || claveAnonima,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  }
);
