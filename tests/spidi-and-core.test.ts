import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  verifySpidiWebhookSignature,
  computePhaseAmountUsd,
  computeSplitBreakdownUsd,
  computeCirculoAuraFeeUsd,
  validateSpidiAmountAndCurrency,
  parseSpidiTimestampMs,
} from '@/lib/spidi';
import { formatVenezuelaWhatsApp, buildWhatsAppUrl } from '@/lib/currency';
import { isStoreVerified, getStoreStatusInfo } from '@/lib/storeStatus';
import { generateQRMatrix } from '@/lib/qrCode';
import { DEFAULT_EFFECTIVE_PRICING } from '@/lib/pricingConfig';

function signWebhook(rawBody: string, timestamp: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
}

test('SPIDI webhook signature accepts valid fresh timestamp and rejects stale replay', () => {
  const secret = 'test_webhook_secret_123';
  const rawBody = JSON.stringify({ event: 'payment_session.paid', data: { session_id: 'ses_1' } });
  const freshTs = String(Math.floor(Date.now() / 1000));
  const freshSig = signWebhook(rawBody, freshTs, secret);

  assert.equal(verifySpidiWebhookSignature(rawBody, freshTs, freshSig, secret), true);
  assert.equal(verifySpidiWebhookSignature(rawBody, freshTs, 'deadbeef', secret), false);

  // Replay attack: 10 minutes old
  const staleTs = String(Math.floor(Date.now() / 1000) - 600);
  const staleSig = signWebhook(rawBody, staleTs, secret);
  assert.equal(
    verifySpidiWebhookSignature(rawBody, staleTs, staleSig, secret),
    false,
    'Stale webhook timestamp (> 5 min) must be rejected against replay attacks'
  );

  // Future timestamp: 10 minutes ahead
  const futureTs = String(Math.floor(Date.now() / 1000) + 600);
  const futureSig = signWebhook(rawBody, futureTs, secret);
  assert.equal(
    verifySpidiWebhookSignature(rawBody, futureTs, futureSig, secret),
    false,
    'Far-future webhook timestamp (> 5 min) must be rejected'
  );
});

test('SPIDI computePhaseAmountUsd enforces $0.50 floor on aura_fee', () => {
  assert.equal(computePhaseAmountUsd(10, 'aura_fee'), 0.5);
  assert.equal(computePhaseAmountUsd(100, 'aura_fee'), 4.0);
});

test('SPIDI split breakdown keeps 100% store price and caps Aura fee', () => {
  const dep = computeSplitBreakdownUsd(100, 'deposit_35', DEFAULT_EFFECTIVE_PRICING);
  assert.equal(dep.storeAmountUsd, 30);
  assert.equal(dep.auraFeeUsd, 4);
  assert.equal(dep.totalUsd, 34);
  assert.equal(dep.remainingBalanceUsd, 70);

  const full = computeSplitBreakdownUsd(100, 'full_100', DEFAULT_EFFECTIVE_PRICING);
  assert.equal(full.storeAmountUsd, 100);
  assert.equal(full.auraFeeUsd, 4);
  assert.equal(full.totalUsd, 104);
  assert.equal(full.remainingBalanceUsd, 0);

  const cap = computeSplitBreakdownUsd(1000, 'full_100', DEFAULT_EFFECTIVE_PRICING);
  assert.equal(cap.auraFeeUsd, 25);

  assert.equal(computeCirculoAuraFeeUsd(10, DEFAULT_EFFECTIVE_PRICING), 0.5);
  assert.equal(computeCirculoAuraFeeUsd(200, DEFAULT_EFFECTIVE_PRICING), 6);
});

test('storeStatus prioritizes explicit verification_status over legacy is_verified', () => {
  assert.equal(isStoreVerified({ verification_status: 'DRAFT_UNVERIFIED', is_verified: true }), false);
  assert.equal(isStoreVerified({ verification_status: 'PENDING_REVIEW', is_verified: true }), false);
  assert.equal(isStoreVerified({ verification_status: 'SUSPENDED', is_verified: true }), false);
  assert.equal(isStoreVerified({ verification_status: 'VERIFIED' }), true);
  assert.equal(getStoreStatusInfo({ verification_status: 'DRAFT_UNVERIFIED', is_verified: true }).key, 'draft');
  assert.equal(getStoreStatusInfo({ verification_status: 'PENDING_REVIEW', is_verified: true }).key, 'pending');
});

test('generateQRMatrix safely handles whitespace-only input without crashing', () => {
  const matrix = generateQRMatrix('   ');
  assert.ok(Array.isArray(matrix) && matrix.length > 0);
});

test('validateSpidiAmountAndCurrency rejects underpayment and non-USD currency', () => {
  assert.equal(
    validateSpidiAmountAndCurrency({ remoteAmount: 34, remoteCurrency: 'USD', expectedAmountUsd: 34 }).ok,
    true
  );
  assert.equal(
    validateSpidiAmountAndCurrency({ remoteAmount: 33.99, remoteCurrency: 'USD', expectedAmountUsd: 34 }).ok,
    true
  );
  assert.equal(
    validateSpidiAmountAndCurrency({ remoteAmount: 10, remoteCurrency: 'USD', expectedAmountUsd: 34 }).ok,
    false
  );
  assert.equal(
    validateSpidiAmountAndCurrency({ remoteAmount: 34, remoteCurrency: 'VES', expectedAmountUsd: 34 }).ok,
    false
  );
});

test('parseSpidiTimestampMs handles Unix seconds, milliseconds, and ISO strings', () => {
  const nowSec = Math.floor(Date.now() / 1000);
  assert.equal(parseSpidiTimestampMs(String(nowSec)), nowSec * 1000);
  const nowMs = Date.now();
  assert.equal(parseSpidiTimestampMs(String(nowMs)), nowMs);
  assert.ok(parseSpidiTimestampMs(new Date().toISOString()) !== null);
  assert.equal(parseSpidiTimestampMs('not-a-date'), null);
});

test('formatVenezuelaWhatsApp normalizes Venezuelan numbers cleanly', () => {
  assert.equal(formatVenezuelaWhatsApp('0414-123-4567'), '584141234567');
  assert.equal(formatVenezuelaWhatsApp('+58 412 9876543'), '584129876543');
  assert.equal(formatVenezuelaWhatsApp('5804241234567'), '584241234567');
  assert.equal(formatVenezuelaWhatsApp('4141234567'), '584141234567');
  assert.equal(formatVenezuelaWhatsApp(''), '');
  assert.equal(formatVenezuelaWhatsApp('12345'), '');
  assert.equal(buildWhatsAppUrl('04141234567', 'Hola'), 'https://wa.me/584141234567?text=Hola');
  assert.equal(buildWhatsAppUrl('', 'Hola'), null);
});
