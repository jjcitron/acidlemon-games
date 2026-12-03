// Blob store helpers. Lifted from Sumi's api/_lib/store.js, minus the level-specific pieces.
// Each record is its own object at a deterministic path, so concurrent writers never collide.
// The store is public; sensitive records are keyed by unguessable HMAC hashes / random tokens so
// their URLs aren't enumerable. We read them back by exact pathname.
import { randomUUID } from 'node:crypto';
import { BlobNotFoundError, BlobPreconditionFailedError, del, head, list, put } from '@vercel/blob';

// The public Blob store's read-write token. Vercel named it PUBLIC_READ_WRITE_TOKEN (the BLOB_
// prefix was taken by the old private store); prefer it, fall back to the conventional name.
const token = () => process.env.PUBLIC_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;

// Write a JSON record at an exact path (overwrite-in-place, no random suffix).
export async function putJson(pathname, data, { allowOverwrite = true, ifMatch } = {}) {
  return put(pathname, JSON.stringify(data), {
    access: 'public',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite,
    ifMatch,
    cacheControlMaxAge: 0,
    token: token(),
  });
}

async function metadata(pathname) {
  try {
    return await head(pathname, { token: token() });
  } catch (err) {
    if (err instanceof BlobNotFoundError) return null;
    throw err;
  }
}

const unquote = (etag) => etag?.replace(/^"|"$/g, '');

// Key the public URL by the origin's ETag. A write must only use a body that matches that ETag.
async function readBlobVersion(blob, bustCache = false) {
  const url = new URL(blob.url);
  url.searchParams.set('v', bustCache ? randomUUID() : blob.etag ?? randomUUID());
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not read Blob payload (${res.status}).`);
  return { value: await res.json(), etag: res.headers.get('etag') };
}

// null is a missing record. undefined means it changed between metadata and payload reads.
export async function getJsonVersioned(pathname, bustCache = false) {
  const blob = await metadata(pathname);
  if (!blob) return null;
  if (!blob.etag) throw new Error('Blob metadata has no ETag.');
  const result = await readBlobVersion(blob, bustCache);
  if (!result || unquote(result.etag) !== unquote(blob.etag)) return undefined;
  return { value: result.value, etag: blob.etag };
}

export async function getSnapshot(pathname) {
  const blob = await metadata(pathname);
  // The API already has a shared cache. Use a fresh Blob URL for its origin reads so
  // a stale response previously cached under the newest ETag cannot outlive that cache.
  return blob ? (await readBlobVersion(blob, true))?.value ?? null : null;
}

// A list already supplies the URL and version needed for a write-side board rebuild.
export async function readListedJson(blob) {
  const result = await readBlobVersion(blob);
  if (!result) return null;
  if (blob.etag && unquote(result.etag) === unquote(blob.etag)) return result.value;
  const current = await getJsonVersioned(blob.pathname, true);
  return current ? current.value : current;
}

export async function putJsonIfCurrent(pathname, data, etag) {
  try {
    await putJson(pathname, data, { allowOverwrite: etag !== null, ifMatch: etag ?? undefined });
    return true;
  } catch (err) {
    if (err instanceof BlobPreconditionFailedError) return false;
    if (etag !== null) throw err;
    // A create-only conflict can return a generic Blob error. Check whether another write won.
    try {
      await head(pathname, { token: token() });
      return false;
    } catch (readError) {
      if (readError instanceof BlobNotFoundError) throw err;
      throw readError;
    }
  }
}

// Resolve an exact pathname to its blob URL (del/fetch need the URL, not the pathname).
export async function urlFor(pathname) {
  const page = await list({ prefix: pathname, limit: 1000, token: token() }).catch(() => null);
  if (!page) return null;
  return page.blobs.find((b) => b.pathname === pathname)?.url || null;
}

// Read a JSON record by exact pathname. Returns null if missing. Records are written with
// cacheControlMaxAge:0, so the CDN won't serve a stale body after an overwrite.
export async function getJson(pathname) {
  const url = await urlFor(pathname);
  if (!url) return null;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

// Fetch+parse JSON from a known blob URL — avoids a second list() round-trip.
export async function fetchJson(url) {
  if (!url) return null;
  const res = await fetch(url, { cache: 'no-store' }).catch(() => null);
  if (!res || !res.ok) return null;
  return res.json().catch(() => null);
}

// One bounded page, used to initialize a snapshot without an unbounded public GET.
export async function listPage(prefix, limit, cursor) {
  const page = await list({ prefix, cursor, limit, token: token() });
  return { blobs: page.blobs, cursor: page.hasMore ? page.cursor : null };
}

// List blobs under a prefix (paginated; returns all pages flattened).
export async function listPrefix(prefix) {
  const out = [];
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 1000, token: token() });
    out.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

export async function removeByPath(pathname) {
  const url = await urlFor(pathname);
  if (url) await del(url, { token: token() }).catch(() => {});
}

// Strict deletes for account removal. Unlike removeByPath these throw on failure, so a half-failed
// delete surfaces to the caller instead of being reported as done. Return how many blobs went.
export async function removePrefix(prefix) {
  const urls = (await listPrefix(prefix)).map((b) => b.url);
  for (let i = 0; i < urls.length; i += 100) {
    await del(urls.slice(i, i + 100), { token: token() });
  }
  return urls.length;
}

export async function removeExact(pathname) {
  const hit = (await listPrefix(pathname)).find((b) => b.pathname === pathname);
  if (!hit) return 0;
  await del(hit.url, { token: token() });
  return 1;
}
