// Score rules and snapshot updates take an injected store.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { MAX_GELT, MAX_WINS, paths } from './schema.js';

const LEGACY_TOP_SIZE = 50;
const TOP_SIZE = 100;
const COLD_PAGES_PER_ATTEMPT = 2;
const READ_BATCH = 24;
const FAST_ATTEMPTS = 4;
const MAX_ATTEMPTS = 24;
const inRange = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
const dateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

// A full table starts with eight players at ten gelt each. One finished game awards one win.
export const MAX_GELT_PER_WIN = 80;
export const MAX_WINS_PER_POST = 1;
export const easternDate = (now = new Date()) => dateFormat.format(now);

export class LeaderboardConflict extends Error {
  constructor() {
    super('Leaderboard is busy. Please retry.');
  }
}

export function validateScore({ gelt, wins, baseline }) {
  if (!inRange(gelt, MAX_GELT)) return `gelt must be an integer from 0 to ${MAX_GELT}.`;
  if (!inRange(wins, MAX_WINS)) return `wins must be an integer from 0 to ${MAX_WINS}.`;
  if (baseline !== undefined && (!baseline || !inRange(baseline.gelt, gelt) || !inRange(baseline.wins, wins))) {
    return 'baseline must contain integer gelt and wins between zero and the submitted totals.';
  }
  return null;
}

const bannedNames = /(?:fuck|shit|bitch|cunt|nigg|fagg|kike|chink|spic|trann|nazi)/i;
export function validDisplayName(name) {
  if (typeof name !== 'string' || name !== name.normalize('NFKC') || name !== name.trim()) return false;
  const length = Array.from(name).length;
  return length >= 3 && length <= 16 && /^[\p{L}\p{N} _-]+$/u.test(name)
    && !/^www(?: |-|_|$)/i.test(name) && !bannedNames.test(name.replace(/[ _-]/g, ''));
}

function displayName(name, uid) {
  return validDisplayName(name) ? name : `Spinner ${uid.slice(0, 4).toUpperCase()}`;
}

function publicEntry(row) {
  return { name: displayName(row.display_name, row.user_id), gelt: row.gelt, wins: row.wins };
}

function limitFor(limit, explicitBoard) {
  const number = typeof limit === 'number' || (typeof limit === 'string' && limit.trim())
    ? Number(limit)
    : NaN;
  const max = explicitBoard ? TOP_SIZE : LEGACY_TOP_SIZE;
  return Number.isNaN(number) ? (explicitBoard ? 20 : 10) : Math.min(max, Math.max(1, Math.trunc(number)));
}

const isRankedRow = (row) => row && !validateScore(row) && typeof row.user_id === 'string'
  && /^[a-f0-9]{32}$/.test(row.user_id) && typeof row.updated_at === 'string';

function topRows(rows, board) {
  const secondary = board === 'wins' ? 'gelt' : 'wins';
  return rows.filter(isRankedRow)
    .sort((a, b) => b[board] - a[board] || b[secondary] - a[secondary]
      || a.updated_at.localeCompare(b.updated_at) || a.user_id.localeCompare(b.user_id))
    .slice(0, TOP_SIZE);
}

function snapshotRows(rows, board) {
  return topRows(rows, board).map(({ user_id, display_name, gelt, wins, updated_at }) => ({
    user_id, display_name: validDisplayName(display_name) ? display_name : null, gelt, wins, updated_at,
  }));
}

export function rankEntries(rows, limit, board = 'gelt') {
  return topRows(rows, board).slice(0, limitFor(limit)).map(publicEntry);
}

function boardPaths(app, board, date) {
  return {
    prefix: date ? paths.leaderboardDayPrefix(app, date) : paths.leaderboardPrefix(app),
    snapshot: paths.leaderboardSnapshot(app, board, date),
    board,
  };
}

