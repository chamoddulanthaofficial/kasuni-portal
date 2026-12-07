# Deploy weekly reminders

The current installation was deployed on December 7, 2026. The website is connected to `https://kasuni-reminders.kasuni-reminders.workers.dev`, and the database is already initialized. For your phones, skip to section 6. Sections 1–5 describe a fresh installation; do not create another database or regenerate the existing sender keys.

You need a free Cloudflare account, access to the GitHub repository, and Node.js 22 or newer with npm on your computer. Keep Cloudflare on the Workers Free plan. No domain purchase or Apple Developer membership is needed.

These instructions assume the website is `https://chamoddulanthaofficial.github.io/kasuni-portal/`. If you use a custom domain, update `APP_ORIGIN` and `VAPID_SUBJECT` in `backend/wrangler.jsonc`. `APP_ORIGIN` has no path or trailing slash.

## 1. Install and sign in

Open a terminal in the project's `backend` folder:

```sh
npm ci
npx wrangler login
```

Complete sign-in in the browser. Do not paste your password or access tokens into chat.

## 2. Create the database

```sh
npx wrangler d1 create kasuni-reminders
```

Copy the returned database UUID into `database_id` in `backend/wrangler.jsonc`, replacing `REPLACE_WITH_D1_DATABASE_ID`. Keep the binding name `DB`.

Then create its tables:

```sh
npx wrangler d1 migrations apply kasuni-reminders --remote
```

## 3. Generate private setup credentials

Still in `backend`:

```sh
npm run setup
```

This creates `secrets.json` and `setup-private.txt`. Do not commit, share or upload either file to GitHub Pages. They are in `.gitignore`.

Keep a private backup. `setup-private.txt` contains the code you will type once on each phone. The script refuses to overwrite existing keys because changing the VAPID keys requires devices to resubscribe.

## 4. Deploy the backend and upload secrets

```sh
npm test
npm run check
npm run deploy
npx wrangler secret bulk secrets.json
```

Copy the Worker URL printed by the deployment, such as `https://kasuni-reminders.your-account.workers.dev`. The backend will report setup incomplete until the secrets have been uploaded. Use this provided URL; you do not need to buy a domain.

## 5. Connect and publish the website

Edit the repository-root `push-config.js`:

```js
window.PORTAL_PUSH_CONFIG = Object.freeze({
  apiBase: 'https://kasuni-reminders.your-account.workers.dev'
});
```

Use your actual Worker URL without a trailing slash. There are no private keys or setup codes in this file.

Commit and push the updated files to the branch that your existing GitHub Pages site publishes. If uploading manually through GitHub, include `index.html`, `push-config.js`, `reminders.js`, `sw.js`, `manifest.webmanifest`, and both PNG files in `icons/`. Keep the backend source in the repository if desired, but never upload generated secret files or `node_modules`.

Before committing, run `git status` and confirm no secret files are listed. The website changes take effect once the existing Pages deployment finishes.

## 6. Connect each phone

### iPhone

1. Check that iOS is 16.4 or newer.
2. Open the website in Safari. Use Share → Add to Home Screen, keeping Open as Web App enabled if offered.
3. Open the app from its Home Screen icon. If an older shortcut still opens a browser tab, add a fresh Home Screen icon; avoid deleting existing website data because it contains your saved drafts.
4. In Weekly hours reminder, choose the weekday, time and timezone.
5. Enter the code from `setup-private.txt`, tap Enable reminders, and allow notifications.
6. Tap Send test and check the notification. Close the app and repeat the scheduled test below.

### Android

Open the site in Chrome (or its installed app), enter the same private setup code, choose the reminder and allow notifications. Each phone has independent settings. Changes on Android do not change the iPhone's reminder.

### Scheduled test

Set the reminder to today's weekday and about 10 minutes ahead in the displayed timezone. Save, close the app and wait until five minutes after that time. Tap the notification to check that it opens the portal. Restore the real weekly schedule afterwards.

In Cloudflare, open the Worker's metrics and confirm requests and scheduled events succeed without CPU-limit errors on the Free plan. A build and local tests cannot verify provider delivery or your phone settings.

## Troubleshooting

- **Controls say the service is not connected:** check the deployed `push-config.js`, then reopen the app.
- **Cannot reach reminder service:** check the Worker URL, uploaded secrets and `APP_ORIGIN`. The origin should be `https://chamoddulanthaofficial.github.io`, not the URL with `/kasuni-portal/`.
- **No iPhone permission prompt:** open from the Home Screen icon. If previously denied, enable notifications in iPhone Settings for this app, then retry.
- **Test accepted but nothing appears:** check Focus, notification settings and connectivity. Provider acceptance is not proof that the phone displayed a notification.
- **Subscription expired:** enable reminders again with the setup code.
- **Settings lost after clearing browser data:** reconnect using the setup code. The backend deletes subscriptions when the push provider reports them expired. For immediate cleanup, use the D1 console to remove old devices; do not clear browser data just to test reminders.
- **Disable fails while offline:** reconnect and tap Disable reminders again. The server schedule is removed before the browser unsubscribes, so the app can report the actual outcome.
- **Timezone after travel:** the saved timezone is intentional. Change it and save if reminders should follow a new location.

To reset all enrolled devices intentionally, run `DELETE FROM devices;` in the D1 console. This removes all reminder settings; both phones must enable again using the setup code. It does not touch locally stored hours or pay records.

## What stays free

The implementation uses one Worker, one cron trigger and one small D1 database. There is no paid messaging provider. Stay on Workers Free; if a free resource limit is reached, investigate the limit rather than upgrading automatically. Plan limits can change.

References: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [iPhone Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
