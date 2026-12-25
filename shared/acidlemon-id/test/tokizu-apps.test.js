// Each Tokizu game resolves to a registry id and can request a magic link.
import { mock, describe, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'tokizu-apps-session-secret';
process.env.ID_SECRET = 'tokizu-apps-id-secret';
delete process.env.COOKIE_DOMAIN;
delete process.env.ID_URL;
delete process.env.ACIDLEMON_EXTRA_ORIGINS;

const state = { blobs: new Map(), mail: [] };

mock.module('../lib/store.js', {
  cache: true,
  exports: {
    async getJson(pathname) {
      return state.blobs.has(pathname) ? structuredClone(state.blobs.get(pathname)) : null;
    },
    async putJson(pathname, data) { state.blobs.set(pathname, structuredClone(data)); },
    async removeByPath(pathname) { state.blobs.delete(pathname); },
    async listPrefix() { return []; },
    async fetchJson() { return null; },
    async removePrefix() { return 0; },
    async removeExact() { return 0; },
    async urlFor() { return null; },
  },
});

mock.module('../lib/mailgun.js', {
  cache: true,
  exports: {
    async sendMagicLink(email, link, app) { state.mail.push({ email, link, app }); },
  },
});

const {
  APPS, isApp, allowedOrigins, appIdForTokizuOrigin, tokizuReturnOrigin,
} = await import('../lib/apps.js');
const { cors } = await import('../lib/http.js');
const { paths } = await import('../lib/schema.js');
const { default: requestLink } = await import('../api/auth/request.js');
const { default: verifyLink } = await import('../api/auth/verify.js');

const TOKIZU_COOKIE = /Domain=\.tokizu\.app; Path=\/; HttpOnly; Secure; SameSite=Lax/;
const ACIDLEMON_COOKIE = /Domain=\.acidlemon\.com; Path=\/; HttpOnly; Secure; SameSite=Lax/;
const GAMES = [
  ['https://clash.tokizu.app', 'clash-of-steel-blades', '/fight?x=1', 'https://clash.tokizu.app/fight?x=1&auth=ok'],
  ['https://climb.tokizu.app', 'climb', '/', 'https://climb.tokizu.app/?auth=ok'],
  ['https://crossfire.tokizu.app', 'crossfire', '/ready', 'https://crossfire.tokizu.app/ready?auth=ok'],
  ['https://cyberhell.tokizu.app', 'cyberhell', '/', 'https://cyberhell.tokizu.app/?auth=ok'],
  ['https://gemfight.tokizu.app', 'gemfight', '/play', 'https://gemfight.tokizu.app/play?auth=ok'],
  ['https://tear-runner.tokizu.app', 'tear-runner', '/', 'https://tear-runner.tokizu.app/?auth=ok'],
];

function response() {
  return {
    statusCode: 0,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    writeHead(code, headers = {}) {
      this.statusCode = code;
      for (const [key, value] of Object.entries(headers)) this.setHeader(key, value);
      return this;
    },
    end(body) { this.body = body ?? null; return this; },
  };
}

async function call(handler, { method = 'GET', url = '/', host, origin, body } = {}) {
  const parsed = new URL(url, 'https://id.test');
  const req = {
    method,
    url: parsed.pathname + parsed.search,
    query: Object.fromEntries(parsed.searchParams),
    body,
    headers: { host, origin },
  };
  const res = response();
  await handler(req, res);
  return res;
}

describe('Tokizu app registry', { concurrency: false }, () => {
  test('each of the six Tokizu origins resolves to a registered app id', async () => {
    assert.equal(APPS['clash-of-steel-blades'].origin, 'https://clashofsteelblades.acidlemon.com');
    assert.equal(APPS.cyberhell.origin, 'https://cyberhell.acidlemon.com');
    for (const [origin, app, next, location] of GAMES) {
      state.blobs.clear();
      state.mail.length = 0;
      assert.equal(appIdForTokizuOrigin(origin), app, origin);
      assert.equal(isApp(app), true, app);
      assert.equal(tokizuReturnOrigin(app, origin), origin, app);
      assert.equal(allowedOrigins().includes(origin), true, origin);
      if (app !== 'clash-of-steel-blades' && app !== 'cyberhell') {
        assert.equal(APPS[app].origin, origin, app);
        assert.deepEqual(APPS[app].kinds, [], app);
      }
      const requested = await call(requestLink, {
        method: 'POST', host: 'id.tokizu.app', origin,
        body: { email: `${app}@example.test`, app, next },
      });
      assert.equal(requested.statusCode, 200, app);
      const link = new URL(state.mail[0].link);
      assert.equal(link.host, 'id.tokizu.app', app);
      const verified = await call(verifyLink, {
        method: 'POST', url: `${link.pathname}${link.search}`, host: 'id.tokizu.app',
      });
      assert.equal(verified.statusCode, 303, app);
      assert.equal(verified.headers.location, location, app);
      assert.match(verified.headers['set-cookie'], TOKIZU_COOKIE, app);
      assert.equal(verified.headers['set-cookie'].includes('acidlemon.com'), false, app);
    }
  });

  test('an unknown app is still rejected from a Tokizu origin', async () => {
    const res = await call(requestLink, {
      method: 'POST',
      host: 'id.tokizu.app',
      origin: 'https://climb.tokizu.app',
      body: { email: 'nobody@example.test', app: 'not-a-game', next: '/' },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body, JSON.stringify({ error: 'Unknown app.' }));
    assert.equal(appIdForTokizuOrigin('https://climb.tokizu.app.evil.test'), null);
    assert.equal(appIdForTokizuOrigin('https://evil.climb.tokizu.app'), null);
    assert.equal(appIdForTokizuOrigin('http://climb.tokizu.app'), null);
    assert.equal(tokizuReturnOrigin('climb', 'https://gemfight.tokizu.app'), null);
    assert.equal(tokizuReturnOrigin('sumi', 'https://clash.tokizu.app'), null);
  });

  test('Clash on Acidlemon still returns home with the Acidlemon cookie', async () => {
    process.env.ID_URL = 'https://id.acidlemon.com';
    state.blobs.clear();
    state.mail.length = 0;
    try {
      const requested = await call(requestLink, {
        method: 'POST', host: 'id.acidlemon.com', origin: 'https://clashofsteelblades.acidlemon.com',
        body: { email: 'acidlemon-player@example.test', app: 'clash-of-steel-blades', next: '/ready' },
      });
      assert.equal(requested.statusCode, 200);
      const link = new URL(state.mail[0].link);
      assert.equal(link.origin, 'https://id.acidlemon.com');
      assert.equal(state.blobs.get(paths.loginToken(link.searchParams.get('token'))).returnOrigin, undefined);
      const verified = await call(verifyLink, {
        method: 'POST', url: link.pathname + link.search, host: 'id.acidlemon.com',
      });
      assert.equal(verified.headers.location, 'https://clashofsteelblades.acidlemon.com/ready?auth=ok');
      assert.match(verified.headers['set-cookie'], ACIDLEMON_COOKIE);
      assert.equal(verified.headers['set-cookie'].includes('tokizu'), false);
    } finally {
      delete process.env.ID_URL;
    }
  });

  test('a Tokizu return origin cannot be borrowed by another app', async () => {
    state.blobs.clear();
    state.mail.length = 0;
    const requested = await call(requestLink, {
      method: 'POST', host: 'id.tokizu.app', origin: 'https://clash.tokizu.app',
      body: { email: 'cyber-player@example.test', app: 'cyberhell', next: '/pack' },
    });
    assert.equal(requested.statusCode, 200);
    const token = new URL(state.mail[0].link).searchParams.get('token');
    assert.equal(state.blobs.get(paths.loginToken(token)).returnOrigin, undefined);
    const verified = await call(verifyLink, {
      method: 'POST', url: `/api/auth/verify?token=${token}`, host: 'id.tokizu.app.evil.com',
    });
    assert.equal(verified.headers.location, 'https://cyberhell.acidlemon.com/pack?auth=ok');
    assert.match(verified.headers['set-cookie'], ACIDLEMON_COOKIE);
  });

  test('credentialed CORS echoes each Tokizu origin and rejects lookalikes', () => {
    for (const [origin] of GAMES) {
      const res = response();
      assert.equal(cors({ method: 'OPTIONS', headers: { origin } }, res, ['POST']), true);
      assert.equal(res.statusCode, 204);
      assert.equal(res.headers['access-control-allow-origin'], origin);
      assert.equal(res.headers['access-control-allow-credentials'], 'true');
    }
    for (const origin of ['https://clash.tokizu.app.evil.test', 'http://clash.tokizu.app', 'https://frontlines.acidlemon.com']) {
      const res = response();
      cors({ method: 'OPTIONS', headers: { origin } }, res, ['GET']);
      assert.equal(res.headers['access-control-allow-origin'], undefined, origin);
    }
    const acidlemon = response();
    cors({ method: 'GET', headers: { origin: 'https://clashofsteelblades.acidlemon.com' } }, acidlemon, ['GET']);
    assert.equal(acidlemon.headers['access-control-allow-origin'], 'https://clashofsteelblades.acidlemon.com');
    assert.equal(allowedOrigins().includes('https://www.acidlemon.com'), true);
    assert.equal(allowedOrigins().includes('https://frontlines.acidlemon.com'), false);
  });
});
