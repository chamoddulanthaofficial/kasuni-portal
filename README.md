# Kasuni Portal

Static GitHub Pages portal with optional weekly Web Push reminders for installed iPhone web apps and supported Android browsers.

The website remains static. A Cloudflare Worker and D1 database store device subscriptions and reminder preferences. Hours, notes and pay records remain in the existing browser storage. No payroll credentials are sent to the Worker.

The current installation is deployed at https://chamoddulanthaofficial.github.io/kasuni-portal/ and connected to its Cloudflare reminder backend. Follow the phone setup section in [DEPLOYMENT.md](DEPLOYMENT.md). The private setup code is kept outside this repository.

## Files

- `index.html`, `reminders.js`, `push-config.js`: website and reminder controls.
- `manifest.webmanifest`, `icons/`, `sw.js`: installation and notification support. The service worker does not cache payroll data or provide offline browsing.
- `backend/`: Worker, D1 migration, setup utility and automated tests.

## Development

Use Node.js 22 or later. In `backend/`, run `npm ci`, `npm test` and `npm run check`.

The setup utility creates secrets locally. Never upload `.dev.vars`, `.env`, `secrets.json` or `setup-private.txt`. They are excluded from Git. Use `git status` before committing.

## Delivery behavior

The scheduler checks every five minutes with a 15-minute look-back window. Each device receives one weekly occurrence, identified by its local date. Schedules follow the selected timezone rather than the phone's timezone after travel. Repeated autumn DST hours are deduplicated; nonexistent spring-forward times are skipped. Choose a daytime reminder.

Push is best effort. Network outages, Focus settings, revoked permissions or browser restrictions can delay or prevent delivery. Messages expire after one hour at the push provider. There is no catch-up after a scheduler outage longer than 15 minutes. An interrupted Worker between claiming and sending can miss that occurrence; retrying ambiguous push failures may replace an earlier notification with the same tag.

The service sends a reminder every week regardless of Beeline submission. It does not integrate with Beeline or AdoMyInfo. Notifications contain no pay amounts or work-hour details.

## Access and limits

A randomly generated private setup code authorizes enrollment. Each installation stores its own random authorization token in browser storage; only its SHA-256 hash is stored as the backend device ID. Keep the setup code private. The backend accepts only known Apple, Google and Mozilla push-service hosts, limits registration to 10 devices and limits each device's test button to one send per minute. CORS is restricted to your website's origin, but the setup code and device tokens provide authorization.

Like the existing portal data, the device token is accessible to JavaScript on the same origin, including the site's existing third-party scripts. This is a personal-use implementation, not a multi-user payroll authentication system.

Use the Cloudflare Free plan and inspect CPU usage after real-device testing: its per-invocation CPU limit also applies to scheduled jobs. Free-tier compatibility has been build-tested, but deployed CPU usage and real phone delivery require your account and devices.
