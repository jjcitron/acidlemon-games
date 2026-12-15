// Tokizu hosts get their own cookie domain and return origin.
// Acidlemon hosts keep Domain=.acidlemon.com and the primary app origin.
import { mock, describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'tokizu-test-session-secret';
process.env.ID_SECRET = 'tokizu-test-id-secret';
delete process.env.COOKIE_DOMAIN;
delete process.env.ID_URL;

const { APPS, TOKIZU_GAME_ORIGINS, allowedOrigins, isApp, tokizuReturnOrigin } = await import('../lib/apps.js');
const { sessionCookie, clearCookie, readSession } = await import('../lib/session.js');
const {
  cookieDomainForHost, magicLinkBase, isProductionIdHost, ACIDLEMON_COOKIE_DOMAIN, TOKIZU_COOKIE_DOMAIN,
} = await import('../lib/hosts.js');
const { cors } = await import('../lib/http.js');
const { serviceBaseForHostname, AcidlemonId } = await import('../client/acidlemon-id.js');
const { logSigninSuccess } = await import('../lib/signinEvent.js');
const { paths } = await import('../lib/schema.js');

const ACIDLEMON_COOKIE = /Domain=\.acidlemon\.com; Path=\/; HttpOnly; Secure; SameSite=Lax/;
const TOKIZU_COOKIE = /Domain=\.tokizu\.app; Path=\/; HttpOnly; Secure; SameSite=Lax/;

const state = { blobs: new Map(), mail: [] };

mock.module('../lib/store.js', {
  cache: true,
  exports: {
    async getJson(pathname) {
      return state.blobs.has(pathname) ? structuredClone(state.blobs.get(pathname)) : null;
    },
    async putJson(pathname, data) {
      state.blobs.set(pathname, structuredClone(data));
    },
    async removeByPath(pathname) {
      state.blobs.delete(pathname);
    },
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
    async sendMagicLink(email, link, app) {
      state.mail.push({ email, link, app });
    },
  },
});

const { default: requestLink } = await import('../api/auth/request.js');
const { default: verifyLink } = await import('../api/auth/verify.js');
const { default: logout } = await import('../api/auth/logout.js');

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

describe('Tokizu origins and cookies', { concurrency: false }, () => {
  beforeEach(() => {
    state.blobs.clear();
    state.mail.length = 0;
    delete process.env.COOKIE_DOMAIN;
    delete process.env.ID_URL;
  });

  test('an omitted host still sets the Acidlemon cookie and nothing else', () => {
    const cookie = sessionCookie('Player@Example.com ');
    assert.match(cookie, ACIDLEMON_COOKIE);
    assert.equal(cookie.includes('Domain=.tokizu.app'), false);
    assert.match(cookie, /Max-Age=2592000/);
    assert.match(clearCookie(), ACIDLEMON_COOKIE);
    assert.match(clearCookie(), /Max-Age=0/);
    assert.equal(cookieDomainForHost(undefined), ACIDLEMON_COOKIE_DOMAIN);
    assert.equal(cookieDomainForHost('id.acidlemon.com'), ACIDLEMON_COOKIE_DOMAIN);
    assert.equal(cookieDomainForHost('id.acidlemon.com:443'), ACIDLEMON_COOKIE_DOMAIN);
  });

  test('id.tokizu.app sets a Tokizu cookie even when COOKIE_DOMAIN is the Acidlemon domain', () => {
    process.env.COOKIE_DOMAIN = ACIDLEMON_COOKIE_DOMAIN;
    const cookie = sessionCookie('player@example.test', 'ID.TOKIZU.APP:443');
    assert.match(cookie, TOKIZU_COOKIE);
    assert.equal(cookie.includes('acidlemon.com'), false);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(clearCookie('id.tokizu.app.'), TOKIZU_COOKIE);
    assert.match(clearCookie('id.tokizu.app.'), /Max-Age=0/);
    // The env override still applies to every non-Tokizu host, as it does today.
    assert.match(sessionCookie('player@example.test', 'id.acidlemon.com'), ACIDLEMON_COOKIE);
    assert.equal(cookieDomainForHost('preview.vercel.app'), ACIDLEMON_COOKIE_DOMAIN);
    assert.equal(cookieDomainForHost('id.tokizu.app.evil.com'), ACIDLEMON_COOKIE_DOMAIN);
    assert.equal(cookieDomainForHost('clash.tokizu.app'), ACIDLEMON_COOKIE_DOMAIN);
    assert.equal(cookieDomainForHost('not-id.tokizu.app'), ACIDLEMON_COOKIE_DOMAIN);
  });

  test('registers each Tokizu game origin without moving Acidlemon origins', () => {
    assert.equal(APPS['clash-of-steel-blades'].origin, 'https://clashofsteelblades.acidlemon.com');
    assert.equal(APPS.cyberhell.origin, 'https://cyberhell.acidlemon.com');
    const expected = {
      'clash-of-steel-blades': 'https://clash.tokizu.app',
      climb: 'https://climb.tokizu.app',
      crossfire: 'https://crossfire.tokizu.app',
      cyberhell: 'https://cyberhell.tokizu.app',
      gemfight: 'https://gemfight.tokizu.app',
      'tear-runner': 'https://tear-runner.tokizu.app',
    };
    assert.deepEqual(TOKIZU_GAME_ORIGINS, expected);
    for (const [app, origin] of Object.entries(expected)) {
      assert.equal(allowedOrigins().includes(origin), true, origin);
      assert.equal(tokizuReturnOrigin(app, origin), isApp(app) ? origin : null, app);
    }
    assert.equal(tokizuReturnOrigin('clash-of-steel-blades', 'https://cyberhell.tokizu.app'), null);
    assert.equal(tokizuReturnOrigin('clash-of-steel-blades', 'https://clash.tokizu.app.evil.test'), null);
    assert.equal(tokizuReturnOrigin('sumi', 'https://clash.tokizu.app'), null);
    assert.equal(allowedOrigins().includes('https://clashofsteelblades.acidlemon.com'), true);
    assert.equal(allowedOrigins().includes('https://www.acidlemon.com'), true);
    assert.equal(allowedOrigins().includes('https://frontlines.acidlemon.com'), false);
    assert.equal(allowedOrigins().includes('http://clash.tokizu.app'), false);
    assert.equal(allowedOrigins().includes('https://clash.tokizu.app.evil.test'), false);
  });

  test('extra origins from the environment are still added beside the Tokizu list', () => {
    process.env.ACIDLEMON_EXTRA_ORIGINS = ' https://preview.example , https://clash.tokizu.app ';
    try {
      const origins = allowedOrigins();
      assert.equal(origins.includes('https://preview.example'), true);
      assert.equal(origins.filter((origin) => origin === 'https://clash.tokizu.app').length, 1);
    } finally {
      delete process.env.ACIDLEMON_EXTRA_ORIGINS;
    }
  });

  test('credentialed CORS echoes each Tokizu origin and rejects lookalikes', () => {
    for (const origin of Object.values(TOKIZU_GAME_ORIGINS)) {
      const res = response();
      assert.equal(cors({ method: 'OPTIONS', headers: { origin } }, res, ['POST']), true);
      assert.equal(res.statusCode, 204);
      assert.equal(res.headers['access-control-allow-origin'], origin);
      assert.equal(res.headers['access-control-allow-credentials'], 'true');
    }
    for (const origin of [
      'https://clash.tokizu.app.evil.test',
      'https://evil.clash.tokizu.app',
      'http://clash.tokizu.app',
      'https://frontlines.acidlemon.com',
    ]) {
      const res = response();
      cors({ method: 'OPTIONS', headers: { origin } }, res, ['GET']);
      assert.equal(res.headers['access-control-allow-origin'], undefined, origin);
      assert.equal(res.headers['access-control-allow-credentials'], undefined, origin);
    }
    const acidlemon = response();
    cors({ method: 'GET', headers: { origin: 'https://clashofsteelblades.acidlemon.com' } }, acidlemon, ['GET']);
    assert.equal(acidlemon.headers['access-control-allow-origin'], 'https://clashofsteelblades.acidlemon.com');
  });

  test('the browser client talks to id.tokizu.app only from a Tokizu page', () => {
    assert.equal(serviceBaseForHostname('clash.tokizu.app'), 'https://id.tokizu.app');
    assert.equal(serviceBaseForHostname('TOKIZU.APP'), 'https://id.tokizu.app');
    assert.equal(serviceBaseForHostname('climb.tokizu.app.'), 'https://id.tokizu.app');
    assert.equal(serviceBaseForHostname('clashofsteelblades.acidlemon.com'), 'https://id.acidlemon.com');
    assert.equal(serviceBaseForHostname('nottokizu.app'), 'https://id.acidlemon.com');
    assert.equal(serviceBaseForHostname('clash.tokizu.app.evil.test'), 'https://id.acidlemon.com');
    assert.equal(serviceBaseForHostname(''), 'https://id.acidlemon.com');
    assert.equal(new AcidlemonId({ app: 'clash-of-steel-blades' }).base, 'https://id.acidlemon.com');
    assert.equal(
      new AcidlemonId({ app: 'clash-of-steel-blades', base: 'https://id.acidlemon.com/' }).base,
      'https://id.acidlemon.com',
    );
  });

  test('magic links for id.tokizu.app stay on that host even when ID_URL points at Acidlemon', () => {
    process.env.ID_URL = 'https://id.acidlemon.com/custom';
    assert.equal(magicLinkBase({ headers: { host: 'id.tokizu.app' } }), 'https://id.tokizu.app');
    assert.equal(magicLinkBase({ headers: { host: 'id.acidlemon.com' } }), 'https://id.acidlemon.com/custom');
    delete process.env.ID_URL;
    assert.equal(magicLinkBase({ headers: { host: 'id.acidlemon.com' } }), 'https://id.acidlemon.com');
    assert.equal(magicLinkBase({ headers: { host: 'acidlemon-id-git-foo.vercel.app' } }), 'https://acidlemon-id-git-foo.vercel.app');
  });

  test('id.tokizu.app is a production sign-in host and id.acidlemon.com still is', () => {
    const previous = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = 'production';
    const lines = [];
    const write = console.log;
    console.log = (line) => lines.push(line);
    try {
      logSigninSuccess({ headers: { host: 'id.tokizu.app' }, query: {} }, 'clash-of-steel-blades');
      logSigninSuccess({ headers: { host: 'id.acidlemon.com' }, query: {} }, 'sumi');
      logSigninSuccess({ headers: { host: 'evil.example' }, query: {} }, 'sumi');
    } finally {
      console.log = write;
      if (previous === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = previous;
    }
    const events = lines.map((line) => JSON.parse(line));
    assert.equal(events[0].host, 'id.tokizu.app');
    assert.equal(events[0].internal, false);
    assert.deepEqual(events[0].internal_reasons, []);
    assert.equal(events[1].internal, false);
    assert.equal(events[2].internal, true);
    assert.equal(events[2].internal_reasons.includes('preview_host'), true);
    assert.equal(isProductionIdHost('id.tokizu.app'), true);
    assert.equal(isProductionIdHost('id.acidlemon.com'), true);
    assert.equal(isProductionIdHost('id.tokizu.app.evil.com'), false);
  });

  test('a Clash sign-in on Tokizu returns to clash.tokizu.app with a Tokizu cookie', async () => {
    const requested = await call(requestLink, {
      method: 'POST',
      url: '/api/auth/request',
      host: 'id.tokizu.app',
      origin: 'https://clash.tokizu.app',
      body: { email: 'clash-player@example.test', app: 'clash-of-steel-blades', next: '/fight?x=1' },
    });
    assert.equal(requested.statusCode, 200);
    assert.equal(state.mail.length, 1);
    const link = new URL(state.mail[0].link);
    assert.equal(link.host, 'id.tokizu.app');
    const token = link.searchParams.get('token');
    assert.equal(state.blobs.get(paths.loginToken(token)).returnOrigin, 'https://clash.tokizu.app');

    const verified = await call(verifyLink, {
      method: 'GET',
      url: `/api/auth/verify?token=${token}`,
      host: 'id.tokizu.app',
    });
    assert.equal(verified.statusCode, 302);
    assert.equal(verified.headers.location, 'https://clash.tokizu.app/fight?x=1&auth=ok');
    assert.match(verified.headers['set-cookie'], TOKIZU_COOKIE);
    assert.equal(verified.headers['set-cookie'].includes('acidlemon.com'), false);
    const session = readSession({ headers: { cookie: verified.headers['set-cookie'].split(';')[0] } });
    assert.equal(session.email, 'clash-player@example.test');

    const signedOut = await call(logout, {
      method: 'POST',
      url: '/api/auth/logout',
      host: 'id.tokizu.app',
      origin: 'https://clash.tokizu.app',
    });
    assert.equal(signedOut.statusCode, 200);
    assert.match(signedOut.headers['set-cookie'], TOKIZU_COOKIE);
    assert.match(signedOut.headers['set-cookie'], /Max-Age=0/);
  });

  test('Clash on Acidlemon still returns to the Acidlemon origin with the Acidlemon cookie', async () => {
    process.env.ID_URL = 'https://id.acidlemon.com';
    const requested = await call(requestLink, {
      method: 'POST',
      url: '/api/auth/request',
      host: 'id.acidlemon.com',
      origin: 'https://clashofsteelblades.acidlemon.com',
      body: { email: 'acidlemon-player@example.test', app: 'clash-of-steel-blades', next: '/ready' },
    });
    assert.equal(requested.statusCode, 200);
    const link = new URL(state.mail[0].link);
    assert.equal(link.origin, 'https://id.acidlemon.com');
    const token = link.searchParams.get('token');
    assert.equal(state.blobs.get(paths.loginToken(token)).returnOrigin, undefined);

    const verified = await call(verifyLink, {
      method: 'GET',
      url: link.pathname + link.search,
      host: 'id.acidlemon.com',
      origin: 'https://clashofsteelblades.acidlemon.com',
    });
    assert.equal(verified.statusCode, 302);
    assert.equal(verified.headers.location, 'https://clashofsteelblades.acidlemon.com/ready?auth=ok');
    assert.match(verified.headers['set-cookie'], ACIDLEMON_COOKIE);
    assert.equal(verified.headers['set-cookie'].includes('tokizu'), false);

    const signedOut = await call(logout, {
      method: 'POST',
      host: 'id.acidlemon.com',
      origin: 'https://clashofsteelblades.acidlemon.com',
    });
    assert.match(signedOut.headers['set-cookie'], ACIDLEMON_COOKIE);
    assert.match(signedOut.headers['set-cookie'], /Max-Age=0/);
  });

  test('a Tokizu return origin cannot be borrowed by another app or by a lookalike host', async () => {
    const requested = await call(requestLink, {
      method: 'POST',
      host: 'id.tokizu.app',
      origin: 'https://clash.tokizu.app',
      body: { email: 'cyber-player@example.test', app: 'cyberhell', next: '/pack' },
    });
    assert.equal(requested.statusCode, 200);
    const token = new URL(state.mail[0].link).searchParams.get('token');
    assert.equal(state.blobs.get(paths.loginToken(token)).returnOrigin, undefined);
    const verified = await call(verifyLink, {
      method: 'GET',
      url: `/api/auth/verify?token=${token}`,
      host: 'id.tokizu.app.evil.com',
    });
    assert.equal(verified.headers.location, 'https://cyberhell.acidlemon.com/pack?auth=ok');
    assert.match(verified.headers['set-cookie'], ACIDLEMON_COOKIE);

    state.blobs.clear();
    state.mail.length = 0;
    const cyber = await call(requestLink, {
      method: 'POST',
      host: 'id.tokizu.app',
      origin: 'https://cyberhell.tokizu.app',
      body: { email: 'cyber-home@example.test', app: 'cyberhell', next: '/' },
    });
    assert.equal(cyber.statusCode, 200);
    const cyberToken = new URL(state.mail[0].link).searchParams.get('token');
    const home = await call(verifyLink, {
      method: 'GET',
      url: `/api/auth/verify?token=${cyberToken}`,
      host: 'id.tokizu.app',
    });
    assert.equal(home.headers.location, 'https://cyberhell.tokizu.app/?auth=ok');
    assert.match(home.headers['set-cookie'], TOKIZU_COOKIE);
    assert.equal(cookieDomainForHost('id.tokizu.app'), TOKIZU_COOKIE_DOMAIN);
  });
});
