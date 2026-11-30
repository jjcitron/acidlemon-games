import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const url = 'https://leaderboard.test/scores.json';
const pathname = 'scores.json';
const requests = [];
let originEtag = 'new';
let bodyEtag = 'old';

class BlobNotFoundError extends Error {}
class BlobPreconditionFailedError extends Error {}

mock.module('@vercel/blob', {
  exports: {
    BlobNotFoundError, BlobPreconditionFailedError,
    async head(path) {
      requests.push(['head', path]);
      if (originEtag === null) throw new BlobNotFoundError();
      return { url, etag: originEtag };
    },
    async put(path, content, { ifMatch }) {
      requests.push(['put', path, ifMatch]);
      if (ifMatch !== originEtag) throw new BlobPreconditionFailedError();
    },
    async list() { assert.fail('unexpected Blob list'); },
    async del() { assert.fail('unexpected Blob delete'); },
  },
});

mock.method(globalThis, 'fetch', async (target) => {
  requests.push(['fetch', target.href]);
  return Response.json({ score: bodyEtag === 'new' ? 200 : 100 }, { headers: { etag: `"${bodyEtag}"` } });
});

const { getJsonVersioned, getSnapshot, putJsonIfCurrent } = await import('../lib/store.js');

test('a public CDN body with a stale ETag cannot authorize an overwrite', async () => {
  assert.equal(await getJsonVersioned(pathname), undefined);
  assert.deepEqual(requests.splice(0), [['head', pathname], ['fetch', `${url}?v=new`]]);

  bodyEtag = 'new';
  assert.deepEqual(await getJsonVersioned(pathname, true), { value: { score: 200 }, etag: 'new' });
  assert.match(requests[1][1], /[?]v=[0-9a-f-]+$/);
  assert.equal(await putJsonIfCurrent(pathname, { score: 300 }, 'old'), false);
  assert.equal(await putJsonIfCurrent(pathname, { score: 300 }, 'new'), true);
  assert.deepEqual(requests.slice(2), [['put', pathname, 'old'], ['put', pathname, 'new']]);
});

test('a snapshot lookup uses two Blob requests, or one if the board is missing', async () => {
  requests.length = 0;
  assert.deepEqual(await getSnapshot(pathname), { score: 200 });
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], ['head', pathname]);
  assert.equal(requests[1][0], 'fetch');
  const snapshotUrl = new URL(requests[1][1]);
  assert.equal(snapshotUrl.pathname, `/${pathname}`);
  assert.match(snapshotUrl.searchParams.get('v'), /^[0-9a-f-]+$/);
  requests.length = 0;
  originEtag = null;
  assert.equal(await getSnapshot(pathname), null);
  assert.deepEqual(requests, [['head', pathname]]);
});
