import type { Store } from '@/types';

export type NormalizedStoreStatus = 'verified' | 'pending' | 'suspended' | 'draft';

/**
 * Columnas públicas seguras de `public.stores` permitidas para consultas desde el cliente
 * después del revocado de columnas privadas (Fase 3 RLS).
 */
export const PUBLIC_STORE_COLUMNS =
  'id, name, slug, owner_id, owner_whatsapp, description, category, city, zone, sector_zone, address, reference_point, schedule, badges, has_delivery, latitude, longitude, rating, reviews_count, plan_tier, subscription_status, verification_status, encargo_quota_used, logo_url, banner_url, storefront_photo_url, instagram_handle, created_at';

/**
 * Elimina columnas sensibles en servidor antes de serializar una tienda hacia Client Components.
 */
export function sanitizePublicStore(raw: Record<string, unknown>): Store {
  const clean: Record<string, unknown> = { ...raw };
  clean.has_spidi_split = Boolean(raw.has_spidi_split || raw.spidi_recipient_agreement_id);
  delete clean.cashier_access_pin;
  delete clean.rif;
  delete clean.rif_or_id_number;
  delete clean.ad_credits_usd;
  delete clean.special_plan;
  delete clean.aura_plan_id;
  delete clean.encargo_quota_used;
  delete clean.pago_movil_info;
  delete clean.spidi_recipient_agreement_id;
  delete clean.spidi_partner_id;
  delete clean.spidi_bank_account_id;
  delete clean.spidi_short_name;
  delete clean.spidi_onboarded_at;
  return clean as unknown as Store;
}

export function isStoreVerified(store?: Record<string, any> | null): boolean {
  if (!store) return false;
  const raw = String(store.verification_status || '').trim().toUpperCase();
  if (raw) {
    return raw === 'VERIFIED' || raw === 'APPROVED';
  }
  return store.is_verified === true;
}

export function getStoreStatusInfo(store?: Record<string, any> | null): {
  key: NormalizedStoreStatus;
  label: string;
  tone: 'ok' | 'warn' | 'err' | 'muted';
} {
  const raw = String(store?.verification_status || '').trim().toUpperCase();
  if (raw === 'SUSPENDED' || raw === 'REJECTED') {
    return { key: 'suspended', label: 'Pausada', tone: 'err' };
  }
  if (raw === 'PENDING_REVIEW') {
    return { key: 'pending', label: 'En revisión', tone: 'warn' };
  }
  if (raw === 'DRAFT_UNVERIFIED') {
    return { key: 'draft', label: 'Sin verificar', tone: 'muted' };
  }
  if (isStoreVerified(store)) {
    return { key: 'verified', label: 'Verificada', tone: 'ok' };
  }
  return { key: 'draft', label: 'Sin verificar', tone: 'muted' };
}
