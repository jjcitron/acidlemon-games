// Bad JSON bodies must be 400s, not throws. Store and Mailgun are in memory.
import { mock, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'http-body-test-session';
process.env.ID_SECRET = 'http-body-test-id';
delete process.env.ID_URL;

const state = { blobs: new Map(), mail: [] };
const clone = (value) => (value == null ? null : structuredClone(value));

mock.module('../lib/store.js', {
  cache: true,
  exports: {
    async getJson(pathname) { return clone(state.blobs.get(pathname)); },
    async putJson(pathname, data) { state.blobs.set(pathname, clone(data)); },
    async getJsonVersioned() { return null; },
    async getSnapshot() { return null; },
    async putJsonIfCurrent(pathname, data) { state.blobs.set(pathname, clone(data)); return true; },
    async readListedJson() { return null; },
    async fetchJson() { return null; },
    async listPrefix() { return []; },
    async listPage() { return { blobs: [], cursor: null }; },
    async removeByPath() { return false; },
    async removePrefix() { return 0; },
    async removeExact() { return 0; },
    async urlFor(pathname) { return pathname; },
  },
});
mock.module('../lib/mailgun.js', {
  cache: true,
  exports: {
    async sendMagicLink(email, link, app) { state.mail.push({ email, link, app }); },
    async sendAccountDeletedReceipt(email, app) { state.mail.push({ email, app, deletion: true }); },
  },
});

const { readJson, readJsonLimited } = await import('../lib/http.js');
const { sessionCookie } = await import('../lib/session.js');
const { default: request } = await import('../api/auth/request.js');
const { default: deleteAccount } = await import('../api/auth/delete-account.js');
const { default: saves } = await import('../api/saves/index.js');
const { default: attach } = await import('../api/saves/attach.js');
const { default: prefs } = await import('../api/prefs.js');
const { default: leaderboard } = await import('../api/leaderboard.js');
const { default: leaderboardName } = await import('../api/leaderboard-name.js');
const { default: logout } = await import('../api/auth/logout.js');

const cookie = sessionCookie('http-body-player@example.test').split(';')[0];
const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function streamOf(raw) {
  const buf = Buffer.from(raw, 'utf8');
  return {
    headers: { 'content-length': String(buf.length) },
    async *[Symbol.asyncIterator]() { if (buf.length) yield buf; },
  };
}

let ip = 0;
async function invoke(handler, { method, body, query = {}, signed = false, stream = false }) {
  ip += 1;
  const req = {
    method,
    query,
    headers: {
      host: 'id.acidlemon.com',
      origin: 'https://sumi-game.acidlemon.com',
      'content-type': 'application/json',
      cookie: signed ? cookie : '',
    },
    socket: { remoteAddress: `198.51.100.${(ip % 250) + 1}` },
  };
  if (stream) {
    const buf = Buffer.from(body, 'utf8');
    req.headers['content-length'] = String(buf.length);
    req[Symbol.asyncIterator] = async function* () { if (buf.length) yield buf; };
  } else {
    req.body = body;
  }
  const res = {
    statusCode: 0, headers: {}, body: null,
    setHeader(name, value) { this.headers[String(name).toLowerCase()] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    end(payload) { this.body = payload ?? null; return this; },
  };
  let thrown = null;
  try { await handler(req, res); } catch (err) { thrown = err; }
  const data = typeof res.body === 'string' && res.body ? JSON.parse(res.body) : null;
  return { res, data, thrown };
}

const routes = [
  [request, 'POST', false, false],
  [deleteAccount, 'POST', true, false],
  [saves, 'PUT', true, false],
  [attach, 'POST', true, false],
  [prefs, 'PUT', true, true],
  [leaderboard, 'POST', true, false],
  [leaderboardName, 'PUT', true, true, { app: 'dreidel' }],
];
const badRaw = ['null', '"null"', '[]', '123', '"str"', '{', ''];

describe('JSON body parsing', { concurrency: false }, () => {
  beforeEach(() => {
    state.blobs.clear();
    state.mail.length = 0;
  });

  test('readJson returns a plain object and keeps a real object intact', async () => {
    for (const raw of badRaw) {
      assert.equal(isPlain(await readJson({ body: raw })), true, `text ${raw}`);
      assert.equal(isPlain(await readJson(streamOf(raw))), true, `stream ${raw}`);
    }
    for (const body of [null, [], 123, 'null', '']) {
      assert.deepEqual(await readJson({ body }), {});
    }
    const same = { email: 'a@b.co', app: 'sumi' };
    assert.equal(await readJson({ body: same }), same);
    assert.deepEqual(await readJson({ body: '{"email":"a@b.co","app":"sumi"}' }), same);
    assert.deepEqual(await readJson(streamOf('{"email":"a@b.co","app":"sumi"}')), same);
  });

  test('readJsonLimited rejects non-object, invalid, and empty bodies with 400', async () => {
    for (const raw of badRaw) {
      for (const req of [{ body: raw, headers: {} }, streamOf(raw)]) {
        const result = await readJsonLimited(req, 4096);
        assert.equal(result.ok, false, raw);
        assert.equal(result.status, 400, raw);
        assert.equal(result.error, 'Invalid JSON body.', raw);
      }
    }
    for (const body of [null, [], 123, 'str']) {
      const result = await readJsonLimited({ body, headers: {} }, 4096);
      assert.equal(result.ok, false);
      assert.equal(result.status, 400);
      assert.equal(result.error, 'Invalid JSON body.');
    }
    const ok = await readJsonLimited({ body: '{"audio":{}}', headers: {} }, 4096);
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.value, { audio: {} });
    assert.equal((await readJsonLimited({
      body: '{"a":1}', headers: { 'content-length': '99999' },
    }, 10)).status, 413);
  });

  test('body-reading handlers return 400 JSON and do not throw', async () => {
    for (const [handler, method, signed, limited, query] of routes) {
      for (const raw of badRaw) {
        for (const stream of [false, true]) {
          const { res, data, thrown } = await invoke(handler, { method, body: raw, query, signed, stream });
          assert.equal(thrown, null, `${method} ${JSON.stringify(raw)} stream=${stream}`);
          assert.equal(res.statusCode, 400, `${method} ${JSON.stringify(raw)} stream=${stream}`);
          assert.equal(res.headers['content-type'], 'application/json');
          assert.equal(typeof data?.error, 'string');
          if (limited) assert.equal(data.error, 'Invalid JSON body.');
        }
      }
    }
    const signedOut = await invoke(logout, { method: 'POST', body: 'null' });
    assert.equal(signedOut.thrown, null);
    assert.equal(signedOut.res.statusCode, 200);
    assert.deepEqual(signedOut.data, { ok: true });
    assert.equal(state.mail.length, 0);
  });

  test('a normal magic-link request returns 200, then 429 during the cooldown', async () => {
    const raw = JSON.stringify({
      email: 'Cooldown-Player@example.test', app: 'sumi', next: '/play',
    });
    const first = await invoke(request, { method: 'POST', body: raw });
    assert.equal(first.thrown, null);
    assert.equal(first.res.statusCode, 200);
    assert.deepEqual(first.data, { ok: true });
    assert.equal(state.mail.length, 1);
    assert.equal(state.mail[0].email, 'cooldown-player@example.test');
    assert.equal(state.mail[0].app, 'sumi');
    assert.match(state.mail[0].link, /^https:\/\/id\.acidlemon\.com\/api\/auth\/verify\?token=[0-9a-f]{64}$/);

    const again = await invoke(request, {
      method: 'POST',
      body: { email: 'cooldown-player@example.test', app: 'sumi', next: '/play' },
    });
    assert.equal(again.thrown, null);
    assert.equal(again.res.statusCode, 429);
    assert.deepEqual(again.data, { error: 'A link was just sent. Check your inbox or try again shortly.' });
    assert.equal(state.mail.length, 1);
  });
});
