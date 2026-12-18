export type NormalizedStoreStatus = 'verified' | 'pending' | 'suspended' | 'draft';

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