export async function listEntries(store, app, limit, { board = 'gelt', date, uid, explicitBoard = false } = {}) {
  const target = boardPaths(app, board, date);
  const count = limitFor(limit, explicitBoard);
  const ready = (snapshot) => snapshot?.cursor === null && (count <= LEGACY_TOP_SIZE || snapshot.capacity === TOP_SIZE);
  let snapshot = await store.getSnapshot(target.snapshot);
  if (!ready(snapshot)) {
    // Finish small migrations in one request. Persist a cursor for larger boards
    // so each retry advances the scan without treating partial results as a ranking.
    snapshot = await updateVersioned(store, target.snapshot, async (current) => {
      if (ready(current)) return current;
      // Resume old scans for smaller reads. Larger reads restart because the old scan
      // may already have discarded rows outside its top 50.
      const capacity = current?.capacity ?? (current?.cursor === undefined ? TOP_SIZE : LEGACY_TOP_SIZE);
      const expand = count > capacity;
      let cursor = expand ? undefined : current?.cursor;
      let rows = current?.rows;
      for (let page = 0; page < COLD_PAGES_PER_ATTEMPT && cursor !== null; page++) {
        const listed = await store.listPage(target.prefix, LEGACY_TOP_SIZE, cursor);
        const fresh = await readRows(store, listed.blobs, target.prefix);
        if (!fresh) return undefined;
        rows = combineRows(rows, fresh, target.board);
        cursor = listed.cursor;
      }
      return { ...current, rows, cursor, capacity: expand ? TOP_SIZE : capacity };
    }, 2);
  }
  if (snapshot.cursor !== null) throw new LeaderboardConflict();
  const ranked = topRows(snapshot.rows, board).slice(0, count);
  return { entries: ranked.map(publicEntry), ownRank: ranked.findIndex((row) => row.user_id === uid) + 1 };
}

export async function updateVersioned(store, pathname, merge, attempts = MAX_ATTEMPTS) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const fallback = attempt >= FAST_ATTEMPTS;
    const current = await store.getJsonVersioned(pathname, fallback);
    if (current !== undefined) {
      const value = await merge(current?.value ?? null, attempt);
      if (value !== undefined) {
        if (value === (current?.value ?? null)) return value;
        if (await store.putJsonIfCurrent(pathname, value, current?.etag ?? null)) return value;
      }
    }
    if (attempt + 1 < attempts) {
      const cap = Math.min(200, 10 * 2 ** attempt);
      await delay(cap / 2 + Math.random() * cap / 2);
    }
  }
  throw new LeaderboardConflict();
}

async function readRows(store, blobs, prefix) {
  const exact = blobs.filter(({ pathname }) => /^[a-f0-9]{32}\.json$/.test(pathname.slice(prefix.length)));
  const rows = [];
  for (let start = 0; start < exact.length; start += READ_BATCH) {
    const batch = await Promise.all(exact.slice(start, start + READ_BATCH).map(store.readListedJson));
    if (batch.includes(undefined)) return undefined;
    rows.push(...batch.filter(isRankedRow));
  }
  return rows;
}

function combineRows(previous = [], fresh, board, removedUid) {
  const merged = new Map(previous.map((row) => [row.user_id, row]));
  for (const row of fresh) {
    const current = merged.get(row.user_id);
    // A board source only grows. Don't replace a newer score observed by a writer
    // with an older value seen during a cold scan.
    if (!current || row.gelt >= current.gelt && row.wins >= current.wins) merged.set(row.user_id, row);
  }
  merged.delete(removedUid);
  return snapshotRows([...merged.values()], board);
}

async function reconcileRows(store, target, previous, removedUid, freshRow) {
  const rows = await readRows(store, await store.listPrefix(target.prefix), target.prefix);
  if (!rows) return undefined;
  if (freshRow) rows.push(freshRow);
  return combineRows(previous, rows, target.board, removedUid);
}

export async function ensureDailyLeaderboardSnapshot(store, app, date) {
  const pathname = paths.leaderboardSnapshot(app, 'gelt', date);
  await updateVersioned(store, pathname, (current) => current ?? { rows: [], revision: randomUUID() });
}

