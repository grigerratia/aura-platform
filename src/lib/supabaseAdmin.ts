// Cliente Supabase exclusivo de servidor (API Routes / Server Actions).
// Nunca importar este archivo desde componentes 'use client'.
import { createClient } from '@supabase/supabase-js';

const urlSupabase = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const claveServicio = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const claveAnonima = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

if (!claveServicio && process.env.NODE_ENV !== 'test') {
  console.warn(
    '[Aura Seguridad] Falta SUPABASE_SERVICE_ROLE_KEY en el entorno. ' +
      'Agrégala en .env.local y Vercel antes de cerrar las políticas RLS.'
  );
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
