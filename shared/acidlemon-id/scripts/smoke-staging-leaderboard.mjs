import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const { ACIDLEMON_STAGING_URL, ACIDLEMON_STAGING_COOKIE, ACIDLEMON_STAGING_PLAYER,
  ACIDLEMON_STAGING_BYPASS } = process.env;
assert.ok(ACIDLEMON_STAGING_URL && ACIDLEMON_STAGING_COOKIE && ACIDLEMON_STAGING_PLAYER,
  'Set the staging deployment URL, dedicated test account cookie, and public leaderboard name.');
const base = new URL(ACIDLEMON_STAGING_URL);
assert.equal(base.protocol, 'https:');
assert.ok(base.hostname === 'id-staging.acidlemon.com'
  || /^acidlemon-id-staging(?:-[a-z0-9-]+)?\.vercel\.app$/.test(base.hostname),
  'Use an acidlemon-id-staging deployment.');

const app = 'dreidel';
const headers = { 'Content-Type': 'application/json' };
if (ACIDLEMON_STAGING_BYPASS) headers['x-vercel-protection-bypass'] = ACIDLEMON_STAGING_BYPASS;

async function request(path, method = 'GET', payload) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: method === 'GET' ? headers : { ...headers, cookie: ACIDLEMON_STAGING_COOKIE },
    body: payload && JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200, `${method} ${path.split('?')[0]}`);
  return { data: await response.json(), headers: response.headers };
}

async function lookup() {
  // Each query reaches the function so edge caching cannot mask a missed rapid write.
  const result = await request(`/api/leaderboard?app=${app}&limit=50&smoke=${randomUUID()}`);
  const policy = result.headers.get('cdn-cache-control') ?? result.headers.get('cache-control');
  assert.match(policy ?? '', /s-maxage=.*stale-while-revalidate=/);
  return result.data.entries.find(({ name }) => name === ACIDLEMON_STAGING_PLAYER);
}

const initial = await lookup();
let purse = initial?.gelt ?? 950_000;
assert.ok(purse <= 999_994, 'The dedicated staging player needs room for six score increases.');

for (let run = 1; run <= 3; run++) {
  for (let save = 0; save < 2; save++) {
    await request('/api/saves', 'PUT', {
      app, kind: 'collection', id: 'main',
      payload: { purse: ++purse, equipped: 'walnut', owned: ['walnut'], israel: false },
    });
  }
  const entry = await lookup();
  assert.equal(entry?.gelt, purse);
  const { data } = await request('/api/leaderboard', 'POST', { app, gelt: purse - 1, wins: 0 });
  assert.equal(data.entry.gelt, purse);
  console.log(`Staging real-Blob smoke ${run}/3 passed`);
}