export async function rebuildLeaderboard(store, app, removedUid, date) {
  await Promise.all(['gelt', 'wins'].map((board) => {
    const target = boardPaths(app, board, date);
    return updateVersioned(store, target.snapshot, async (current) => {
      const wasRanked = current?.rows.some((row) => row.user_id === removedUid);
      const keepProgress = removedUid && !wasRanked;
      const rows = keepProgress ? current?.rows ?? []
        : await reconcileRows(store, target, current?.rows, removedUid);
      if (!rows) return undefined;
      // A revision fences a writer that read an entry before account deletion.
      // A missing snapshot starts with an unset cursor so the next GET seeds it.
      return { ...current, rows, cursor: keepProgress ? current?.cursor : null, revision: randomUUID(),
        ...(keepProgress ? {} : { capacity: TOP_SIZE }) };
    });
  }));
  // The old F1/F2 board key remains readable by the prior branch. Remove its copy on deletion too.
  if (removedUid && !date) {
    await updateVersioned(store, paths.leaderboardTop(app), (current) => {
      if (!current?.rows.some((row) => row.user_id === removedUid)) return current;
      return { ...current, rows: current.rows.filter((row) => row.user_id !== removedUid), revision: randomUUID() };
    });
  }
}

async function projectScore(store, app, pathname, date) {
  await Promise.all(['gelt', 'wins'].map((board) => {
    const target = boardPaths(app, board, date);
    return updateVersioned(store, target.snapshot, async (current, attempt) => {
      // Read the player after the snapshot so a retry can't republish a deleted entry.
      const fresh = await store.getJsonVersioned(pathname, attempt >= FAST_ATTEMPTS);
      if (fresh === undefined) return undefined;
      if (!fresh) return current;
      const repair = attempt === FAST_ATTEMPTS;
      const rows = repair ? await reconcileRows(store, target, current?.rows, undefined, fresh.value)
        : combineRows(current?.rows, [fresh.value], board);
      if (!rows) return undefined;
      if (current && !repair && JSON.stringify(rows) === JSON.stringify(current.rows)) return current;
      // Ordinary reads advance a cold cursor. A write-side conflict can reconcile in one pass.
      return { ...current, rows, ...(repair ? { cursor: null, capacity: TOP_SIZE } : { cursor: current?.cursor }) };
    });
  }));
}

function updateTotals(prior, { gelt, wins, baseline }, { date, now, uid, app }) {
  const oldGelt = prior?.reported_gelt ?? prior?.gelt ?? baseline?.gelt ?? 0;
  const oldWins = prior?.reported_wins ?? prior?.wins ?? baseline?.wins ?? 0;
  // The reported marks also recover totals from rows written with earlier lifetime caps.
  const lifetimeGelt = Math.max(prior?.gelt ?? 0, oldGelt, gelt);
  const lifetimeWins = Math.max(prior?.wins ?? 0, oldWins, wins);
  const checkpoint = prior?.eligible_gelt?.version === 1 ? prior.eligible_gelt : undefined;
  let nextCheckpoint = checkpoint;
  let earnedGelt = checkpoint ? 0 : lifetimeGelt - oldGelt;
  let earnedWins = checkpoint ? 0 : lifetimeWins - oldWins;
  if (baseline) {
    // The baseline opts into the eligible score stream. A pre-checkpoint report
    // may already have credited this win, even when its legacy gelt best was higher.
    const previousGelt = Math.max(checkpoint?.gelt ?? 0, baseline.gelt);
    const previousWins = Math.max(checkpoint?.wins ?? prior?.reported_wins ?? 0, baseline.wins);
    earnedWins = Math.max(0, wins - previousWins);
    const saturated = wins === MAX_WINS && (checkpoint || prior?.reported_wins !== MAX_WINS || gelt > oldGelt);
    earnedGelt = earnedWins || saturated ? Math.max(0, gelt - previousGelt) : 0;
    if (!checkpoint || gelt > checkpoint.gelt || wins > checkpoint.wins) {
      nextCheckpoint = { version: 1, gelt: Math.max(gelt, previousGelt), wins: Math.max(wins, previousWins) };
    }
  }
  const geltDelta = Math.min(MAX_GELT_PER_WIN, earnedGelt);
  const winsDelta = Math.min(MAX_WINS_PER_POST, earnedWins);
  const improved = !prior || lifetimeGelt !== prior.gelt || lifetimeWins !== prior.wins;
  if (!improved && nextCheckpoint === checkpoint) return prior;
  const day = prior?.day?.date === date ? prior.day : null;
  return {
    user_id: uid, app, display_name: prior?.display_name ?? null,
    name: displayName(prior?.display_name, uid),
    gelt: lifetimeGelt, wins: lifetimeWins,
    reported_gelt: lifetimeGelt, reported_wins: lifetimeWins,
    ...(nextCheckpoint ? { eligible_gelt: nextCheckpoint } : {}),
    updated_at: improved ? now : prior.updated_at,
    day: geltDelta || winsDelta ? {
      date, gelt: Math.min(MAX_GELT, (day?.gelt ?? 0) + geltDelta),
      wins: Math.min(MAX_WINS, (day?.wins ?? 0) + winsDelta), updated_at: now,
    } : prior?.day ?? null,
  };
}

