import { validateSchedule, dueOccurrence } from './schedule.mjs';
import { validateSubscription, sendPush } from './push.mjs';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
async function digest(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), x => x.toString(16).padStart(2, '0')).join('');
}
async function readJSON(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(415, 'Expected JSON.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'Missing request.');
  let size = 0;
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 8192) { await reader.cancel(); throw new HttpError(413, 'Request too large.'); }
    chunks.push(value);
  }
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder().decode(buffer)); }
  catch { throw new HttpError(400, 'Invalid JSON.'); }
}
function settings(device) {
  return { weekday: device.weekday, time: device.time, timezone: device.timezone };
}

export async function handleRequest(request, env, push = sendPush) {
  const origin = request.headers.get('Origin');
  const headers = {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin',
    'Access-Control-Allow-Origin': env.APP_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Setup-Code'
  };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (origin !== env.APP_ORIGIN) return reply({ error: 'Origin not allowed.' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  try {
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.SETUP_CODE || env.SETUP_CODE.length < 32) {
      throw new HttpError(503, 'Reminder service setup is incomplete.');
    }
    const path = new URL(request.url).pathname;
    if (path === '/config' && request.method === 'GET') return reply({ publicKey: env.VAPID_PUBLIC_KEY });
    if (!['/device', '/test'].includes(path)) throw new HttpError(404, 'Not found.');
    const token = request.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new HttpError(401, 'Missing device authorization.');
    const id = await digest(token);
    const device = await env.DB.prepare('SELECT * FROM devices WHERE id = ?').bind(id).first();

    if (path === '/device' && request.method === 'POST') {
      if (!device) {
        const setup = request.headers.get('X-Setup-Code') || '';
        if (setup.length > 128 || await digest(setup) !== await digest(env.SETUP_CODE)) throw new HttpError(403, 'Enter the private setup code to enable this device.');
      }
      const input = await readJSON(request);
      let schedule, subscription;
      try { schedule = validateSchedule(input?.schedule); subscription = validateSubscription(input?.subscription); }
      catch (error) { throw new HttpError(400, error.message); }
      const other = await env.DB.prepare('SELECT id FROM devices WHERE endpoint = ?').bind(subscription.endpoint).first();
      if (other && other.id !== id) throw new HttpError(409, 'This subscription belongs to another device token. Reset the browser notification permission and enable again.');
      // Conditional INSERT bounds enrollment even when requests race.
      const saved = await env.DB.prepare(`INSERT INTO devices (id, endpoint, subscription, weekday, time, timezone)
        SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM devices) < 10 OR EXISTS (SELECT 1 FROM devices WHERE id = ?)
        ON CONFLICT(id) DO UPDATE SET endpoint=excluded.endpoint, subscription=excluded.subscription,
        weekday=excluded.weekday, time=excluded.time, timezone=excluded.timezone`)
        .bind(id, subscription.endpoint, JSON.stringify(subscription), schedule.weekday, schedule.time, schedule.timezone, id).run();
      if (!saved.meta.changes) throw new HttpError(409, 'The 10-device limit has been reached. Remove an old device first.');
      return reply({ schedule });
    }
    if (!device) throw new HttpError(404, 'This device is not registered. Enable reminders again.');
    if (path === '/device' && request.method === 'GET') return reply({ schedule: settings(device) });
    if (path === '/device' && request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(id).run();
      return reply({ ok: true });
    }
    if (path === '/test' && request.method === 'POST') {
      const now = Date.now();
      const claim = await env.DB.prepare('UPDATE devices SET last_test = ? WHERE id = ? AND last_test <= ?').bind(now, id, now - 60000).run();
      if (!claim.meta.changes) throw new HttpError(429, 'Please wait one minute before another test.');
      const status = await push(env, JSON.parse(device.subscription), { test: true, tag: 'kasuni-test' });
      if (status === 404 || status === 410) {
        await env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(id).run();
        throw new HttpError(410, 'Notification subscription expired. Enable reminders again.');
      }
      if (status < 200 || status >= 300) throw new HttpError(502, 'The push service did not accept the notification. Try again later.');
      return reply({ ok: true });
    }
    throw new HttpError(405, 'Method not allowed.');
  } catch (error) {
    // Do not log subscriptions, authorization tokens, or push service responses.
    if (!(error instanceof HttpError)) console.error('Reminder request failed.');
    return reply({ error: error instanceof HttpError ? error.message : 'Reminder service unavailable. Please try again.' }, error.status || 500);
  }
}

export async function runScheduled(env, now = Date.now(), push = sendPush) {
  const { results } = await env.DB.prepare('SELECT * FROM devices LIMIT 10').all();
  for (const device of results) {
    const occurrence = dueOccurrence(device, now);
    if (!occurrence) continue;
    const claimed = await env.DB.prepare('INSERT OR IGNORE INTO deliveries (device_id, occurrence, created_at) VALUES (?, ?, ?)').bind(device.id, occurrence, now).run();
    if (!claimed.meta.changes) continue;
    try {
      const status = await push(env, JSON.parse(device.subscription), { tag: `weekly-${occurrence}` });
      if (status === 404 || status === 410) {
        await env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(device.id).run();
      } else if (status < 200 || status >= 300) {
        throw new Error('Push rejected.');
      }
    } catch {
      // Retry on the next tick within the 15-minute window. A stable notification tag
      // replaces a duplicate if the push service accepted an ambiguous failed request.
      await env.DB.prepare('DELETE FROM deliveries WHERE device_id = ? AND occurrence = ?').bind(device.id, occurrence).run();
      console.error('Scheduled reminder delivery failed; retry pending.');
    }
  }
  await env.DB.prepare('DELETE FROM deliveries WHERE created_at < ?').bind(now - 35 * 86400000).run();
}

export default {
  fetch: (request, env) => handleRequest(request, env),
  scheduled: (controller, env, ctx) => ctx.waitUntil(runScheduled(env, controller.scheduledTime))
};
