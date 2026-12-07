(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const status = message => {
    $('reminder-status').textContent = message;
    if ($('reminder-action-status')) $('reminder-action-status').textContent = message;
  };
  function waitFor(promise, message, milliseconds = 30000) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); })
    ]).finally(() => clearTimeout(timer));
  }
  const permissionHelp = 'Notifications are blocked or were not allowed. In Chrome, open this site’s permissions and allow Notifications. Also check Android Settings → Apps → Chrome → Notifications. Then return and try again.';
  const tokenKey = 'kasuni_push_device_token';
  let registration, publicKey, token, active = false;
  const apiBase = (window.PORTAL_PUSH_CONFIG?.apiBase || '').replace(/\/$/, '');
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const schedule = () => ({ weekday: Number($('reminder-day').value), time: $('reminder-time').value, timezone: $('reminder-zone').value.trim() });
  const summary = value => `Enabled: every ${weekdayNames[value.weekday]} at ${value.time} (${value.timezone}).`;
  function setActive(value) {
    active = value;
    $('reminder-code-label').hidden = value;
    $('reminder-save').textContent = value ? 'Save reminder' : 'Enable reminders';
    $('reminder-test').disabled = !value;
    $('reminder-disable').disabled = !value;
  }
  async function api(path, method = 'GET', body, setupCode) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';
    if (setupCode) headers['X-Setup-Code'] = setupCode;
    let response;
    try {
      response = await fetch(`${apiBase}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', signal: AbortSignal.timeout(20000) });
    } catch { throw new Error('Could not reach the reminder service. Check your connection and try again.'); }
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || 'Unable to save reminders.');
      error.status = response.status;
      throw error;
    }
    return data;
  }
  function keyBytes(value) {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, c => c.charCodeAt(0));
  }
  function validateForm() {
    const value = schedule();
    if (!value.timezone) throw new Error('Choose a timezone, such as America/Toronto.');
    new Intl.DateTimeFormat('en', { timeZone: value.timezone }).format();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time)) throw new Error('Choose a valid reminder time.');
    if (!active && !$('reminder-code').value.trim()) throw new Error('Enter the private setup code to connect this phone.');
    return value;
  }
  $('reminder-form').addEventListener('submit', async event => {
    event.preventDefault();
    let value;
    try { value = validateForm(); } catch (error) { status(error instanceof RangeError ? 'Choose a valid timezone from the list.' : error.message); return; }
    $('reminder-fields').disabled = true;
    $('reminder-form').setAttribute('aria-busy', 'true');
    $('reminder-save').textContent = 'Connecting…';
    try {
      status(isIOS ? 'Waiting for notification permission. Tap Allow in the notification prompt.' : 'Waiting for notification permission. Look for Chrome’s notification prompt near the address bar and tap Allow.');
      // Call synchronously during the tap, inside try so browser exceptions are shown.
      // Already-authorized devices do not need to request permission again.
      const permission = Notification.permission === 'granted' ? Promise.resolve('granted') : Notification.requestPermission();
      if (await waitFor(permission, isIOS ? 'The notification permission request timed out. Check notification permissions for this Home Screen app in iPhone Settings, then try again.' : 'Chrome has not answered the permission request. Look near the address bar for “Get notifications?”, or allow Notifications in this site’s permissions, then try again.', 60000) !== 'granted') throw new Error(isIOS ? 'Notifications are not allowed. Enable notifications for this Home Screen app in iPhone Settings, then try again.' : permissionHelp);
      status('Permission allowed. Connecting this phone to the notification service…');
      let subscription = await waitFor(registration.pushManager.getSubscription(), 'Chrome could not read the notification registration. Close and reopen Chrome, then try again.');
      if (subscription && subscription.options.applicationServerKey &&
          String(new Uint8Array(subscription.options.applicationServerKey)) !== String(keyBytes(publicKey))) {
        await waitFor(subscription.unsubscribe(), 'Chrome could not refresh the old notification registration. Try again.');
        subscription = null;
      }
      if (!subscription) subscription = await waitFor(registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }), 'Notification registration timed out. Check your connection, try switching between Wi-Fi and mobile data, then tap Enable reminders again.');
      status('Phone connected. Saving your weekly reminder…');
      await api('/device', 'POST', { subscription: subscription.toJSON(), schedule: value }, $('reminder-code').value.trim());
      $('reminder-code').value = '';
      setActive(true);
      status(summary(value));
    } catch (error) {
      if (error.status === 403 || error.status === 404 || error.status === 410) setActive(false);
      status(error.name === 'NotAllowedError' && !isIOS ? permissionHelp : error.message);
    } finally {
      $('reminder-fields').disabled = false;
      $('reminder-form').setAttribute('aria-busy', 'false');
      $('reminder-save').textContent = active ? 'Save reminder' : 'Enable reminders';
    }
  });
  $('reminder-test').addEventListener('click', async () => {
    $('reminder-fields').disabled = true;
    try { await api('/test', 'POST'); status('Test accepted by the push service. Check this phone’s notifications.'); }
    catch (error) { if (error.status === 404 || error.status === 410) setActive(false); status(error.message); }
    finally { $('reminder-fields').disabled = false; }
  });
  $('reminder-disable').addEventListener('click', async () => {
    $('reminder-fields').disabled = true;
    try {
      // Remove the server schedule first. Keep the token so a failed request can be retried.
      try { await api('/device', 'DELETE'); } catch (error) { if (error.status !== 404) throw error; }
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) await subscription.unsubscribe();
      setActive(false);
      status('Weekly reminders disabled on this device.');
    } catch (error) { status(error.message); }
    finally { $('reminder-fields').disabled = false; }
  });
  async function init() {
    $('reminder-zone').value = Intl.DateTimeFormat().resolvedOptions().timeZone;
    for (const zone of Intl.supportedValuesOf?.('timeZone') || ['America/Toronto', 'Asia/Colombo', 'UTC']) {
      const option = document.createElement('option'); option.value = zone; $('reminder-zones').append(option);
    }
    if (isIOS && !standalone) {
      $('reminder-install').hidden = false;
      status('Install this app on your Home Screen to enable iPhone notifications.'); return;
    }
    if (!isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      status('Push notifications are unavailable here. Use the installed app on iOS 16.4+, or a supported Android browser over HTTPS.'); return;
    }
    if (!apiBase) { status('Reminders will be available after the notification service is connected.'); return; }
    const url = new URL(apiBase);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') throw new Error('The reminder service must use HTTPS.');
    token = localStorage.getItem(tokenKey);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) {
      token = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(tokenKey, token);
    }
    await waitFor(navigator.serviceWorker.register('./sw.js', { scope: './' }), 'Notification setup took too long. Reload this page and try again.');
    registration = await waitFor(navigator.serviceWorker.ready, 'The notification service is not ready. Reload this page and try again.');
    publicKey = (await api('/config')).publicKey;
    try {
      const saved = await api('/device');
      $('reminder-day').value = saved.schedule.weekday;
      $('reminder-time').value = saved.schedule.time;
      $('reminder-zone').value = saved.schedule.timezone;
      setActive(true);
      const subscription = await registration.pushManager.getSubscription();
      status(subscription && Notification.permission === 'granted' ? summary(saved.schedule) : 'A reminder is saved, but notifications need reconnecting. Tap Save reminder or disable them.');
    } catch (error) {
      if (error.status !== 404) throw error;
      setActive(false);
      status('Choose a weekly reminder, then enable notifications on this phone.');
    }
    $('reminder-fields').disabled = false;
  }
  init().catch(error => status(error.message));
})();
