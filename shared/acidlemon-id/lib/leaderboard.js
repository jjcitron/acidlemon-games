// Score rules and snapshot updates take an injected store.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { MAX_GELT, paths } from './schema.js';

const MAX_WINS = 100_000;
const TOP_SIZE = 50;
const FAST_ATTEMPTS = 4;
const MAX_ATTEMPTS = 24;
const inRange = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;

export class LeaderboardConflict extends Error {
  constructor() {
    super('Leaderboard is busy. Please retry.');
  }
}

export function validateScore({ gelt, wins }) {
  if (!inRange(gelt, MAX_GELT)) return `gelt must be an integer from 0 to ${MAX_GELT}.`;
  if (!inRange(wins, MAX_WINS)) return `wins must be an integer from 0 to ${MAX_WINS}.`;
  return null;
}

function displayName(username, uid) {
  const clean = typeof username === 'string' ? username.replace(/[\p{Cc}\p{Cf}]/gu, '').trim() : '';
  if (clean && !clean.normalize('NFKC').includes('@')) return Array.from(clean).slice(0, 24).join('');
  return `Spinner ${uid.slice(0, 4).toUpperCase()}`;
}

function publicEntry(row) {
  return { name: displayName(row.name, row.user_id), gelt: row.gelt, wins: row.wins };
}

function limitFor(limit) {
  const number = typeof limit === 'number' || (typeof limit === 'string' && limit.trim())
    ? Number(limit)
    : NaN;
  return Number.isNaN(number) ? 10 : Math.min(TOP_SIZE, Math.max(1, Math.trunc(number)));
}

const isRankedRow = (row) => row && !validateScore(row) && typeof row.user_id === 'string'
  && /^[a-f0-9]{32}$/.test(row.user_id) && typeof row.updated_at === 'string';

function topRows(rows) {
  return rows
    .filter(isRankedRow)
    .sort((a, b) => b.gelt - a.gelt || b.wins - a.wins || a.updated_at.localeCompare(b.updated_at)
      || a.user_id.localeCompare(b.user_id))
    .slice(0, TOP_SIZE);
}

function snapshotRows(rows) {
  return topRows(rows).map(({ user_id, name, gelt, wins, updated_at }) => ({
    user_id, name: displayName(name, user_id), gelt, wins, updated_at,
  }));
}

export function rankEntries(rows, limit) {
  return topRows(rows).slice(0, limitFor(limit)).map(publicEntry);
}

export async function listEntries(store, app, limit) {
  const snapshot = await store.getSnapshot(paths.leaderboardTop(app));
  return rankEntries(snapshot?.rows ?? [], limit);
}

async function update(store, pathname, merge) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const fallback = attempt >= FAST_ATTEMPTS;
    const current = await store.getJsonVersioned(pathname, fallback);
    if (current !== undefined) {
      const value = await merge(current?.value ?? null, attempt);
      if (value !== undefined) {
        if (value === (current?.value ?? null)) return value;
        if (await store.putJsonIfCurrent(pathname, value, current?.etag ?? null)) return value;
      }
    }
    if (attempt + 1 < MAX_ATTEMPTS) {
      const cap = Math.min(200, 10 * 2 ** attempt);
      await delay(cap / 2 + Math.random() * cap / 2);
    }
  }
  throw new LeaderboardConflict();
}

function mergeBest(prior, row) {
  if (!prior) return row;
  const gelt = Math.max(prior.gelt, row.gelt);
  const wins = Math.max(prior.wins, row.wins);
  const improved = gelt !== prior.gelt || wins !== prior.wins;
  if (!improved && row.name === prior.name) return prior;
  return { ...row, gelt, wins, updated_at: improved ? row.updated_at : prior.updated_at };
}

async function readBoardRows(store, app) {
  const prefix = paths.leaderboardPrefix(app);
  const blobs = (await store.listPrefix(prefix))
    .filter(({ pathname }) => /^[a-f0-9]{32}\.json$/.test(pathname.slice(prefix.length)));
  const rows = [];
  for (let start = 0; start < blobs.length; start += 24) {
    const batch = await Promise.all(blobs.slice(start, start + 24).map(store.readListedJson));
    if (batch.includes(undefined)) return undefined;
    rows.push(...batch.filter(isRankedRow));
  }
  return rows;
}

export async function rebuildLeaderboard(store, app, removedUid) {
  return update(store, paths.leaderboardTop(app), async (current) => {
    const rows = removedUid && current && !current.rows.some((row) => row.user_id === removedUid)
      ? current.rows
      : await reconcileRows(store, app, null, removedUid);
    if (!rows) return undefined;
    // Even when the player wasn't ranked, fence any writer that read their row before deletion.
    return { rows, revision: randomUUID() };
  });
}

async function reconcileRows(store, app, current, removedUid, freshRow) {
  const merged = new Map((current?.rows ?? []).map((row) => [row.user_id, row]));
  const rows = await readBoardRows(store, app);
  if (!rows) return undefined;
  for (const row of rows) {
    merged.set(row.user_id, mergeBest(merged.get(row.user_id), row));
  }
  if (freshRow) merged.set(freshRow.user_id, mergeBest(merged.get(freshRow.user_id), freshRow));
  merged.delete(removedUid);
  return snapshotRows([...merged.values()]);
}

async function projectScore(store, app, pathname) {
  await update(store, paths.leaderboardTop(app), async (current, attempt) => {
    // Read the player's row after reading the snapshot so a retry can't republish a deleted row.
    const fresh = await store.getJsonVersioned(pathname, attempt >= FAST_ATTEMPTS);
    if (fresh === undefined) return undefined;
    if (!fresh) return current;
    let ranked;
    if (!current || attempt === FAST_ATTEMPTS) {
      // Another scorer may have written their row but lost the snapshot race. Reconcile all bests.
      ranked = await reconcileRows(store, app, current, undefined, fresh.value);
    } else {
      const otherRows = current.rows.filter((row) => row.user_id !== fresh.value.user_id);
      ranked = snapshotRows([...otherRows, fresh.value]);
    }
    if (!ranked) return undefined;
    if (current && JSON.stringify(ranked) === JSON.stringify(current.rows)) return current;
    return { ...current, rows: ranked };
  });
}

export async function recordScore(store, app, uid, { gelt, wins = 0 }) {
  const pathname = paths.leaderboardEntry(app, uid);
  const user = await store.getJson(paths.user(uid));
  const name = displayName(user?.username, uid);
  const row = await update(store, pathname, (prior) => {
    if (prior && !isRankedRow(prior)) throw new Error('Could not read leaderboard score.');
    return mergeBest(prior, {
      user_id: uid,
      app,
      name,
      gelt,
      wins,
      updated_at: new Date().toISOString(),
    });
  });
  await projectScore(store, app, pathname);
  return publicEntry(row);
}
