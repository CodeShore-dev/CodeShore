// 產生 JWT_SECRET 與用它簽出來的 ANON_KEY / SERVICE_ROLE_KEY。
// 用法：node infra/selfhost/gen-keys.mjs >> infra/selfhost/.env
// 不依賴任何套件，只用 node:crypto。
import { createHmac, randomBytes } from 'node:crypto';

const b64url = buf => Buffer.from(buf).toString('base64url');

function sign(payload, secret) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

const secret = process.argv[2] ?? randomBytes(32).toString('hex');
const iat = Math.floor(Date.now() / 1000);
const exp = iat + 10 * 365 * 24 * 60 * 60; // 10 年

console.log(`JWT_SECRET=${secret}`);
console.log(`ANON_KEY=${sign({ role: 'anon', iss: 'supabase', iat, exp }, secret)}`);
console.log(`SERVICE_ROLE_KEY=${sign({ role: 'service_role', iss: 'supabase', iat, exp }, secret)}`);
console.log(`POSTGRES_PASSWORD=${randomBytes(24).toString('hex')}`);
