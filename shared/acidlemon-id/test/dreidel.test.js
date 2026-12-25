// Dreidel save, leaderboard, CORS, and account-cleanup contracts. Blob/session/mail are in memory.
import { mock, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

if (typeof mock.module !== 'function') {
  throw new Error('module mocks required: run with --experimental-test-module-mocks');
}

delete process.env.DREIDEL_ORIGIN;
process.env.SESSION_SECRET = 'mock-dreidel-session';
process.env.ID_SECRET = 'mock-dreidel-ids';
const state = {
  blobs: new Map(), versions: new Map(), revision: 0,
  snapshotFetches: 0, listCalls: 0, snapshotConflicts: 0, listedReads: 0, mail: [],
  failLeaderboardWrites: false, conflictNextLeaderboardPut: false,
};
const clone = (value) => value == null ? null : structuredClone(value);
function write(path, value) {
  state.blobs.set(path, clone(value));
  state.versions.set(path, String(++state.revision));
}
function remove(path) {
  state.versions.delete(path);
  return state.blobs.delete(path);
}

mock.module('../lib/store.js', {
  cache: true,
  exports: {
    async getJson(path) { return clone(state.blobs.get(path)); },
    async getSnapshot(path) {
      state.snapshotFetches += 1;
      if (!state.blobs.has(path)) return null;
      state.snapshotFetches += 1;
      return clone(state.blobs.get(path));
    },
    async getJsonVersioned(path) {
      return state.blobs.has(path) ? { value: clone(state.blobs.get(path)), etag: state.versions.get(path) } : null;
    },
    async putJsonIfCurrent(path, value, etag) {
      if (path === state.failSnapshotWriteFor || state.failLeaderboardWrites && path.startsWith('id/leaderboard')) {
        throw new Error('store down');
      }
      const current = state.versions.get(path) ?? null;
      if (current !== etag) return false;
      if (path.startsWith('id/leaderboard-boards/') && state.snapshotConflicts > 0) {
        state.snapshotConflicts -= 1;
        return false;
      }
      if (state.conflictNextLeaderboardPut && path === paths.leaderboardEntry('dreidel', UID)) {
        state.conflictNextLeaderboardPut = false;
        write(path, {
          user_id: UID, app: 'dreidel', name: 'Other writer',
          gelt: 250, wins: 1, updated_at: '2026-01-01T00:00:00.000Z',
        });
        return false;
      }
      write(path, value);
      return true;
    },
    async putJson(path, value) { write(path, value); },
    async listPrefix(prefix) {
      state.listCalls += 1;
      return [...state.blobs.keys()].filter((path) => path.startsWith(prefix)).map((pathname) => ({ pathname, url: pathname }));
    },
    async listPage(prefix, limit, cursor) {
      state.listCalls += 1;
      const keys = [...state.blobs.keys()].filter((path) => path.startsWith(prefix)).sort();
      const start = cursor ? keys.findIndex((key) => key > cursor) : 0;
      const page = start < 0 ? [] : keys.slice(start, start + limit);
      return { blobs: page.map((pathname) => ({ pathname, url: pathname })),
        cursor: start >= 0 && start + limit < keys.length ? page.at(-1) : null };
    },
    async removeByPath(path) { remove(path); },
    async fetchJson(url) { return clone(state.blobs.get(url)); },
    async readListedJson(blob) {
      state.listedReads += 1;
      const row = clone(state.blobs.get(blob.url));
      await state.afterListedRead?.(blob.pathname, row);
      return row;
    },
    async removePrefix(prefix) {
      let count = 0;
      for (const path of state.blobs.keys()) {
        if (path.startsWith(prefix) && remove(path)) count += 1;
      }
      return count;
    },
    async removeExact(path) { return remove(path) ? 1 : 0; },
  },
});
mock.module('../lib/mailgun.js', {
  cache: true,
  exports: {
    async sendMagicLink(to, url, app) { state.mail.push({ to, url, app }); },
    async sendAccountDeletedReceipt(to, app) { state.mail.push({ to, app, deletion: true }); },
  },
});

const { userId } = await import('../lib/ids.js');
const { sessionCookie } = await import('../lib/session.js');
const { APPS, APP_IDS } = await import('../lib/apps.js');
const { paths } = await import('../lib/schema.js');
const { easternDate, rebuildLeaderboard, recordScore } = await import('../lib/leaderboard.js');
const store = await import('../lib/store.js');
const { default: saves } = await import('../api/saves/index.js');
const { default: attach } = await import('../api/saves/attach.js');
const { default: leaderboard } = await import('../api/leaderboard.js');
const { default: me } = await import('../api/auth/me.js');
const { default: requestLink } = await import('../api/auth/request.js');
const { default: verifyLink } = await import('../api/auth/verify.js');
const { default: leaderboardName } = await import('../api/leaderboard-name.js');
const { default: logout } = await import('../api/auth/logout.js');
const { default: deleteAccount } = await import('../api/auth/delete-account.js');
const { default: prefs } = await import('../api/prefs.js');

const EMAIL = 'player@example.test';
const OTHER_EMAIL = 'other@example.test';
const UID = userId(EMAIL);
const OTHER_UID = userId(OTHER_EMAIL);
const ORIGIN = 'https://spin.acidlemon.com';
const PRODUCTION_ORIGINS = [ORIGIN, 'https://dreidel.acidlemon.com'];
const COOKIE = 'signed';
const COLLECTION = { purse: 0, equipped: 'walnut', owned: ['walnut'], israel: false };
const endpoints = [
  [me, ['GET']], [requestLink, ['POST']], [logout, ['POST']], [deleteAccount, ['POST']],
  [prefs, ['GET', 'PUT']], [saves, ['GET', 'PUT']], [attach, ['POST']], [leaderboard, ['GET', 'POST']],
  [leaderboardName, ['GET', 'PUT']],
];

function response() {
  return {
    statusCode: 0, headers: {}, body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    writeHead(code, headers) { this.status(code); for (const [key, value] of Object.entries(headers)) this.setHeader(key, value); return this; },
    end(body) { this.body = body ?? null; return this; },
  };
}

let client = 0;
async function call(handler, {
  method = 'GET', url = '/', body, cookie = '', origin = ORIGIN, headers = {}, ip = `test-${client}`,
} = {}) {
  const parsed = new URL(url, 'https://id.test');
  const req = {
    method, url: parsed.pathname + parsed.search,
    query: Object.fromEntries(parsed.searchParams), body,
    headers: { host: 'id.acidlemon.com', origin, cookie: cookie === COOKIE ? sessionCookie(EMAIL).split(';')[0]
      : cookie === 'other-signed' ? sessionCookie(OTHER_EMAIL).split(';')[0] : cookie, ...headers },
    socket: { remoteAddress: ip },
  };
  const res = response();
  await handler(req, res);
  return { res, data: res.body ? JSON.parse(res.body) : null };
}

function collection(purse = 0) { return { ...COLLECTION, purse }; }

beforeEach(() => {
  client += 1;
  state.blobs.clear();
  state.versions.clear();
  state.revision = 0;
  state.snapshotFetches = 0;
  state.listCalls = 0;
  state.listedReads = 0;
  state.mail.length = 0;
  state.snapshotConflicts = 0;
  state.failLeaderboardWrites = false;
  state.conflictNextLeaderboardPut = false;
  state.afterListedRead = null;
  state.failSnapshotWriteFor = null;
});

describe('Dreidel identity contracts', { concurrency: false }, () => {
  test('registers the production app and honors a fresh-process staging override', () => {
    assert.ok(APP_IDS.includes('dreidel'));
    assert.equal(APPS.dreidel.origin, ORIGIN);
    assert.equal(APPS.dreidel.label, 'Chanukah Spin');
    assert.deepEqual(APPS.dreidel.kinds, ['collection']);
    assert.equal(APPS.dreidel.leaderboard, true);
    const cwd = fileURLToPath(new URL('..', import.meta.url));
    const source = "import { APPS, allowedOrigins } from './lib/apps.js'; process.stdout.write(JSON.stringify({ origin: APPS.dreidel.origin, allowedOrigins: allowedOrigins() }))";
    const run = (origin) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source], {
      cwd, encoding: 'utf8', env: { ...process.env, DREIDEL_ORIGIN: origin, ACIDLEMON_EXTRA_ORIGINS: '' },
    }));
    for (const [configuredOrigin, expectedOrigin] of [
      ['', ORIGIN], ['https://dreidel-stage.acidlemon.com', 'https://dreidel-stage.acidlemon.com'],
    ]) {
      const result = run(configuredOrigin);
      assert.equal(result.origin, expectedOrigin);
      for (const productionOrigin of PRODUCTION_ORIGINS) assert.ok(result.allowedOrigins.includes(productionOrigin));
    }
  });

  test('echoes exact credentialed CORS origins and answers JSON preflight on every client endpoint', async () => {
    const previous = process.env.ACIDLEMON_EXTRA_ORIGINS;
    const preview = 'https://dreidel-git-feature-team.vercel.app';
    process.env.ACIDLEMON_EXTRA_ORIGINS = `${preview}, https://another-preview.example`;
    try {
      for (const [handler, methods] of endpoints) {
        for (const origin of [...PRODUCTION_ORIGINS, preview]) {
          for (const requested of methods) {
            const { res } = await call(handler, {
              method: 'OPTIONS', origin,
              headers: { 'access-control-request-method': requested, 'access-control-request-headers': 'content-type' },
            });
            assert.equal(res.statusCode, 204);
            assert.equal(res.headers['access-control-allow-origin'], origin);
            assert.equal(res.headers['access-control-allow-credentials'], 'true');
            assert.ok(res.headers['access-control-allow-methods'].split(', ').includes(requested));
            assert.ok(res.headers['access-control-allow-headers'].toLowerCase().includes('content-type'));
          }
        }
      }
      const { res } = await call(leaderboard, { method: 'OPTIONS', origin: 'https://dreidel.acidlemon.com.attacker.test' });
      assert.equal(res.statusCode, 204);
      assert.equal(res.headers['access-control-allow-origin'], undefined);
    } finally {
      if (previous === undefined) delete process.env.ACIDLEMON_EXTRA_ORIGINS;
      else process.env.ACIDLEMON_EXTRA_ORIGINS = previous;
    }
  });

  test('allows only exact HTTPS preview origins for the Vercel project namespace', async () => {
    const preview = 'https://dreidel-git-feature-a1-joel-citrons-projects.vercel.app';
    for (const [handler, methods] of endpoints) {
      const { res } = await call(handler, { method: 'OPTIONS', origin: preview });
      assert.equal(res.statusCode, 204);
      assert.equal(res.headers['access-control-allow-origin'], preview);
      assert.equal(res.headers['access-control-allow-credentials'], 'true');
      assert.equal(res.headers['access-control-allow-methods'], [...methods, 'OPTIONS'].join(', '));
    }
    for (const origin of [
      'https://joel-citrons-projects.vercel.app',
      'https://dreidel-other-team.vercel.app',
      preview.replace('https:', 'http:'),
      preview.replace('dreidel-', 'extra.dreidel-'),
      preview.replace('dreidel-', 'user@dreidel-'),
      preview + '.example.test', preview + ':443', preview + '/', preview + '\n',
    ]) {
      const { res } = await call(leaderboard, { method: 'OPTIONS', origin });
      assert.equal(res.headers['access-control-allow-origin'], undefined, origin);
      assert.equal(res.headers['access-control-allow-credentials'], undefined, origin);
    }
  });

  test('serves the client’s auth requests with credentialed CORS', async () => {
    for (const [index, origin] of PRODUCTION_ORIGINS.entries()) {
      const cases = [
        [me, { url: '/api/auth/me', origin }, 401],
        [me, { url: '/api/auth/me', cookie: COOKIE, origin }, 200],
        [requestLink, {
          method: 'POST', url: '/api/auth/request', origin,
          body: { email: index ? 'other@example.test' : EMAIL, app: 'dreidel', next: '/?auth=ok' },
        }, 200],
        [logout, { method: 'POST', url: '/api/auth/logout', cookie: COOKIE, origin }, 200],
      ];
      for (const [handler, options, status] of cases) {
        const { res } = await call(handler, options);
        assert.equal(res.statusCode, status);
        assert.equal(res.headers['access-control-allow-origin'], origin);
        assert.equal(res.headers['access-control-allow-credentials'], 'true');
      }
    }
    const token = [...state.blobs.values()].find((value) => value.next);
    assert.equal(token.next, '/?auth=ok');
  });

  test('requires sign-in for PUT, stores the exact collection, lists and updates saves, and validates attach items', async () => {
    const body = { app: 'dreidel', kind: 'collection', id: 'main', payload: collection() };
    let result = await call(saves, { method: 'PUT', url: '/api/saves', body });
    assert.equal(result.res.statusCode, 401);

    result = await call(saves, { method: 'PUT', url: '/api/saves', body, cookie: COOKIE });
    assert.equal(result.res.statusCode, 200);
    assert.equal(result.res.headers['access-control-allow-origin'], ORIGIN);
    assert.equal(result.res.headers['access-control-allow-credentials'], 'true');
    assert.deepEqual(Object.keys(result.data), ['save']);
    assert.deepEqual(result.data.save.payload, body.payload);
    const created = result.data.save.created_at;

    result = await call(saves, { url: '/api/saves?app=dreidel&kind=collection', cookie: COOKIE });
    assert.equal(result.res.statusCode, 200);
    assert.equal(result.data.saves.length, 1);
    assert.equal(result.data.saves[0].id, 'main');

    const items = [
      { kind: 'collection', id: 'main', payload: collection(25) },
      { kind: 'collection', id: 'backup', payload: collection(50) },
      { kind: 'collection', id: 'main', payload: { ...collection(), israel: 'yes' } },
    ];
    result = await call(attach, { method: 'POST', url: '/api/saves/attach', body: { app: 'dreidel', items }, cookie: COOKIE });
    assert.equal(result.res.statusCode, 200);
    assert.equal(result.data.attached, 1);
    assert.deepEqual(result.data.results.map((row) => row.ok), [true, false, false]);
    result = await call(saves, { url: '/api/saves?app=dreidel&kind=collection', cookie: COOKIE });
    assert.equal(result.data.saves.length, 1);
    assert.equal(result.data.saves[0].payload.purse, 25);
    assert.equal(result.data.saves[0].created_at, created);
    assert.ok(result.data.saves[0].updated_at >= created);
    assert.equal(state.blobs.has(paths.leaderboardEntry('dreidel', UID)), false);
  });

  test('enforces closed collection shape, purse bounds, skin id and ownership rules, and app isolation', async () => {
    const longId = 'a'.repeat(40);
    const owned = [longId, ...Array.from({ length: 63 }, (_, i) => `skin-${i}`)];
    const valid = { purse: 1_000_000, equipped: longId, owned, israel: true, wins: 100_000, nights: [1, 8] };
    // Old clients could have saved syntactically valid IDs outside the catalog.
    write(paths.save('dreidel', UID, 'collection', 'main'), { payload: valid });
    let result = await call(saves, {
      method: 'PUT', url: '/api/saves', cookie: COOKIE,
      body: { app: 'dreidel', kind: 'collection', id: 'main', payload: valid },
    });
    assert.equal(result.res.statusCode, 200);

    const invalid = [
      ...[-1, 100_001, 1.2, '1', null].map((wins) => ({ ...collection(), wins })),
      ...[[0], [9], [2, 2], [3.5], ['1'], null].map((nights) => ({ ...collection(), nights })),
      { ...collection(), extra: true }, { ...collection(), updatedAt: null },
      { ...collection(), purse: '12' }, { ...collection(), purse: -1 },
      { ...collection(), purse: 1_000_001 }, { ...collection(), purse: 1.5 },
      { ...collection(), equipped: 'a'.repeat(41), owned: ['a'.repeat(41)] },
      { ...collection(), owned: ['walnut', '../gold', 'Uppercase'] },
      { ...collection(), owned: ['walnut', 'walnut'] },
      { ...collection(), owned: Array.from({ length: 65 }, (_, i) => `skin-${i}`) },
      { ...collection(), equipped: 'not-owned' }, { ...collection(), israel: 1 },
    ];
    for (const payload of invalid) {
      result = await call(saves, {
        method: 'PUT', url: '/api/saves', cookie: COOKIE,
        body: { app: 'dreidel', kind: 'collection', id: 'main', payload },
      });
      assert.equal(result.res.statusCode, 400, JSON.stringify(payload));
    }
    for (const app of APP_IDS.filter((id) => id !== 'dreidel')) {
      result = await call(saves, {
        method: 'PUT', url: '/api/saves', cookie: COOKIE,
        body: { app, kind: 'collection', id: 'main', payload: collection() },
      });
      assert.equal(result.res.statusCode, 400, app);
    }
  });

  test('syncs skin-only collections with game progress and rejects unknown IDs and other users', async () => {
    const read = (cookie) => call(saves, { url: '/api/saves?app=dreidel&kind=collection', cookie });
    const put = (payload, cookie = COOKIE) => call(saves, {
      method: 'PUT', url: '/api/saves', cookie, body: { app: 'dreidel', kind: 'collection', id: 'main', payload },
    });
    const selected = 'yemenite-filigree-disc--brass';
    const skins = { owned_skins: ['walnut', selected], selected_skin: selected };
    assert.equal((await put(skins, 'guest')).res.statusCode, 401);
    const fresh = await put(skins, 'other-signed');
    assert.equal(fresh.res.statusCode, 200);
    assert.deepEqual(fresh.data.save.payload, { purse: 0, israel: false, owned: skins.owned_skins, equipped: selected, ...skins });
    assert.deepEqual((await read(COOKIE)).data.saves, []);
    await put({ ...collection(99), rankedGelt: 42, israel: true, wins: 5, nights: [1, 4] });
    const saved = await put(skins);
    assert.equal(saved.res.statusCode, 200);
    assert.deepEqual((await read(COOKIE)).data.saves[0].payload, {
      purse: 99, rankedGelt: 42, israel: true, wins: 5, nights: [1, 4],
      owned: skins.owned_skins, equipped: selected, ...skins,
    });
    assert.equal((await read('other-signed')).data.saves[0].payload.purse, 0);
    const invalid = [
      { owned_skins: 'walnut', selected_skin: 'walnut' }, { owned_skins: ['walnut'] },
      { ...skins, selected_skin: 'silver' }, { ...skins, owned_skins: Array(65).fill(selected) },
      { ...skins, owned_skins: [selected, selected] }, { ...skins, extra: 'x'.repeat(513 * 1024) },
      { owned_skins: ['made-up-skin'], selected_skin: 'made-up-skin' },
      { ...collection(), owned: ['walnut', 'made-up-skin'] },
      { ...collection(), ...skins },
    ];
    for (const payload of invalid) assert.equal((await put(payload)).res.statusCode, 400);
    assert.deepEqual((await read(COOKIE)).data.saves[0], saved.data.save);
    assert.equal((await put({ ...collection(100), owned: ['walnut', 'olive'], equipped: 'olive' })).res.statusCode, 200);
    const latest = (await read(COOKIE)).data.saves[0].payload;
    assert.deepEqual(latest.owned_skins, ['walnut', selected, 'olive']);
    assert.equal(latest.selected_skin, 'olive');
  });

  test('publishes ordered public pseudonyms with default and clamped limits, and rejects unsupported apps', async () => {
    const rows = [
      { name: EMAIL, gelt: 900, wins: 3, updated_at: '2026-01-02T00:00:00.000Z' },
      { display_name: 'Early', gelt: 900, wins: 3, updated_at: '2026-01-01T00:00:00.000Z' },
      { display_name: 'More Wins', gelt: 900, wins: 4, updated_at: '2026-01-03T00:00:00.000Z' },
      ...Array.from({ length: 297 }, (_, i) => ({
        name: 'Player', gelt: 890 - i, wins: i % 4, updated_at: '2026-01-01T00:00:00.000Z',
      })),
    ];
    rows.forEach((row, i) => {
      const uid = String(i + 1).padStart(32, '0');
      write(paths.leaderboardEntry('dreidel', uid), { ...row, user_id: uid, app: 'dreidel' });
    });
    await rebuildLeaderboard(store, 'dreidel');
    const listsBeforeGet = state.listCalls;
    const result = await call(leaderboard, { url: '/api/leaderboard?app=dreidel' });
    assert.equal(result.res.statusCode, 200);
    assert.equal(state.snapshotFetches, 2);
    assert.equal(state.listCalls, listsBeforeGet);
    assert.equal(result.res.headers['cache-control'], 'no-store');
    assert.equal(result.res.headers['cdn-cache-control'], undefined);
    assert.equal(result.res.headers['access-control-allow-origin'], ORIGIN);
    assert.equal(result.res.headers['access-control-allow-credentials'], 'true');
    assert.equal(result.data.entries.length, 10);
    assert.deepEqual(result.data.entries.slice(0, 3).map((entry) => [entry.gelt, entry.wins]), [[900, 4], [900, 3], [900, 3]]);
    assert.deepEqual(Object.keys(result.data.entries[0]), ['name', 'gelt', 'wins']);
    assert.deepEqual(result.data.entries.slice(0, 2).map((entry) => entry.name), ['More Wins', 'Early']);
    assert.match(result.data.entries[2].name, /^Spinner /);
    assert.equal(JSON.stringify(result.data).includes(EMAIL), false);
    assert.equal((await call(leaderboard, { url: '/api/leaderboard?app=dreidel&limit=0' })).data.entries.length, 1);
    assert.equal((await call(leaderboard, { url: '/api/leaderboard?app=dreidel&limit=999' })).data.entries.length, 50);
    const unknown = await call(leaderboard, { url: '/api/leaderboard?app=missing' });
    assert.equal(unknown.res.statusCode, 400);
    assert.deepEqual(unknown.data, { error: 'Unknown app.' });
    const unsupported = await call(leaderboard, { url: '/api/leaderboard?app=cyberkart' });
    assert.equal(unsupported.res.statusCode, 400);
    assert.ok(unsupported.data.error);
  });

  test('lazily expands old warm and partial snapshots to 100 without changing their scores', async () => {
    const rows = Array.from({ length: 122 }, (_, index) => ({
      user_id: index.toString(16).padStart(32, '0'), app: 'dreidel',
      gelt: index, wins: 121 - index, updated_at: '2026-11-26T00:00:00.000Z',
    }));
    for (const row of rows) write(paths.leaderboardEntry('dreidel', row.user_id), row);
    for (const [board, cursor, first] of [['gelt', null, 121], ['wins', rows[99].user_id + '.json', 0]]) {
      const path = paths.leaderboardSnapshot('dreidel', board);
      const oldRows = board === 'gelt' ? rows.slice(-50).reverse() : rows.slice(0, 50);
      write(path, { rows: oldRows, cursor, revision: 'existing-fence' });
      const url = `/api/leaderboard?app=dreidel&board=${board}&limit=101`;
      const pending = await call(leaderboard, { url });
      assert.equal(pending.res.statusCode, 503);
      assert.equal(pending.res.headers['retry-after'], '1');
      const result = await call(leaderboard, { url });
      assert.equal(result.res.statusCode, 200);
      assert.deepEqual(result.data.entries.map(({ gelt }) => gelt),
        Array.from({ length: 100 }, (_, i) => board === 'gelt' ? first - i : first + i));
      assert.equal(state.blobs.get(path).revision, 'existing-fence');
      const reads = state.listedReads;
      assert.deepEqual((await call(leaderboard, { url })).data, result.data);
      assert.equal((await call(leaderboard, { url: url.split('&limit=')[0] })).data.entries.length, 20);
      assert.equal(state.listedReads, reads);
    }
  });

  test('keeps leaderboard reads and writes isolated in both directions even for the same player', async () => {
    const post = (app, gelt) => call(leaderboard, { method: 'POST', cookie: COOKIE, body: { app, gelt, wins: 1 } });
    const read = (app) => call(leaderboard, { url: `/api/leaderboard?app=${app}&board=gelt` });
    assert.equal((await post('sumi', 100)).res.statusCode, 400);
    assert.equal((await read('sumi')).res.statusCode, 400);
    APPS.sumi.leaderboard = true; // A second eligible title in this test only.
    try {
      assert.equal((await post('sumi', 100)).res.statusCode, 200);
      assert.deepEqual((await read('dreidel')).data.entries, []);
      assert.equal((await post('dreidel', 50)).res.statusCode, 200);
      assert.deepEqual((await read('sumi')).data.entries.map(({ gelt }) => gelt), [100]);
      assert.deepEqual((await read('dreidel')).data.entries.map(({ gelt }) => gelt), [50]);
    } finally {
      delete APPS.sumi.leaderboard;
    }
  });

  test('serves credentialed leaderboard GET and POST responses from both production origins', async () => {
    write(paths.user(UID), { username: EMAIL });
    for (const origin of PRODUCTION_ORIGINS) {
      const getResult = await call(leaderboard, { url: '/api/leaderboard?app=dreidel', origin });
      assert.equal(getResult.res.statusCode, 200);
      assert.equal(getResult.res.headers['access-control-allow-origin'], origin);
      assert.equal(getResult.res.headers['access-control-allow-credentials'], 'true');

      const postResult = await call(leaderboard, {
        method: 'POST', url: '/api/leaderboard', cookie: COOKIE, origin,
        body: { app: 'dreidel', gelt: 100, wins: 1 },
      });
      assert.equal(postResult.res.statusCode, 200);
      assert.equal(postResult.res.headers['access-control-allow-origin'], origin);
      assert.equal(postResult.res.headers['access-control-allow-credentials'], 'true');
    }
  });

  test('rejects guest and bad score posts and keeps collection writes independent', async () => {
    const scorePath = paths.leaderboardEntry('dreidel', UID);
    const body = { app: 'dreidel', gelt: 800, wins: 9 };
    const guest = await call(leaderboard, { method: 'POST', url: '/api/leaderboard', body });
    assert.equal(guest.res.statusCode, 401);
    assert.deepEqual(guest.data, { error: 'Sign in to post scores.' });
    for (const [gelt, wins] of [[-1, 2], [1_000_001, 2], ['1', 2], [1.5, 2], [1, -1], [1, 100_001], [1, 0.5], [1, '2']]) {
      const result = await call(leaderboard, { method: 'POST', url: '/api/leaderboard', cookie: COOKIE,
        body: { app: 'dreidel', gelt, wins } });
      assert.equal(result.res.statusCode, 400);
    }
    const post = await call(leaderboard, { method: 'POST', url: '/api/leaderboard', cookie: COOKIE, body });
    assert.deepEqual(post.data.entry, { name: `Spinner ${UID.slice(0, 4).toUpperCase()}`, gelt: 800, wins: 9 });
    state.failLeaderboardWrites = true;
    const payload = { ...collection(800), wins: 9, nights: [2, 6] };
    const save = await call(saves, { method: 'PUT', url: '/api/saves', cookie: COOKIE,
      body: { app: 'dreidel', kind: 'collection', id: 'main', payload } });
    assert.equal(save.res.statusCode, 200);
    assert.deepEqual(save.data.save.payload, payload);
    assert.equal(state.blobs.get(scorePath).gelt, 800);
  });

  test('collection retries and overlapping devices keep progress while older payloads still load', async () => {
    const url = '/api/saves?app=dreidel&kind=collection';
    const initial = { ...collection(40), owned: ['walnut', 'olive'], equipped: 'olive' };
    const writeSave = (payload) => call(saves, { method: 'PUT', url, cookie: COOKIE,
      body: { app: 'dreidel', kind: 'collection', id: 'main', payload } });
    await writeSave(initial);
    assert.deepEqual((await call(saves, { url, cookie: COOKIE })).data.saves[0].payload, initial);
    await Promise.all([
      writeSave({ ...collection(60), wins: 3, nights: [2, 8] }),
      writeSave({ ...collection(50), wins: 4, nights: [1, 2], owned: ['walnut', 'glass'] }),
    ]);
    const payload = (await call(saves, { url, cookie: COOKIE })).data.saves[0].payload;
    assert.deepEqual(payload, { ...collection(60), wins: 4, nights: [1, 2, 8], owned: ['walnut', 'olive', 'glass'] });
    assert.deepEqual((await writeSave(payload)).data.save, (await writeSave(payload)).data.save);
  });

  test('returning players rank with their full lifetime progress and only new progress today', async () => {
    const now = new Date();
    const post = (gelt, wins, baseline) => call(leaderboard, {
      method: 'POST', cookie: COOKIE, body: { app: 'dreidel', gelt, wins, baseline },
    });
    await post(120, 6, { gelt: 100, wins: 5 });
    const todayPath = paths.leaderboardDay('dreidel', easternDate(now), UID);
    const scores = ({ gelt, wins }) => [gelt, wins];
    assert.deepEqual(scores(state.blobs.get(todayPath)), [20, 1]);
    await post(140, 7, { gelt: 120, wins: 6 });
    assert.deepEqual(scores(state.blobs.get(todayPath)), [40, 2]);
    const { data } = await call(leaderboard, { url: '/api/leaderboard?app=dreidel' });
    assert.deepEqual(data.entries.map(scores), [[140, 7]]);
  });

  test('a first legacy post with large totals keeps the lifetime best and caps today', async () => {
    const { data } = await call(leaderboard, {
      method: 'POST', cookie: COOKIE, body: { app: 'dreidel', gelt: 150_000, wins: 1_500 },
    });
    assert.deepEqual([data.entry.gelt, data.entry.wins], [150_000, 1_500]);
    const day = state.blobs.get(paths.leaderboardDay('dreidel', easternDate(), UID));
    assert.deepEqual([day.gelt, day.wins], [80, 1]);
  });

  test('upgrades an undercounted lifetime row on replay without re-awarding its daily score', async () => {
    const now = new Date();
    const prior = {
      user_id: UID, app: 'dreidel', gelt: 100, wins: 2, reported_gelt: 140, reported_wins: 7,
      updated_at: now.toISOString(), day: { date: easternDate(now), gelt: 20, wins: 1, updated_at: now.toISOString() },
    };
    write(paths.leaderboardEntry('dreidel', UID), prior);
    const score = await recordScore(store, 'dreidel', UID, { gelt: 140, wins: 7 }, now);
    assert.deepEqual([score.gelt, score.wins], [140, 7]);
    const today = state.blobs.get(paths.leaderboardDay('dreidel', prior.day.date, UID));
    assert.deepEqual([today.gelt, today.wins], [20, 1]);
  });

  test('the ranked-gelt checkpoint saves separately and the browser solo/pass/solo totals only award 40 today', async () => {
    const save = (payload) => call(saves, {
      method: 'PUT', cookie: COOKIE, body: { app: 'dreidel', kind: 'collection', id: 'main', payload },
    });
    const post = (gelt, wins, baseline) => call(leaderboard, {
      method: 'POST', cookie: COOKIE, body: { app: 'dreidel', gelt, wins, baseline },
    });
    assert.equal((await save({ ...collection(85), rankedGelt: -1 })).res.statusCode, 400);
    await save({ ...collection(85), wins: 3 });
    assert.equal((await post(20, 4, { gelt: 21, wins: 3 })).res.statusCode, 400);
    assert.equal((await post(20, 4, { gelt: 0, wins: 3 })).res.statusCode, 200);
    await save({ ...collection(105), rankedGelt: 20, wins: 4 });
    await save({ ...collection(125), rankedGelt: 20, wins: 4 });
    const url = '/api/leaderboard?app=dreidel&board=gelt&period=today';
    assert.equal((await call(leaderboard, { url })).data.entries[0].gelt, 20);
    assert.equal((await post(40, 5, { gelt: 20, wins: 4 })).res.statusCode, 200);
    await save({ ...collection(145), rankedGelt: 40, wins: 5 });
    // A later write from an old client still retains the synced eligible checkpoint.
    const { data } = await save({ ...collection(130), wins: 4 });
    assert.deepEqual(data.save.payload, { ...collection(145), rankedGelt: 40, wins: 5 });
    const today = (await call(leaderboard, { url })).data.entries[0];
    const all = (await call(leaderboard, { url: '/api/leaderboard?app=dreidel' })).data.entries[0];
    assert.deepEqual([today.gelt, today.wins, all.gelt, all.wins], [40, 2, 40, 5]);
  });

  for (const [label, prior, baseline] of [
    ['legacy', { gelt: 120, wins: 6 }, { gelt: 0, wins: 6 }],
    ['new', null, { gelt: 0, wins: 0 }],
    ['round 2', { gelt: 40, wins: 5, reported_gelt: 40, reported_wins: 5 }, { gelt: 40, wins: 5 }],
    ['round 2 with a legacy best', { gelt: 120, wins: 7, reported_gelt: 120, reported_wins: 7 }, { gelt: 20, wins: 7 }],
  ]) {
    test(`${label} gets 40 Today from two ranked wins and replays preserve both boards`, async () => {
      const url = '/api/leaderboard?app=dreidel';
      const todayUrl = url + '&board=gelt&period=today';
      if (prior) write(paths.leaderboardEntry('dreidel', UID), {
        ...prior, user_id: UID, app: 'dreidel', updated_at: '2026-12-01T12:00:00Z',
      });
      const payload = { ...collection(prior?.gelt), wins: baseline.wins,
        ...(baseline.gelt ? { rankedGelt: baseline.gelt } : {}) };
      const saved = await call(saves, {
        method: 'PUT', cookie: COOKIE, body: { app: 'dreidel', kind: 'collection', id: 'main', payload },
      });
      assert.deepEqual(saved.data.save.payload, payload);
      const first = { app: 'dreidel', gelt: baseline.gelt + 20, wins: baseline.wins + 1, baseline };
      const second = { ...first, gelt: first.gelt + 20, wins: first.wins + 1,
        baseline: { gelt: first.gelt, wins: first.wins } };
      for (const body of [first, first, second, first, second]) {
        assert.equal((await call(leaderboard, { method: 'POST', cookie: COOKIE, body })).res.statusCode, 200);
      }
      const today = (await call(leaderboard, { url: todayUrl })).data.entries[0];
      const all = (await call(leaderboard, { url })).data.entries[0];
      assert.deepEqual([today.gelt, today.wins], [40, 2]);
      assert.deepEqual([all.gelt, all.wins], [Math.max(prior?.gelt ?? 0, second.gelt), second.wins]);
    });
  }

  test('overlapping round 2 replays do not earn Today gelt during checkpoint rollout', async () => {
    const now = new Date('2026-12-04T18:00:00Z');
    const date = easternDate(now);
    write(paths.leaderboardEntry('dreidel', UID), {
      user_id: UID, app: 'dreidel', gelt: 120, wins: 8, reported_gelt: 120, reported_wins: 8,
      updated_at: now.toISOString(), day: { date, gelt: 0, wins: 2, updated_at: now.toISOString() },
    });
    for (const [gelt, wins] of [[20, 7], [40, 8], [60, 9], [40, 8], [60, 9]]) {
      await recordScore(store, 'dreidel', UID, { gelt, wins, baseline: { gelt: gelt - 20, wins: wins - 1 } }, now);
    }
    const row = state.blobs.get(paths.leaderboardEntry('dreidel', UID));
    assert.deepEqual([row.gelt, row.wins, row.day.gelt, row.day.wins], [120, 9, 20, 3]);
  });

  for (const size of [25, 37, 51, 53]) {
    test(`${size} legacy rows rank correctly on both cold and warm requests`, async () => {
      for (let index = 0; index < size; index++) {
        const uid = index.toString(16).padStart(32, '0');
        write(paths.leaderboardEntry('dreidel', uid), {
          user_id: uid, app: 'dreidel', gelt: 20 + index, wins: index, updated_at: new Date().toISOString(),
        });
      }
      const url = '/api/leaderboard?app=dreidel';
      const ranking = Array.from({ length: 10 }, (_, rank) => 20 + size - 1 - rank);
      for (const params of ['', '&board=wins&period=all']) {
        const reads = state.listedReads;
        const lists = state.listCalls;
        const cold = await call(leaderboard, { url: url + params });
        assert.equal(cold.res.statusCode, 200);
        assert.deepEqual(Object.keys(cold.data), params ? ['entries', 'board', 'period'] : ['entries']);
        const expected = params ? Array.from({ length: 20 }, (_, rank) => 20 + size - 1 - rank) : ranking;
        assert.deepEqual(cold.data.entries.map(({ gelt }) => gelt), expected);
        assert.equal(state.listedReads - reads, size);
        assert.equal(state.listCalls - lists, Math.ceil(size / 50));
        const fetches = state.snapshotFetches;
        const warm = await call(leaderboard, { url: url + params });
        assert.deepEqual(warm.data, cold.data);
        assert.equal(state.listedReads - reads, size);
        assert.equal(state.listCalls - lists, Math.ceil(size / 50));
        assert.equal(state.snapshotFetches - fetches, 2);
      }
    });
  }

  test('bounded cold reads build four boards, retain ranking semantics, and personalize by session only', async () => {
    const now = new Date();
    const other = await recordScore(store, 'dreidel', OTHER_UID, { gelt: 80, wins: 0 }, now);
    assert.equal(other.gelt, 80);
    await recordScore(store, 'dreidel', UID, { gelt: 45, wins: 1 }, now);
    for (const period of ['all', 'today']) {
      for (const board of ['gelt', 'wins']) {
        const url = `/api/leaderboard?app=dreidel&board=${board}&period=${period}`;
        const guest = await call(leaderboard, { url });
        const mine = await call(leaderboard, { url: url + '&mine=1', cookie: COOKIE });
        assert.equal(guest.res.statusCode, 200);
        assert.equal(guest.data.board, board);
        assert.equal(guest.data.period, period);
        assert.equal(guest.data.date, period === 'today' ? easternDate(now) : undefined);
        assert.deepEqual(guest.data.entries.map((row) => row.gelt), board === 'gelt' ? [80, 45] : [45, 80]);
        assert.equal(mine.data.ownRank, board === 'gelt' ? 2 : 1);
        assert.equal(mine.res.headers['cache-control'], 'no-store');
        assert.equal(guest.data.ownRank, undefined);
      }
    }
    for (const key of ['board=net', 'period=yesterday', 'board=']) {
      assert.equal((await call(leaderboard, { url: '/api/leaderboard?app=dreidel&' + key })).res.statusCode, 400);
    }

    for (let index = 0; index < 120; index++) {
      const uid = (1000 + index).toString(16).padStart(32, '0');
      write(paths.leaderboardEntry('dreidel', uid), {
        user_id: uid, app: 'dreidel', gelt: index, wins: index % 8, updated_at: now.toISOString(),
      });
    }
    remove(paths.leaderboardSnapshot('dreidel', 'gelt'));
    remove(paths.leaderboardSnapshot('dreidel', 'wins'));
    const url = '/api/leaderboard?app=dreidel&limit=50';
    for (const params of ['', '&board=wins&period=all']) {
      const reads = state.listedReads;
      const lists = state.listCalls;
      const pending = await call(leaderboard, { url: url + params });
      assert.equal(pending.res.statusCode, 503);
      assert.equal(pending.data.entries, undefined);
      assert.equal(pending.res.headers['retry-after'], '1');
      assert.equal(pending.res.headers['cache-control'], 'no-store');
      assert.equal(state.listedReads - reads, 100);
      assert.equal(state.listCalls - lists, 2);
      const ready = await call(leaderboard, { url: url + params });
      assert.equal(ready.res.statusCode, 200);
      assert.deepEqual(Object.keys(ready.data), params ? ['entries', 'board', 'period'] : ['entries']);
      assert.equal(ready.data.entries[0].gelt, 119);
      assert.equal(ready.data.entries.length, 50);
      assert.equal(state.listedReads - reads, 122);
      assert.equal(state.listCalls - lists, 3);
      const fetches = state.snapshotFetches;
      assert.deepEqual((await call(leaderboard, { url: url + params })).data, ready.data);
      assert.equal(state.listCalls - lists, 3);
      assert.equal(state.snapshotFetches - fetches, 2);
    }
  });

  test('ET midnight resets today and replayed or smaller totals do not earn points', async () => {
    const before = new Date('2026-12-05T04:59:59Z');
    const after = new Date('2026-12-05T05:00:00Z');
    const post = (score, date) => recordScore(store, 'dreidel', UID, score, date);
    const totals = (gelt, wins) => ({ gelt, wins });
    await post(totals(700, 39), before);
    await post(totals(700, 39), after);
    await post(totals(419, 10), after);
    assert.equal(state.blobs.has(paths.leaderboardDay('dreidel', '2026-12-05', UID)), false);
    await post(totals(719, 40), after);
    const old = state.blobs.get(paths.leaderboardDay('dreidel', '2026-12-04', UID));
    const today = state.blobs.get(paths.leaderboardDay('dreidel', '2026-12-05', UID));
    const lifetime = state.blobs.get(paths.leaderboardEntry('dreidel', UID));
    assert.deepEqual([old.gelt, old.wins], [80, 1]);
    assert.deepEqual([today.gelt, today.wins], [19, 1]);
    assert.deepEqual([lifetime.gelt, lifetime.wins], [719, 40]);
  });

  test('validates names, stores them only on Dreidel membership, and rate limits updates', async () => {
    const url = '/api/leaderboard-name?app=dreidel';
    const put = (name, cookie = COOKIE, endpoint = url) => call(leaderboardName, {
      method: 'PUT', url: endpoint, body: { name }, cookie,
    });
    write(paths.user(UID), { username: 'Shared Alias' });
    write(paths.userApp(UID, 'sumi'), { app: 'sumi', name: 'Sumi Alias' });
    assert.equal((await put('Golden Spin', '')).res.statusCode, 401);
    assert.equal((await put('Golden Spin', COOKIE, url.replace('dreidel', 'sumi'))).res.statusCode, 400);
    for (const name of ['ab', 'a'.repeat(17), 'user@example.test', 'https://x', 'Ｆｕｌｌｗｉｄｔｈ', ' www', 'sh_it']) {
      assert.equal((await put(name)).res.statusCode, 400);
    }
    await recordScore(store, 'dreidel', UID, { gelt: 42, wins: 1 });
    assert.deepEqual((await put('Étoile_7')).data, { name: 'Étoile_7' });
    assert.equal((await put('Another Name')).res.statusCode, 429);
    assert.equal((await call(leaderboardName, { url, cookie: COOKIE })).data.name, 'Étoile_7');
    assert.equal((await call(leaderboard, { url: '/api/leaderboard?app=dreidel&period=today' })).data.entries[0].name, 'Étoile_7');
    assert.equal((await call(leaderboard, { url: '/api/leaderboard?app=dreidel' })).data.entries[0].name, 'Étoile_7');
    assert.equal(state.blobs.get(paths.user(UID)).username, 'Shared Alias');
    assert.deepEqual(state.blobs.get(paths.userApp(UID, 'sumi')), { app: 'sumi', name: 'Sumi Alias' });
    await call(saves, { method: 'PUT', url: '/api/saves', cookie: COOKIE,
      body: { app: 'dreidel', kind: 'collection', id: 'main', payload: collection(42) } });
    assert.equal(state.blobs.get(paths.userApp(UID, 'dreidel')).display_name, 'Étoile_7');
  });

  test('merges overlapping writes and retries a compare-and-swap conflict', async () => {
    write(paths.user(UID), { username: EMAIL });
    await Promise.all([
      recordScore(store, 'dreidel', UID, { gelt: 30, wins: 1 }),
      recordScore(store, 'dreidel', UID, { gelt: 40, wins: 1 }),
    ]);
    let row = state.blobs.get(paths.leaderboardEntry('dreidel', UID));
    assert.deepEqual([row.gelt, row.wins], [40, 1]);

    remove(paths.leaderboardEntry('dreidel', UID));
    state.conflictNextLeaderboardPut = true;
    await recordScore(store, 'dreidel', UID, { gelt: 175, wins: 3 });
    row = state.blobs.get(paths.leaderboardEntry('dreidel', UID));
    assert.deepEqual([row.gelt, row.wins], [250, 3]);
    assert.equal(row.name, `Spinner ${UID.slice(0, 4).toUpperCase()}`);
  });

  test('20 parallel posts retain both players’ independent bests after snapshot conflicts', async () => {
    await rebuildLeaderboard(store, 'dreidel');
    state.snapshotConflicts = 80;
    const posts = Array.from({ length: 20 }, (_, i) => call(leaderboard, {
      method: 'POST', url: '/api/leaderboard',
      cookie: i % 2 ? COOKIE : 'other-signed',
      body: { app: 'dreidel', gelt: 20 + i, wins: 1 },
    }));
    const results = await Promise.all(posts);
    assert.deepEqual(results.map(({ res }) => res.statusCode), Array(20).fill(200));
    assert.equal(state.snapshotConflicts, 0);
    assert.ok(state.listCalls > 1, 'contention exercised snapshot reconciliation');
    const { data } = await call(leaderboard, { url: '/api/leaderboard?app=dreidel' });
    assert.deepEqual(data.entries.map(({ gelt, wins }) => [gelt, wins]), [[39, 1], [38, 1]]);
  });

  test('exhausted snapshot conflicts return a retryable 409 and keep the saved best', async () => {
    state.snapshotConflicts = Infinity;
    const request = {
      method: 'POST', url: '/api/leaderboard', cookie: COOKIE,
      body: { app: 'dreidel', gelt: 500, wins: 2 },
    };
    const { res } = await call(leaderboard, request);
    assert.equal(res.statusCode, 409);
    assert.equal(res.headers['retry-after'], '1');
    assert.equal(state.blobs.get(paths.leaderboardEntry('dreidel', UID)).gelt, 500);

    state.snapshotConflicts = 0;
    const retry = await call(leaderboard, request);
    assert.equal(retry.res.statusCode, 200);
    const { data } = await call(leaderboard, { url: '/api/leaderboard?app=dreidel' });
    assert.equal(data.entries[0].gelt, 500);
  });

  test('rate-limits GET and POST separately per IP and marks 429 responses as no-store', async (t) => {
    t.mock.method(Date, 'now', () => 120_000);
    const url = '/api/leaderboard?app=dreidel';
    for (const [method, limit] of [['GET', 60], ['POST', 30]]) {
      const request = { method, url, body: { app: 'dreidel', gelt: 1, wins: 0 }, cookie: COOKIE };
      for (let i = 0; i < limit; i++) {
        assert.equal((await call(leaderboard, request)).res.statusCode, 200);
      }
      const { res } = await call(leaderboard, request);
      assert.equal(res.statusCode, 429);
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.equal(res.headers['cdn-cache-control'], undefined);
      assert.match(res.headers['retry-after'], /^\d+$/);
      assert.equal((await call(leaderboard, { ...request, ip: 'another-client' })).res.statusCode, 200);
    }
  });

  test('account deletion removes this player’s leaderboard rows and leaves other players intact', async () => {
    const mine = paths.leaderboardEntry('dreidel', UID);
    const theirs = paths.leaderboardEntry('dreidel', OTHER_UID);
    const mySave = paths.save('dreidel', UID, 'collection', 'main');
    const otherSave = paths.save('dreidel', OTHER_UID, 'collection', 'main');
    const otherApp = paths.leaderboardEntry('sumi', UID);
    const historical = new Date('2026-11-27T12:00:00Z');
    await recordScore(store, 'dreidel', UID, { gelt: 15, wins: 1 }, historical);
    await recordScore(store, 'dreidel', UID, { gelt: 20, wins: 2 });
    await recordScore(store, 'dreidel', OTHER_UID, { gelt: 10 });
    write(mySave, { user_id: UID });
    write(otherSave, { user_id: OTHER_UID });
    write(otherApp, { user_id: UID });
    const result = await call(deleteAccount, {
      method: 'POST', url: '/api/auth/delete-account', cookie: COOKIE,
      body: { confirm: true, app: 'dreidel' },
    });
    assert.equal(result.res.statusCode, 200);
    assert.equal(state.blobs.has(mine), false);
    for (const date of [easternDate(historical), easternDate()]) {
      assert.equal(state.blobs.has(paths.leaderboardDay('dreidel', date, UID)), false);
      for (const board of ['gelt', 'wins']) {
        assert.ok(!state.blobs.get(paths.leaderboardSnapshot('dreidel', board, date))?.rows.some((row) => row.user_id === UID));
      }
    }
    assert.equal(state.blobs.has(mySave), false);
    assert.equal(state.blobs.has(otherApp), false);
    assert.equal(state.blobs.has(theirs), true);
    assert.equal(state.blobs.has(otherSave), true);
    const { data } = await call(leaderboard, { url: '/api/leaderboard?app=dreidel' });
    assert.deepEqual(data.entries.map(({ gelt }) => gelt), [10]);
  });

  test('deletion fences four cold GETs that have already read the deleted scores', { timeout: 10000 }, async () => {
    const date = easternDate();
    const sources = [
      (uid) => paths.leaderboardEntry('dreidel', uid),
      (uid) => paths.leaderboardDay('dreidel', date, uid),
    ];
    const targetRows = new Set(sources.map((source) => source(UID)));
    const updated_at = new Date().toISOString();
    for (const source of sources) {
      write(source(UID), { user_id: UID, display_name: 'Fixture Player', gelt: 140, wins: 6, updated_at });
      write(source(OTHER_UID), { user_id: OTHER_UID, display_name: 'Control Player', gelt: 12, wins: 1, updated_at });
    }
    const boards = [
      ['/api/leaderboard?app=dreidel', 'gelt'],
      ['/api/leaderboard?app=dreidel&board=wins&period=all', 'wins'],
      ['/api/leaderboard?app=dreidel&board=gelt&period=today', 'gelt', date],
      ['/api/leaderboard?app=dreidel&board=wins&period=today', 'wins', date],
    ];
    const held = Promise.withResolvers();
    const release = Promise.withResolvers();
    let paused = 0;
    state.afterListedRead = async (pathname, row) => {
      if (targetRows.has(pathname) && row) {
        paused += 1;
        if (paused === boards.length) held.resolve();
        await release.promise;
      }
    };
    const outstanding = boards.map(([url]) => call(leaderboard, { url }));
    let readsAfterDeletion;
    let readsBeforeDeletion;
    try {
      await held.promise;
      for (const [, board, day] of boards) {
        assert.equal(state.blobs.has(paths.leaderboardSnapshot('dreidel', board, day)), false);
      }
      readsBeforeDeletion = state.listedReads;
      const deleted = await call(deleteAccount, {
        method: 'POST', url: '/api/auth/delete-account', cookie: COOKIE,
        body: { confirm: true, app: 'dreidel' },
      });
      assert.equal(deleted.res.statusCode, 200);
      assert.deepEqual(deleted.data, { ok: true, receipt: true });
      assert.ok([...targetRows].every((pathname) => !state.blobs.has(pathname)));
      readsAfterDeletion = state.listedReads;
    } finally {
      state.afterListedRead = null;
      release.resolve();
    }
    const resumed = await Promise.all(outstanding);

    const fresh = await Promise.all(boards.map(([url]) => call(leaderboard, { url })));
    for (const responses of [fresh, resumed]) {
      assert.deepEqual(responses.map(({ data }) => data.entries),
        boards.map(() => [{ name: 'Control Player', gelt: 12, wins: 1 }]));
      assert.ok(responses.every(({ res }) => res.statusCode === 200));
    }
    assert.equal(readsAfterDeletion, readsBeforeDeletion, 'deletion does not scan rows to fence a missing snapshot');
  });

  test('a failed daily fence can be retried after its cold source row is removed', async () => {
    const date = easternDate();
    const source = paths.leaderboardDay('dreidel', date, UID);
    const snapshot = paths.leaderboardSnapshot('dreidel', 'wins', date);
    const request = {
      method: 'POST', url: '/api/auth/delete-account', cookie: COOKIE,
      body: { confirm: true, app: 'dreidel' },
    };
    write(source, { user_id: UID, gelt: 40, wins: 2, updated_at: new Date().toISOString() });
    state.failSnapshotWriteFor = snapshot;
    assert.equal((await call(deleteAccount, request)).res.statusCode, 500);
    assert.equal(state.blobs.has(source), false);
    assert.equal(state.blobs.has(snapshot), false);
    state.failSnapshotWriteFor = null;
    assert.equal((await call(deleteAccount, request)).res.statusCode, 200);
    assert.deepEqual(state.blobs.get(snapshot)?.rows, []);
    assert.equal(state.blobs.get(snapshot)?.cursor, undefined);
  });

  test('deletion preserves the cursor of a partial scan when the player is outside its candidates', async () => {
    const date = easternDate();
    const snapshot = paths.leaderboardSnapshot('dreidel', 'gelt', date);
    const survivor = { user_id: OTHER_UID, display_name: 'Control Player', gelt: 12, wins: 1, updated_at: new Date().toISOString() };
    const cursor = paths.leaderboardDay('dreidel', date, OTHER_UID);
    write(cursor, survivor);
    write(paths.leaderboardDay('dreidel', date, UID), { ...survivor, user_id: UID, gelt: 0 });
    write(snapshot, { cursor, rows: [survivor] });
    const etag = state.versions.get(snapshot);
    const deleted = await call(deleteAccount, {
      method: 'POST', url: '/api/auth/delete-account', cookie: COOKIE,
      body: { confirm: true, app: 'dreidel' },
    });
    assert.equal(deleted.res.statusCode, 200);
    assert.notEqual(state.versions.get(snapshot), etag);
    assert.equal(state.blobs.get(snapshot)?.cursor, cursor);
    const { res, data } = await call(leaderboard, { url: '/api/leaderboard?app=dreidel&board=gelt&period=today' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(data.entries, [{ name: 'Control Player', gelt: 12, wins: 1 }]);
    assert.equal(state.listedReads, 0);
  });
});

