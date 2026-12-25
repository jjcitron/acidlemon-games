// AG-203: a mail scanner that opens the link must not use it up, and a failed send must not lock the player out.
// Run: npm test (module mocks). No Blob, no network.
import { mock, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.ID_SECRET = 'confirm-test-id-secret';
process.env.SESSION_SECRET = 'confirm-test-session-secret';
process.env.MAILGUN_DOMAIN = 'mail.example.test';
process.env.MAILGUN_API_KEY = 'stub';
delete process.env.ID_URL;

const { paths } = await import('../lib/schema.js');
const { userId } = await import('../lib/ids.js');
const blobs = new Map();
mock.module('../lib/store.js', { cache: true, exports: {
  async getJson(p) { return blobs.has(p) ? structuredClone(blobs.get(p)) : null; },
  async putJson(p, data) { blobs.set(p, structuredClone(data)); },
  async removeByPath(p) { blobs.delete(p); },
  async listPrefix() { return []; }, async fetchJson() { return null; }, async urlFor() { return null; },
  async removePrefix() { return 0; }, async removeExact() { return 0; },
} });
const { default: verify } = await import('../api/auth/verify.js');
const { default: request } = await import('../api/auth/request.js');

const EMAIL = 'player@example.com', TOKEN = 'tok"><script>x', KEY = paths.loginToken(TOKEN), COOLDOWN = paths.loginCooldown(userId(EMAIL));
let mails = [], errors = [];
const realFetch = globalThis.fetch, realError = console.error, realLog = console.log;

function response() {
  return { statusCode: 0, headers: {}, body: '',
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; return this; },
    writeHead(code, h = {}) { this.statusCode = code; for (const [k, v] of Object.entries(h)) this.setHeader(k, v); return this; },
    status(code) { this.statusCode = code; return this; },
    end(b) { this.body = b ?? ''; return this; } };
}
async function open(method, token = TOKEN) { const res = response(); console.log = () => {}; try { await verify({ method, query: { token }, headers: { host: 'id.acidlemon.com' } }, res); } finally { console.log = realLog; } return res; }
async function ask(...answers) {
  mails = []; errors = [];
  globalThis.fetch = async (url, init) => { mails.push(init); const a = answers[Math.min(mails.length, answers.length) - 1]; if (a instanceof Error) throw a; return new Response(`to ${EMAIL}`, { status: a }); };
  console.error = (line) => errors.push(line);
  const res = response();
  try { await request({ method: 'POST', headers: { host: 'id.acidlemon.com' }, body: { email: EMAIL, app: 'sumi', next: '/' } }, res); } finally { globalThis.fetch = realFetch; console.error = realError; }
  return res;
}
beforeEach(() => { blobs.clear(); });

test('a scanner opens the link many times, the player can still sign in, once', async () => {
  blobs.set(KEY, { email: EMAIL, app: 'sumi', next: '/ink', exp: Date.now() + 60_000 });
  for (const method of ['GET', 'HEAD', 'GET', 'HEAD', 'GET']) {
    const res = await open(method);
    assert.equal(res.statusCode, 200); assert.equal(res.headers['set-cookie'], undefined); assert.ok(blobs.has(KEY));
  }
  const signed = await open('POST');
  assert.equal(signed.statusCode, 303); assert.match(signed.headers['set-cookie'], /^acidlemon_session=/);
  assert.equal(signed.headers.location, 'https://sumi-game.acidlemon.com/ink?auth=ok');
  const again = await open('POST');
  assert.equal(again.headers.location, 'https://sumi-game.acidlemon.com/?auth=invalid'); assert.equal(again.headers['set-cookie'], undefined);
});

test('the page posts back with the token, escaped, unframed, and does not leak it', async () => {
  blobs.set(KEY, { email: EMAIL, app: 'sumi', next: '/', exp: Date.now() + 60_000 });
  const res = await open('GET');
  assert.ok(res.body.includes(`action="/api/auth/verify?token=${encodeURIComponent(TOKEN)}"`)); assert.match(res.body, /method="post"/);
  assert.equal(res.body.includes(TOKEN), false); assert.equal(res.body.includes(EMAIL), false);
  assert.equal(res.headers['referrer-policy'], 'no-referrer'); assert.equal(res.headers['cache-control'], 'no-store');
  assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(res.headers['content-security-policy'].includes('form-action'), false);
});

test('used, unknown and expired links go back to the game as before', async () => {
  assert.match((await open('GET')).headers.location, /\?auth=invalid$/);
  blobs.set(KEY, { email: EMAIL, app: 'sumi', next: '/', exp: Date.now() - 1 });
  assert.match((await open('GET')).headers.location, /\?auth=expired$/);
  blobs.set(KEY, { email: EMAIL, app: 'sumi', next: '/', exp: Date.now() - 1 });
  const res = await open('POST'); assert.match(res.headers.location, /\?auth=expired$/); assert.equal(res.headers['set-cookie'], undefined);
});

test('a failed send leaves no lockout: the next try goes through, and only then the cooldown holds', async () => {
  const failed = await ask(401);
  assert.equal(failed.statusCode, 502); assert.equal(blobs.size, 0, 'no cooldown and no dead token left'); assert.equal(mails.length, 1);
  assert.equal(failed.body.includes(EMAIL), false);
  assert.equal(JSON.parse(errors[0]).reason, 'http_401'); assert.equal(errors[0].includes(EMAIL), false);
  assert.equal((await ask(200)).statusCode, 200); assert.ok(blobs.has(COOLDOWN));
  const third = await ask(200); assert.equal(third.statusCode, 429); assert.equal(mails.length, 0);
});

test('one stumble of the mail service is tried again, a timeout is not', async () => {
  assert.equal((await ask(503, 200)).statusCode, 200); assert.equal(mails.length, 2);
  blobs.clear(); assert.equal((await ask(new TypeError('fetch failed'), 200)).statusCode, 200); assert.equal(mails.length, 2);
  blobs.clear(); const slow = await ask(Object.assign(new Error('slow'), { name: 'TimeoutError' })); assert.equal(slow.statusCode, 502); assert.equal(mails.length, 1);
  assert.equal(JSON.parse(errors[0]).reason, 'timeout'); assert.equal(blobs.size, 1, 'that mail may still arrive, its link must work'); assert.equal(blobs.has(COOLDOWN), false);
  blobs.clear(); assert.equal((await ask(503, 503)).statusCode, 502); assert.equal(mails.length, 2); assert.equal(blobs.size, 0);
});
