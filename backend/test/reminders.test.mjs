import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createECDH } from 'node:crypto';
import { validateSchedule, dueOccurrence } from '../src/schedule.mjs';
import { handleRequest, runScheduled } from '../src/worker.mjs';
import { validateSubscription, sendPush } from '../src/push.mjs';
import webpush from 'web-push';

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  sqlite.exec(readFileSync(new URL('../migrations/0001_reminders.sql', import.meta.url), 'utf8'));
  const DB = { prepare(sql) { return { bind(...args) { return {
    async first() { return sqlite.prepare(sql).get(...args) || null; },
    async run() { return { meta: { changes: sqlite.prepare(sql).run(...args).changes } }; }
  }; }, async all() { return { results: sqlite.prepare(sql).all() }; } }; } };
  return { sqlite, env: { DB, APP_ORIGIN: 'https://example.test', SETUP_CODE: 'a'.repeat(48), VAPID_PUBLIC_KEY: 'configured', VAPID_PRIVATE_KEY: 'configured' } };
}
const schedule = { weekday: 5, time: '17:00', timezone: 'America/Toronto' };
const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/test-device', keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') } };
function req(path, method = 'GET', body, extra = {}) {
  return new Request(`https://worker.test${path}`, { method, headers: { Origin: 'https://example.test', Authorization: `Bearer ${'b'.repeat(64)}`, 'Content-Type': 'application/json', ...extra }, body: body ? JSON.stringify(body) : undefined });
}
async function enroll(env, extra = {}) {
  return handleRequest(req('/device', 'POST', { subscription, schedule }, { 'X-Setup-Code': env.SETUP_CODE, ...extra }), env);
}
test('timezone schedule remains at 17:00 across daylight saving', () => {
  assert.equal(dueOccurrence(schedule, Date.parse('2026-12-11T22:05:00Z')), '2026-12-11');
  assert.equal(dueOccurrence(schedule, Date.parse('2026-07-10T21:05:00Z')), '2026-07-10');
  assert.equal(dueOccurrence(schedule, Date.parse('2026-07-10T22:05:00Z')), null);
  assert.equal(dueOccurrence(schedule, Date.parse('2026-12-11T22:15:00Z')), null);
});
test('midnight grace window and DST repeated hour share a calendar occurrence', () => {
  assert.equal(dueOccurrence({ weekday: 5, time: '23:59', timezone: 'UTC' }, Date.parse('2026-12-12T00:05:00Z')), '2026-12-11');
  const fall = { weekday: 0, time: '01:30', timezone: 'America/Toronto' };
  assert.equal(dueOccurrence(fall, Date.parse('2026-11-01T05:30:00Z')), '2026-11-01');
  assert.equal(dueOccurrence(fall, Date.parse('2026-11-01T06:30:00Z')), '2026-11-01');
});
test('invalid schedules and push destinations are rejected', () => {
  assert.throws(() => validateSchedule({ ...schedule, time: '25:00' }));
  assert.throws(() => validateSchedule({ ...schedule, timezone: 'Mars/Base' }));
  assert.throws(() => validateSchedule({ ...schedule, weekday: 8 }));
  for (const endpoint of ['http://fcm.googleapis.com/a', 'https://127.0.0.1/a', 'https://web.push.apple.com.attacker.test/a', 'https://user:pass@fcm.googleapis.com/a']) {
    assert.throws(() => validateSubscription({ ...subscription, endpoint }));
  }
  assert.equal(validateSubscription(subscription).endpoint, subscription.endpoint);
  assert.equal(validateSubscription({ ...subscription, endpoint: 'https://web.push.apple.com/QTest' }).keys.auth, subscription.keys.auth);
});
test('enrollment requires private code and mutations are device-scoped', async () => {
  const { env, sqlite } = fixture();
  assert.equal((await handleRequest(req('/device', 'POST', { subscription, schedule }), env)).status, 403);
  assert.equal((await enroll(env)).status, 200);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM devices').get().n, 1);
  assert.equal((await handleRequest(req('/device', 'DELETE', null, { Authorization: `Bearer ${'c'.repeat(64)}` }), env)).status, 404);
  const saved = await handleRequest(req('/device'), env);
  assert.deepEqual((await saved.json()).schedule, schedule);
  assert.equal((await handleRequest(req('/device', 'POST', { subscription, schedule: { ...schedule, time: '18:00' } }), env)).status, 200);
  assert.equal((await handleRequest(req('/device', 'GET', null, { Origin: 'https://attacker.test' }), env)).status, 403);
  assert.equal((await handleRequest(req('/device', 'POST', { subscription, schedule }, { 'X-Setup-Code': env.SETUP_CODE, Authorization: `Bearer ${'c'.repeat(64)}` }), env)).status, 409);
});
test('test notification is rate limited and disable removes schedule', async () => {
  const { env, sqlite } = fixture(); await enroll(env);
  let sends = 0;
  const push = async () => { sends++; return 201; };
  assert.equal((await handleRequest(req('/test', 'POST'), env, push)).status, 200);
  assert.equal((await handleRequest(req('/test', 'POST'), env, push)).status, 429);
  assert.equal(sends, 1);
  assert.equal((await handleRequest(req('/device', 'DELETE'), env)).status, 200);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM devices').get().n, 0);
});
test('scheduled ticks deduplicate and send again the following week', async () => {
  const { env } = fixture(); await enroll(env); let sends = 0;
  const push = async () => { sends++; return 201; };
  await runScheduled(env, Date.parse('2026-12-11T22:00:00Z'), push);
  await runScheduled(env, Date.parse('2026-12-11T22:05:00Z'), push);
  assert.equal(sends, 1);
  await runScheduled(env, Date.parse('2026-12-18T22:00:00Z'), push);
  assert.equal(sends, 2);
});
test('temporary failures retry and expired subscriptions are removed', async () => {
  const { env, sqlite } = fixture(); await enroll(env);
  await runScheduled(env, Date.parse('2026-12-11T22:00:00Z'), async () => 503);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM deliveries').get().n, 0);
  await runScheduled(env, Date.parse('2026-12-11T22:05:00Z'), async () => 410);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM devices').get().n, 0);
});
test('real web-push library creates encrypted payload and VAPID authorization', async () => {
  const keys = webpush.generateVAPIDKeys();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, subscription.endpoint);
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['Content-Encoding'], 'aes128gcm');
    assert.match(options.headers.Authorization, /^vapid t=/);
    assert.ok(Buffer.isBuffer(options.body));
    assert.ok(options.body.length > 100);
    assert.equal(options.body.includes(Buffer.from('weekly-test')), false);
    assert.equal(options.redirect, 'manual');
    return new Response(null, { status: 201 });
  };
  try {
    assert.equal(await sendPush({ VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: 'https://example.test' }, subscription, { tag: 'weekly-test' }), 201);
  } finally { globalThis.fetch = originalFetch; }
});
