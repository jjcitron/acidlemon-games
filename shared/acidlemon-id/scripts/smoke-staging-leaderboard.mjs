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
assert.ok(initial, 'Use a dedicated staging player with a saved name and existing score.');
let { gelt, wins } = initial;
assert.ok(gelt <= 999_994 && wins <= 99_994, 'The dedicated staging player needs room for six increases.');

for (let run = 1; run <= 3; run++) {
  for (let score = 0; score < 2; score++) {
    await request('/api/leaderboard', 'POST', { app, gelt: ++gelt, wins: ++wins });
  }
  const entry = await lookup();
  assert.deepEqual([entry?.gelt, entry?.wins], [gelt, wins]);
  const { data } = await request('/api/leaderboard', 'POST', { app, gelt: gelt - 1, wins: wins - 1 });
  assert.deepEqual([data.entry.gelt, data.entry.wins], [gelt, wins]);
  console.log(`Staging real-Blob smoke ${run}/3 passed`);
}
