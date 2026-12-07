import { writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import webpush from 'web-push';

if (existsSync('secrets.json') || existsSync('setup-private.txt')) {
  console.error('Setup files already exist. Keep your existing keys; changing them disconnects installed devices.');
  process.exit(1);
}
const keys = webpush.generateVAPIDKeys();
const code = randomBytes(24).toString('hex');
writeFileSync('secrets.json', JSON.stringify({
  VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, SETUP_CODE: code
}, null, 2), { mode: 0o600 });
writeFileSync('setup-private.txt', `PRIVATE — do not upload or commit this file.\n\nPhone setup code: ${code}\n\nEnter this code once on each phone when enabling reminders.\nKeep secrets.json as a private backup of the sender keys.\n`, { mode: 0o600 });
console.log('Created secrets.json and setup-private.txt locally. Both are excluded by .gitignore.');
console.log('Upload secrets with: npx wrangler secret bulk secrets.json');
