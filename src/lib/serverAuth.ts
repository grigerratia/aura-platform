import { NextRequest } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export async function getServerAuthUser(req: NextRequest): Promise<User | null> {
  const authHeader =
    req.headers.get('authorization') || req.headers.get('Authorization') || '';

  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const { data, error } = await supabaseAdmin.auth.getUser(token);
        if (!error && data?.user) {
          return data.user;
        }
      } catch {}
    }
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user || null;
  } catch {
    return null;
  }
}
