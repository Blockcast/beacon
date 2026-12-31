import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdmittedRouteGateway, type RouteSessionTelemetry } from './gateway.ts';

const cfg = { group: '232.1.1.66', port: 8000, source: '192.0.2.10', consume: 'bytes' };

/** A scope with a counting window.multicast and/or MulticastReceiver. */
function scope(kind: 'native' | 'iwa' | 'none') {
  const joins: string[] = [];
  const s: Record<string, unknown> = {};
  if (kind === 'native') {
    s.MulticastReceiver = class {
      opened = Promise.resolve({ readable: new ReadableStream({ start() {} }) });
      closed = new Promise(() => {});
      constructor() { joins.push('native'); }
      async close() {}
    };
  }
  if (kind === 'iwa') {
    s.multicast = {
      async subscribe() {
        joins.push('iwa');
        return { addEventListener() {}, removeEventListener() {}, async unsubscribe() {} };
      },
    };
  }
  return { s, joins };
}

function gateway(kind: 'native' | 'iwa' | 'none', consent: boolean, valid: boolean) {
  const { s, joins } = scope(kind);
  const events: RouteSessionTelemetry[] = [];
  const g = createAdmittedRouteGateway({ consent: () => consent, manifestValid: () => valid, onSession: (e) => events.push(e) }, s);
  return { g, joins, events };
}

test('native path when MulticastReceiver exists', async () => {
  const { g, joins, events } = gateway('native', true, true);
  await g.subscribe(cfg);
  assert.deepEqual(joins, ['native']);
  assert.deepEqual(events, [{ path: 'native', transport: 'ip-multicast' }]);
});

test('IWA fallback when only window.multicast exists', async () => {
  const { g, joins, events } = gateway('iwa', true, true);
  await g.subscribe({ ...cfg, origin: 'amt', discovery: 'driad' });
  assert.deepEqual(joins, ['iwa']);
  assert.deepEqual(events, [{ path: 'iwa', transport: 'amt' }]);
});

test('HTTP fallback when neither provider is installed', async () => {
  const { g, events } = gateway('none', true, true);
  await assert.rejects(g.subscribe(cfg), { code: 'capability-unsupported' });
  assert.deepEqual(events, [{ path: 'http', transport: 'http', reason: 'no-provider' }]);
});

test('consent denied: no join, HTTP telemetry', async () => {
  const { g, joins, events } = gateway('native', false, true);
  await assert.rejects(g.subscribe(cfg), { code: 'admission-denied' });
  assert.deepEqual(joins, []);
  assert.deepEqual(events, [{ path: 'http', transport: 'http', reason: 'consent-denied' }]);
});

test('bad signature: no join, HTTP telemetry', async () => {
  const { g, joins, events } = gateway('iwa', true, false);
  await assert.rejects(g.subscribe(cfg), { code: 'admission-denied' });
  assert.deepEqual(joins, []);
  assert.deepEqual(events, [{ path: 'http', transport: 'http', reason: 'manifest-invalid' }]);
});

test('a throwing check or throwing telemetry fails closed / never alters playback', async () => {
  const { s, joins } = scope('native');
  const g = createAdmittedRouteGateway({ consent: () => { throw new Error('x'); }, manifestValid: () => true, onSession() { throw new Error('t'); } }, s);
  await assert.rejects(g.subscribe(cfg), { code: 'admission-denied' });
  assert.deepEqual(joins, []);
});
