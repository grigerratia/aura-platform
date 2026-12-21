import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

test('Legal pages and Google Play compliance links exist', () => {
  const terminos = fs.readFileSync(path.join(root, 'src/app/terminos/page.tsx'), 'utf8');
  const privacidad = fs.readFileSync(path.join(root, 'src/app/privacidad/page.tsx'), 'utf8');

  assert.match(terminos, /Términos y Condiciones de Aura/);
  assert.match(terminos, /BCV/);
  assert.match(terminos, /soporte@aura\.grigerdev\.com/);
  assert.match(privacidad, /id="eliminar-cuenta"/);
  assert.match(privacidad, /soporte@aura\.grigerdev\.com/);
  assert.match(privacidad, /\/terminos/);
});

test('Registration flows require legal terms consent and block reserved legal slugs', () => {
  const buyerReg = fs.readFileSync(path.join(root, 'src/app/registro/page.tsx'), 'utf8');
  const merchantReg = fs.readFileSync(path.join(root, 'src/app/negocios/registro/page.tsx'), 'utf8');

  assert.match(buyerReg, /acceptedTerms/);
  assert.match(buyerReg, /\/terminos/);
  assert.match(buyerReg, /\/privacidad/);

  assert.match(merchantReg, /acceptedTerms/);
  assert.match(merchantReg, /'terminos'/);
  assert.match(merchantReg, /\/terminos/);
  assert.match(merchantReg, /\/privacidad/);
});

test('UGC reporting migration and APIs enforce RLS and allowlist validation', () => {
  const migration = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261221_aura_content_reports.sql'),
    'utf8'
  );
  const publicApi = fs.readFileSync(path.join(root, 'src/app/api/reports/route.ts'), 'utf8');
  const masterApi = fs.readFileSync(path.join(root, 'src/app/api/master/reports/route.ts'), 'utf8');

  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.content_reports/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(publicApi, /VALID_REASONS/);
  assert.match(publicApi, /isRateLimited/);
  assert.match(masterApi, /isMasterAuthorized/);
  assert.match(masterApi, /suspendStore/);
});
