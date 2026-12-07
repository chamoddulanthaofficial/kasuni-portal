import webpush from 'web-push';

export function validateSubscription(subscription) {
  if (!subscription || typeof subscription.endpoint !== 'string' || subscription.endpoint.length > 2048) throw new Error('Invalid push subscription.');
  const url = new URL(subscription.endpoint);
  const allowed = url.hostname === 'fcm.googleapis.com' || url.hostname === 'web.push.apple.com' ||
    url.hostname.endsWith('.push.apple.com') || url.hostname === 'updates.push.services.mozilla.com' ||
    url.hostname.endsWith('.push.services.mozilla.com');
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || !allowed) throw new Error('Unsupported push service.');
  const { p256dh, auth } = subscription.keys || {};
  if (typeof p256dh !== 'string' || !/^[A-Za-z0-9_-]{87}=?$/.test(p256dh) ||
      typeof auth !== 'string' || !/^[A-Za-z0-9_-]{22}(==)?$/.test(auth)) throw new Error('Invalid push keys.');
  return { endpoint: url.href, keys: { p256dh, auth } };
}

export async function sendPush(env, subscription, message) {
  const request = webpush.generateRequestDetails(subscription, JSON.stringify(message), {
    TTL: 3600,
    urgency: 'normal',
    vapidDetails: { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY }
  });
  // Use Workers' fetch rather than Node's https transport. Never follow redirects.
  const response = await fetch(request.endpoint, {
    method: request.method, headers: request.headers, body: request.body,
    redirect: 'manual', signal: AbortSignal.timeout(10000)
  });
  await response.body?.cancel();
  return response.status;
}
