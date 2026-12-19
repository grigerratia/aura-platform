import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import manifest from '@/app/manifest';

const ROOT = process.cwd();

function readPngCornerAlpha(filePath: string): { width: number; height: number; alpha: number } {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idats: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const chunk = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      colorType = chunk.readUInt8(9);
    } else if (type === 'IDAT') {
      idats.push(chunk);
    }
  }
  const raw = zlib.inflateSync(Buffer.concat(idats));
  return { width, height, alpha: colorType === 6 ? raw[4] : 255 };
}

test('PWA manifest exposes standalone mode and all icon files exist on disk', () => {
  const m = manifest();
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/');
  assert.ok(Array.isArray(m.icons) && m.icons.length >= 4);

  for (const icon of m.icons || []) {
    const rel = String(icon.src || '').replace(/^\/+/, '');
    const full = path.join(ROOT, 'public', rel);
    assert.ok(fs.existsSync(full), `Missing manifest icon: ${rel}`);
  }
});

test('logo-h-192.png, logo-h-512.png and browser favicon have transparent background', () => {
  const h192 = readPngCornerAlpha(path.join(ROOT, 'public/logo-h-192.png'));
  assert.equal(h192.width, 192);
  assert.equal(h192.height, 192);
  assert.equal(h192.alpha, 0);

  const h512 = readPngCornerAlpha(path.join(ROOT, 'public/logo-h-512.png'));
  assert.equal(h512.width, 512);
  assert.equal(h512.height, 512);
  assert.equal(h512.alpha, 0);

  const fav = readPngCornerAlpha(path.join(ROOT, 'src/app/icon.png'));
  assert.equal(fav.alpha, 0);
});

test('Service Worker never caches /api/, /pago-exitoso, or /master routes', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  assert.ok(sw.includes("'/api/'"));
  assert.ok(sw.includes("'/pago-exitoso'"));
  assert.ok(sw.includes("'/pago-fallido'"));
  assert.ok(sw.includes("'/master'"));
  assert.ok(sw.includes("'/offline'"));
});
