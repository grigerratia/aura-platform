import { Store } from '@/types';

export function formatVes(amount: number, withDecimals = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (withDecimals) {
    return `Bs. ${safe.toLocaleString('es-VE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `Bs. ${Math.round(safe).toLocaleString('es-VE', {
    maximumFractionDigits: 0,
  })}`;
}

export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `$${safe.toFixed(2)}`;
}

export function storeAcceptsCashea(store?: Store | null): boolean {
  if (!store || !Array.isArray(store.badges)) return false;
  return store.badges.some((b) => String(b).toLowerCase().includes('cashea'));
}