async function projectDay(store, app, uid, row) {
  if (!row.day) return;
  const { date, gelt, wins, updated_at } = row.day;
  const pathname = paths.leaderboardDay(app, date, uid);
  await updateVersioned(store, pathname, async (prior, attempt) => {
    const lifetime = await store.getJsonVersioned(paths.leaderboardEntry(app, uid), attempt >= FAST_ATTEMPTS);
    if (lifetime === undefined) return undefined;
    if (!lifetime) return prior;
    const name = lifetime.value.display_name;
    const improved = !prior || gelt > prior.gelt || wins > prior.wins;
    if (!improved && prior.display_name === name) return prior;
    return {
      user_id: uid, app, display_name: name, gelt: Math.max(prior?.gelt ?? 0, gelt),
      wins: Math.max(prior?.wins ?? 0, wins), updated_at: improved ? updated_at : prior.updated_at,
    };
  });
  await projectScore(store, app, pathname, date);
}

export async function recordScore(store, app, uid, { gelt, wins = 0, baseline }, now = new Date()) {
  const date = easternDate(now);
  const pathname = paths.leaderboardEntry(app, uid);
  const row = await updateVersioned(store, pathname, async (prior, attempt) => {
    if (prior && !isRankedRow(prior)) throw new Error('Could not read leaderboard score.');
    // A slower request from before midnight must not replace a newer date.
    const scoringDate = prior?.day?.date > date ? prior.day.date : date;
    const next = updateTotals(prior, { gelt, wins, baseline }, { date: scoringDate, now: now.toISOString(), uid, app });
    const membership = await store.getJsonVersioned(paths.userApp(uid, app), attempt >= FAST_ATTEMPTS);
    if (membership === undefined) return undefined;
    const name = membership?.value.display_name ?? null;
    return next.display_name === name ? next : { ...next, display_name: name, name: displayName(name, uid) };
  });
  // Retry of the same totals repairs a failed projection without re-awarding either total.
  await Promise.all([projectScore(store, app, pathname), projectDay(store, app, uid, row)]);
  return publicEntry(row);
}

export async function updateLeaderboardName(store, uid, name) {
  const app = 'dreidel';
  const pathname = paths.leaderboardEntry(app, uid);
  const row = await updateVersioned(store, pathname, (prior) =>
    prior && { ...prior, name, display_name: name });
  if (row) await Promise.all([projectScore(store, app, pathname), projectDay(store, app, uid, row)]);
}
