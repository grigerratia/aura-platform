import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizePublicStore } from '@/lib/storeStatus';
import { computePhaseAmountUsd, STORE_FULL_RATE } from '@/lib/spidi';

const root = process.cwd();

test('sanitizePublicStore strips private secrets and exposes has_spidi_split boolean', () => {
  const raw = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Tienda Demo',
    slug: 'tienda-demo',
    cashier_access_pin: '9988',
    rif: 'J-40123456-7',
    rif_or_id_number: 'J-40123456-7',
    pago_movil_info: { phone: '04121234567' },
    spidi_recipient_agreement_id: 'rcv_live_abc123',
    spidi_partner_id: 'prt_123',
    spidi_bank_account_id: 'bnk_123',
    spidi_short_name: 'demo',
    ad_credits_usd: 50,
  };

  const sanitized = sanitizePublicStore(raw) as unknown as Record<string, unknown>;
  assert.equal(sanitized.has_spidi_split, true);
  assert.equal(sanitized.cashier_access_pin, undefined);
  assert.equal(sanitized.rif, undefined);
  assert.equal(sanitized.rif_or_id_number, undefined);
  assert.equal(sanitized.pago_movil_info, undefined);
  assert.equal(sanitized.spidi_recipient_agreement_id, undefined);
  assert.equal(sanitized.spidi_partner_id, undefined);
  assert.equal(sanitized.ad_credits_usd, undefined);
});

test('STORE_FULL_RATE honors 100% of store price in legacy full mode', () => {
  assert.equal(STORE_FULL_RATE, 1.0);
  assert.equal(computePhaseAmountUsd(100, 'store_payment', 'full_95'), 100);
});

test('Phase 3 SQL migration closes RLS leaks, adds stock RPCs, and enforces wallet reference_key', () => {
  const sql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261221_aura_phase3_rls_stock_and_wallet_hardening.sql'),
    'utf8'
  );

  // Wallet old policies dropped + unique reference_key index
  assert.match(sql, /DROP POLICY IF EXISTS "Usuarios pueden ver sus transacciones"/);
  assert.match(sql, /DROP POLICY IF EXISTS "Inserción de transacciones de billetera"/);
  assert.match(sql, /uq_wallet_transactions_reference_key/);

  // Stores column-level privacy for cashier_access_pin & spidi_recipient_agreement_id
  assert.match(sql, /'cashier_access_pin'/);
  assert.match(sql, /REVOKE SELECT ON public\.stores FROM anon, authenticated/);

  // Reservations private RLS + atomic stock RPCs
  assert.match(sql, /CREATE POLICY "Lectura privada de reservas"/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.reserve_store_product_stock/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.restore_store_product_stock/);

  // Storage SVG XSS removal
  assert.doesNotMatch(sql, /image\/svg\+xml/);
  assert.match(sql, /UPDATE storage\.buckets/);

  // Circulos auto-expiration & price validation trigger
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.validate_and_clean_circulo_group/);
});

test('Public pages sanitize stores and LAUNCH_ROADMAP points to /api/spidi/webhook', () => {
  const shopPage = fs.readFileSync(path.join(root, 'src/app/[shop]/page.tsx'), 'utf8');
  const productPage = fs.readFileSync(path.join(root, 'src/app/producto/[id]/page.tsx'), 'utf8');
  const roadmap = fs.readFileSync(path.join(root, 'LAUNCH_ROADMAP.md'), 'utf8');

  assert.match(shopPage, /sanitizePublicStore/);
  assert.match(productPage, /sanitizePublicStore/);
  assert.match(productPage, /has_spidi_split/);
  assert.match(roadmap, /https:\/\/aura\.grigerdev\.com\/api\/spidi\/webhook/);
});
