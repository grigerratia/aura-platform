import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  'supabase/migrations/20261218_aura_security_hardening_phase2_and_spidi_prod.sql'
);

test('Phase 2 SQL migration contains required atomic RPCs, RLS policies, and dynamic Circulo trigger', () => {
  const sql = fs.readFileSync(MIGRATION_PATH, 'utf8');

  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.debit_wallet_atomic/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.credit_wallet_atomic/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.award_aura_points_atomic/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.debit_wallet_atomic.*FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /DROP INDEX IF EXISTS public\.uq_spidi_transactions_active_pin_phase/i);
  assert.match(sql, /uq_spidi_transactions_active_reservation_phase/i);
  assert.match(sql, /recipient_accreditation_status/i);
  assert.match(sql, /wallet_transactions_type_check/i);
  assert.match(sql, /'master_refund'/i);
  assert.match(sql, /protect_profile_sensitive_columns/i);
  assert.match(sql, /protect_store_sensitive_columns/i);
  assert.match(sql, /protect_reservation_sensitive_columns/i);
  assert.match(sql, /FROM public\.aura_platform_settings/i);
  assert.match(sql, /FOR UPDATE/i);
});
