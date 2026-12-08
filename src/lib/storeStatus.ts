export type NormalizedStoreStatus = 'verified' | 'pending' | 'suspended' | 'draft';

export function isStoreVerified(store?: Record<string, any> | null): boolean {
  if (!store) return false;
  const raw = String(store.verification_status || '').toUpperCase();
  if (raw === 'SUSPENDED' || raw === 'REJECTED') return false;
  return Boolean(store.is_verified === true || raw === 'VERIFIED' || raw === 'APPROVED');
}

export function getStoreStatusInfo(store?: Record<string, any> | null): {
  key: NormalizedStoreStatus;
  label: string;
  tone: 'ok' | 'warn' | 'err' | 'muted';
} {
  const raw = String(store?.verification_status || '').toUpperCase();
  if (raw === 'SUSPENDED' || raw === 'REJECTED') {
    return { key: 'suspended', label: 'Pausada', tone: 'err' };
  }
  if (isStoreVerified(store)) {
    return { key: 'verified', label: 'Verificada', tone: 'ok' };
  }
  if (raw === 'PENDING_REVIEW') {
    return { key: 'pending', label: 'En revisión', tone: 'warn' };
  }
  return { key: 'draft', label: 'Sin verificar', tone: 'muted' };
}
