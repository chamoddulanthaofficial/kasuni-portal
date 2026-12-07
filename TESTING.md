# Validation

Implemented against repository commit `fc130ea4262398747d1bd3f529b2254b3cd0bb1d`.

Completed locally on December 7, 2026:

- Eight automated backend tests passed: timezone/DST scheduling, midnight grace window, input and push-destination validation, enrollment and device authorization, test rate limit and disable, weekly duplicate prevention, retries and expired subscriptions, and actual Web Push encryption/authorization generation.
- Cloudflare Wrangler production bundle dry-run passed.
- Cloudflare's local workerd runtime passed configuration, real D1 enrollment/read/delete and encrypted test sending with a mock push provider. This found and resolved a redirect-mode compatibility issue.
- Chrome at a 390 × 844 mobile viewport passed enable, save, test and disable flows with a mocked subscription/provider. The real service worker registered under `/kasuni-portal/`. No JavaScript errors or horizontal overflow were observed. The reminder screen was visually inspected.
- An emulated iPhone browser showed Home Screen installation guidance. Unconfigured hosting safely disabled reminder controls.
- Dependency installation audit reported zero known vulnerabilities at installation time.

The reusable backend tests are in `backend/test/`. Run `npm ci`, then `npm test` and `npm run check` from `backend/`.

Not yet verified: deployment to your Cloudflare account, live GitHub Pages publishing, real Android/iPhone push subscriptions, notification delivery with the phone locked, or actual CPU consumption on Cloudflare Free. Complete the device checklist in DEPLOYMENT.md before relying on reminders.

No GitHub push or Cloudflare deployment was performed. No actual payroll records were used in testing.
