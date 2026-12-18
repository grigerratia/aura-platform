import type { Store } from '@/types';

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

/**
 * Normaliza un número telefónico venezolano para enlaces wa.me:
 * - "0414-1234567" -> "584141234567"
 * - "+58 0414 1234567" -> "584141234567"
 * - "4141234567" -> "584141234567"
 * Devuelve "" si no tiene suficientes dígitos válidos.
 */
export function formatVenezuelaWhatsApp(raw?: string | number | null): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length < 10) return '';

  if (digits.startsWith('580') && digits.length >= 13) {
    return `58${digits.slice(3)}`;
  }
  if (digits.startsWith('58') && digits.length >= 12) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return `58${digits.slice(1)}`;
  }
  if (digits.length === 10) {
    return `58${digits}`;
  }
  return digits;
}

export function buildWhatsAppUrl(rawPhone?: string | number | null, message?: string): string | null {
  const phone = formatVenezuelaWhatsApp(rawPhone);
  if (!phone) return null;
  if (!message) return `https://wa.me/${phone}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
