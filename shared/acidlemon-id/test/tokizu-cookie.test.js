// Cookie domain follows the id host. id.acidlemon.com stays on .acidlemon.com.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'tokizu-cookie-session-secret';
process.env.ID_SECRET = 'tokizu-cookie-id-secret';
delete process.env.COOKIE_DOMAIN;
delete process.env.ID_URL;

const { sessionCookie, clearCookie, readSession } = await import('../lib/session.js');
const {
  cookieDomainForHost, magicLinkBase, isProductionIdHost,
  ACIDLEMON_COOKIE_DOMAIN, TOKIZU_COOKIE_DOMAIN,
} = await import('../lib/hosts.js');
const { serviceBaseForHostname, AcidlemonId } = await import('../client/acidlemon-id.js');
const { logSigninSuccess } = await import('../lib/signinEvent.js');
const { default: logout } = await import('../api/auth/logout.js');

const ACIDLEMON_COOKIE = /Domain=\.acidlemon\.com; Path=\/; HttpOnly; Secure; SameSite=Lax/;
const TOKIZU_COOKIE = /Domain=\.tokizu\.app; Path=\/; HttpOnly; Secure; SameSite=Lax/;

function response() {
  return {
    statusCode: 0,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    end(body) { this.body = body ?? null; return this; },
  };
}

describe('Tokizu cookie domain', () => {
  test('an omitted host still sets only the Acidlemon cookie', () => {
    const cookie = sessionCookie('Player@Example.com ');
    assert.match(cookie, ACIDLEMON_COOKIE);
    assert.equal(cookie.includes('tokizu'), false);
    assert.match(cookie, /Max-Age=2592000/);
    assert.match(clearCookie(), ACIDLEMON_COOKIE);
    assert.match(clearCookie(), /Max-Age=0/);
    assert.equal(cookieDomainForHost(undefined), ACIDLEMON_COOKIE_DOMAIN);
    assert.equal(cookieDomainForHost('id.acidlemon.com'), ACIDLEMON_COOKIE_DOMAIN);
    assert.equal(cookieDomainForHost('id.acidlemon.com:443'), ACIDLEMON_COOKIE_DOMAIN);
    const session = readSession({ headers: { cookie: cookie.split(';')[0] } });
    assert.equal(session.email, 'player@example.com');
  });

  test('id.tokizu.app sets a Tokizu cookie even when COOKIE_DOMAIN is Acidlemon', () => {
    process.env.COOKIE_DOMAIN = ACIDLEMON_COOKIE_DOMAIN;
    try {
      const cookie = sessionCookie('player@example.test', 'ID.TOKIZU.APP:443');
      assert.match(cookie, TOKIZU_COOKIE);
      assert.equal(cookie.includes('acidlemon.com'), false);
      assert.match(clearCookie('id.tokizu.app.'), TOKIZU_COOKIE);
      assert.match(clearCookie('id.tokizu.app.'), /Max-Age=0/);
      assert.match(sessionCookie('player@example.test', 'id.acidlemon.com'), ACIDLEMON_COOKIE);
      assert.equal(cookieDomainForHost('preview.vercel.app'), ACIDLEMON_COOKIE_DOMAIN);
      assert.equal(cookieDomainForHost('id.tokizu.app.evil.com'), ACIDLEMON_COOKIE_DOMAIN);
      assert.equal(cookieDomainForHost('clash.tokizu.app'), ACIDLEMON_COOKIE_DOMAIN);
      assert.equal(cookieDomainForHost('not-id.tokizu.app'), ACIDLEMON_COOKIE_DOMAIN);
      assert.equal(cookieDomainForHost('id.tokizu.app'), TOKIZU_COOKIE_DOMAIN);
    } finally {
      delete process.env.COOKIE_DOMAIN;
    }
  });

  test('magic links for id.tokizu.app stay on that host', () => {
    process.env.ID_URL = 'https://id.acidlemon.com/custom';
    try {
      assert.equal(magicLinkBase({ headers: { host: 'id.tokizu.app' } }), 'https://id.tokizu.app');
      assert.equal(magicLinkBase({ headers: { host: 'id.acidlemon.com' } }), 'https://id.acidlemon.com/custom');
    } finally {
      delete process.env.ID_URL;
    }
    assert.equal(magicLinkBase({ headers: { host: 'id.acidlemon.com' } }), 'https://id.acidlemon.com');
    assert.equal(
      magicLinkBase({ headers: { host: 'acidlemon-id-git-foo.vercel.app' } }),
      'https://acidlemon-id-git-foo.vercel.app',
    );
  });

  test('id.tokizu.app and id.acidlemon.com are production sign-in hosts', () => {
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
      new AcidlemonId({ app: 'climb', base: 'https://id.acidlemon.com/' }).base,
      'https://id.acidlemon.com',
    );
  });

  test('logout clears the cookie for the host that was called', async () => {
    const tokizu = response();
    await logout({ method: 'POST', headers: { host: 'id.tokizu.app', origin: 'https://clash.tokizu.app' } }, tokizu);
    assert.equal(tokizu.statusCode, 200);
    assert.match(tokizu.headers['set-cookie'], TOKIZU_COOKIE);
    assert.match(tokizu.headers['set-cookie'], /Max-Age=0/);

    const acidlemon = response();
    await logout({ method: 'POST', headers: { host: 'id.acidlemon.com', origin: 'https://clashofsteelblades.acidlemon.com' } }, acidlemon);
    assert.equal(acidlemon.statusCode, 200);
    assert.match(acidlemon.headers['set-cookie'], ACIDLEMON_COOKIE);
    assert.match(acidlemon.headers['set-cookie'], /Max-Age=0/);
  });
});