describe('per-app Acidlemon ID regression', () => {
  const appContracts = [
    ['dreidel', 'spin', 'collection', collection(40)],
    ['sumi', 'sumi-game', 'level', { title: 'Ink arena' }],
    ['space-runner-3d', 'spacerunner3d', 'level', { title: 'Orbit arena' }],
    ['clash-of-steel-blades', 'clashofsteelblades', 'fighter', { slots: { head: 'training-mask' } }],
    ['cyberhell', 'cyberhell', 'pack', { title: 'Training pack' }],
    ['cyberkart', 'cyberkart'],
    ['frontlines', 'frontlines'],
    ['acidlemon-com', null],
  ];
  for (const [app, subdomain, kind, payload] of appContracts) {
    test(`${app} requests and verifies a mock link, checks its save policy, and deletes its account data`, async () => {
      const origin = `https://${subdomain ? subdomain + '.' : ''}acidlemon.com`;
      const id = kind === 'collection' ? 'main' : 'regression';
      assert.deepEqual(APPS[app].kinds, kind ? [kind] : []);
      const request = await call(requestLink, { method: 'POST', origin,
        body: { app, email: EMAIL, next: app === 'dreidel' ? '/?auth=ok' : '/ready' } });
      assert.equal(request.res.statusCode, 200);
      assert.equal(state.mail.length, 1);
      assert.equal(state.mail[0].app, app);
      const link = new URL(state.mail[0].url);
      const verified = await call(verifyLink, { method: 'POST', url: link.href, origin });
      assert.equal(verified.res.statusCode, 303);
      assert.equal(verified.res.headers.location, origin + (app === 'dreidel' ? '/?auth=ok' : '/ready?auth=ok'));
      assert.match(verified.res.headers['set-cookie'], /Domain=\.acidlemon\.com; Path=\/; HttpOnly; Secure; SameSite=Lax/);
      const cookie = verified.res.headers['set-cookie'].split(';')[0];
      assert.equal((await call(me, { cookie, origin })).data.apps.includes(app), true);
      assert.notEqual((await call(verifyLink, { method: 'POST', url: link.href })).res.headers.location, verified.res.headers.location);
      const save = await call(saves, { method: 'PUT', url: '/api/saves', origin, cookie,
        body: { app, kind: kind ?? 'level', id, payload: payload ?? {} } });
      assert.equal(save.res.statusCode, kind ? 200 : 400);
      const saved = await call(saves, { url: '/api/saves?app=' + app, origin, cookie });
      assert.deepEqual(saved.data.saves.map((row) => row.payload), kind ? [payload] : []);
      if (app === 'acidlemon-com') {
        const initial = await call(prefs, { url: '/api/prefs', origin, cookie });
        const body = { ...initial.data.prefs, reducedMotion: true };
        assert.equal((await call(prefs, { method: 'PUT', url: '/api/prefs', origin, cookie, body })).res.statusCode, 200);
        assert.equal((await call(prefs, { url: '/api/prefs', origin, cookie })).data.prefs.reducedMotion, true);
      }
      write(paths.save('sumi', OTHER_UID, 'level', id), { keep: true });
      const deleted = await call(deleteAccount, { method: 'POST', origin, cookie, body: { app, confirm: true } });
      assert.equal(deleted.res.statusCode, 200);
      assert.equal(state.mail.at(-1).deletion, true);
      assert.equal(state.blobs.has(paths.user(UID)), false);
      assert.equal(state.blobs.has(paths.userApp(UID, app)), false);
      assert.equal(state.blobs.has(paths.prefs(UID)), false);
      assert.equal(state.blobs.has(paths.save(app, UID, kind ?? 'level', id)), false);
      assert.equal(state.blobs.has(paths.save('sumi', OTHER_UID, 'level', id)), true);
    });
  }

  test('all current app origins match production CORS, including Frontlines registration with CORS denied', async () => {
    const hosts = appContracts.map(([, subdomain]) => `https://${subdomain ? subdomain + '.' : ''}acidlemon.com`);
    hosts.push('https://www.acidlemon.com', 'https://dreidel.acidlemon.com',
      'https://evil.example.com', 'https://dreidel-ship-a.vercel.app');
    for (const origin of hosts) {
      const { res } = await call(requestLink, { method: 'OPTIONS', origin });
      const denied = /frontlines|evil|vercel/.test(origin);
      assert.equal(res.statusCode, 204);
      assert.equal(res.headers['access-control-allow-origin'], denied ? undefined : origin);
    }
    assert.equal(APPS.frontlines.from, 'Cyberhell: Frontlines <frontlines@games.acidlemon.com>');
  });
});
