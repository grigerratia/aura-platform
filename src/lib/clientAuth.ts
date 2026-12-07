'use client';

import { supabase } from '@/lib/supabase';

export async function getAuthHeaders(
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }
  } catch {}
  return headers;
}

export function purgeClientUserCache(): void {
  if (typeof window === 'undefined') return;
  const keysToRemove = [
    'aura_active_reservation',
    'aura_active_reservations_list',
    'aura_completed_tickets',
    'aura_customer_phone',
    'aura_customer_name',
    'aura_trust_score',
    'aura_last_user_id',
    'aura_megaphone_state',
  ];
  for (const key of keysToRemove) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
}
