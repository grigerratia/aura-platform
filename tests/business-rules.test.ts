import test from 'node:test';
import assert from 'node:assert/strict';
import {
  crearTokenSesion,
  verificarTokenSesion,
  compararSeguro,
} from '@/lib/sessionToken';
import {
  resolveAuraLevel,
  getReservationPointsDelta,
  AURA_POINT_RULES,
} from '@/lib/auraPoints';
import {
  getEffectiveProduct,
  hasActiveFlashDiscount,
  storeMatchesCity,
} from '@/lib/flashDeals';
import { buildWhatsAppUrl } from '@/lib/currency';

test('sessionToken signs, verifies, rejects tampered and expired tokens', () => {
  const token = crearTokenSesion({ role: 'master', actor: 'hq' }, 60);
  const verified = verificarTokenSesion<{ role: string; actor: string }>(token);
  assert.ok(verified);
  assert.equal(verified?.role, 'master');
  assert.equal(verified?.actor, 'hq');

  // Tampered payload
  const [body, sig] = token.split('.');
  const fakeBody = Buffer.from(JSON.stringify({ role: 'master', exp: Date.now() + 999999 })).toString('base64url');
  assert.equal(verificarTokenSesion(`${fakeBody}.${sig}`), null);

  // Tampered signature
  assert.equal(verificarTokenSesion(`${body}.${sig.slice(0, -2)}00`), null);

  // Expired token
  const expired = crearTokenSesion({ role: 'mostrador' }, -10);
  assert.equal(verificarTokenSesion(expired), null);

  assert.equal(compararSeguro('abc123', 'abc123'), true);
  assert.equal(compararSeguro('abc123', 'abc124'), false);
});

test('resolveAuraLevel and getReservationPointsDelta enforce level caps and point rules', () => {
  const bronce = resolveAuraLevel(0);
  assert.equal(bronce.key, 'bronce');
  assert.equal(bronce.maxActive3hReservations, 1);
  assert.equal(bronce.maxEncargoPerDay, 2);

  const plata = resolveAuraLevel(120);
  assert.equal(plata.key, 'plata');
  assert.equal(plata.maxActive3hReservations, 2);
  assert.equal(plata.maxEncargoPerDay, 4);

  const platino = resolveAuraLevel(850);
  assert.equal(platino.key, 'platino');
  assert.equal(platino.maxActive3hReservations, 5);
  assert.equal(platino.maxEncargoPerDay, 10);

  assert.equal(getReservationPointsDelta({ payment_type: 'retiro_3h' }), AURA_POINT_RULES.PURCHASE_3H);
  assert.equal(getReservationPointsDelta({ spidi_split_status: 'paid' }), AURA_POINT_RULES.PURCHASE_SPIDI);
  assert.equal(getReservationPointsDelta({ aura_fee_mode: 'circulos' }), AURA_POINT_RULES.PURCHASE_CIRCULO);
});

test('getEffectiveProduct reverts expired flash deals to regular price', () => {
  const pastIso = new Date(Date.now() - 60_000).toISOString();
  const futureIso = new Date(Date.now() + 3_600_000).toISOString();

  const expiredProduct: any = {
    id: 'p1',
    name: 'Zapatos Flash',
    price: 24,
    aura_price_usd: 24,
    regular_price_usd: 30,
    discount_percent: 20,
    has_discount: true,
    is_clearance: true,
    discount_ends_at: pastIso,
  };

  assert.equal(hasActiveFlashDiscount(expiredProduct), false);
  const reverted = getEffectiveProduct(expiredProduct);
  assert.equal(reverted.price, 30);
  assert.equal(reverted.aura_price_usd, 30);
  assert.equal(reverted.has_discount, false);
  assert.equal(reverted.discount_percent, 0);

  const activeProduct: any = { ...expiredProduct, discount_ends_at: futureIso };
  assert.equal(hasActiveFlashDiscount(activeProduct), true);
  assert.equal(getEffectiveProduct(activeProduct).price, 24);
});

test('storeMatchesCity handles accents and Todas wildcard', () => {
  assert.equal(storeMatchesCity({ city: 'Cumaná' } as any, 'cumana'), true);
  assert.equal(storeMatchesCity({ city: 'Carúpano' } as any, 'Todas'), true);
  assert.equal(storeMatchesCity({ city: 'Carúpano' } as any, 'Cumaná'), false);
});

test('buildWhatsAppUrl returns null for empty/invalid phones and valid URL for VE phones', () => {
  assert.equal(buildWhatsAppUrl(''), null);
  assert.equal(buildWhatsAppUrl('123'), null);
  assert.equal(
    buildWhatsAppUrl('0412-555-1234', 'Hola Aura'),
    'https://wa.me/584125551234?text=Hola%20Aura'
  );
});
