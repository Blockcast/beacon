// BLO-61392: path selection + admission in real Chromium, against the built dist.
// Cases: native, IWA fallback, HTTP fallback, consent denied, bad signature.
//   npm run build && npm --prefix tests/compat install && node tests/compat/admission.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import playwright from 'playwright';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist');
const files = { '/index.html': ['text/html', '<!doctype html><title>t</title>'], '/gateway.js': ['text/javascript', readFileSync(join(dist, 'gateway.js'))] };
const server = http.createServer((req, res) => {
  const f = files[req.url];
  res.writeHead(f ? 200 : 404, f ? { 'content-type': f[0] } : {}).end(f?.[1]);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const cfg = { group: '232.1.1.66', port: 8000, source: '192.0.2.10', consume: 'bytes' };
const cases = [
  { name: 'native', setup: 'native', consent: true, valid: true, want: { path: 'native', transport: 'ip-multicast' }, joins: ['native'] },
  { name: 'iwa', setup: 'iwa', consent: true, valid: true, want: { path: 'iwa', transport: 'ip-multicast' }, joins: ['iwa'] },
  { name: 'http', setup: 'none', consent: true, valid: true, want: { path: 'http', transport: 'http', reason: 'no-provider' }, joins: [] },
  { name: 'consent denied', setup: 'native', consent: false, valid: true, want: { path: 'http', transport: 'http', reason: 'consent-denied' }, joins: [] },
  { name: 'bad signature', setup: 'iwa', consent: true, valid: false, want: { path: 'http', transport: 'http', reason: 'manifest-invalid' }, joins: [] },
];

const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  for (const c of cases) {
    const page = await browser.newPage();
    await page.goto(`${origin}/index.html`);
    const got = await page.evaluate(async ({ c, cfg }) => {
      const { createAdmittedRouteGateway } = await import('/gateway.js');
      const joins = [];
      const scope = {};
      if (c.setup === 'native') scope.MulticastReceiver = class {
        opened = Promise.resolve({ readable: new ReadableStream({ start() {} }) });
        closed = new Promise(() => {});
        constructor() { joins.push('native'); }
        async close() {}
      };
      if (c.setup === 'iwa') scope.multicast = { async subscribe() { joins.push('iwa'); return { addEventListener() {}, removeEventListener() {}, async unsubscribe() {} }; } };
      const events = [];
      const g = createAdmittedRouteGateway({ consent: () => c.consent, manifestValid: () => c.valid, onSession: (e) => events.push(e) }, scope);
      let error;
      await g.subscribe(cfg).catch((e) => { error = e.code; });
      return { events, joins, error };
    }, { c, cfg });
    assert.deepEqual(got.events, [c.want], c.name);
    assert.deepEqual(got.joins, c.joins, `${c.name}: joins`);
    assert.equal(got.error === undefined, c.want.path !== 'http', `${c.name}: rejection`);
    console.log(`ok - ${c.name}`);
    await page.close();
  }
} finally { await browser.close(); server.close(); }
