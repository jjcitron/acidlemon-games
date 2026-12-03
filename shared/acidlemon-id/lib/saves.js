// saves read/write/attach. A save always belongs to (user_id, app, kind) — guest work has no row
// here at all; it sits in the browser until a magic link is clicked, then attach() folds it in.
import * as store from './store.js';
import { paths, validateSave, isSaveId } from './schema.js';
import { randomId } from './ids.js';
import { LeaderboardConflict, updateVersioned } from './leaderboard.js';

const { getJson, putJson, listPrefix, fetchJson } = store;

export async function putSave(uid, { app, kind, id, payload }) {
  const err = validateSave({ app, kind, payload });
  if (err) return { error: err };
  if (kind === 'collection' && id !== 'main') return { error: 'Collection save id must be main.' };

  const saveId = id === undefined || id === null || id === '' ? randomId() : String(id);
  if (!isSaveId(saveId)) return { error: 'Invalid save id.' };

  const path = paths.save(app, uid, kind, saveId);
  const now = new Date().toISOString();
  if (kind === 'collection') {
    try {
      const save = await updateVersioned(store, path, (prior) => {
        const merged = mergeCollection(prior?.payload, payload);
        if (prior && JSON.stringify(prior.payload) === JSON.stringify(merged)) return prior;
        return { id: saveId, user_id: uid, app, kind, payload: merged,
          created_at: prior?.created_at || now, updated_at: now };
      });
      return { save };
    } catch (err) {
      if (err instanceof LeaderboardConflict) return { error: 'Collection changed during the update.', status: 409 };
      throw err;
    }
  }

  const prior = await getJson(path);
  const record = {
    id: saveId,
    user_id: uid,
    app,
    kind,
    payload,
    created_at: prior?.created_at || now,
    updated_at: now,
  };
  await putJson(path, record);

  return { save: record };
}

function mergeCollection(previous, next) {
  if (!previous) return next;
  const owned = [...new Set([...previous.owned, ...next.owned])].slice(0, 64);
  if (!owned.includes(next.equipped)) owned[owned.length - 1] = next.equipped;
  const merged = { ...next, purse: Math.max(previous.purse, next.purse), owned };
  if (Object.hasOwn(previous, 'wins') || Object.hasOwn(next, 'wins')) {
    merged.wins = Math.max(previous.wins ?? 0, next.wins ?? 0);
  }
  if (Object.hasOwn(previous, 'rankedGelt') || Object.hasOwn(next, 'rankedGelt')) {
    merged.rankedGelt = Math.max(previous.rankedGelt ?? 0, next.rankedGelt ?? 0);
  }
  if (previous.nights || next.nights) merged.nights = [...new Set([...previous.nights ?? [], ...next.nights ?? []])].sort((a, b) => a - b);
  return merged;
}

export async function getSave(uid, app, kind, id) {
  if (!isSaveId(id)) return null;
  return getJson(paths.save(app, uid, kind, id));
}

export async function listSaves(uid, app, kind) {
  const blobs = await listPrefix(paths.savePrefix(app, uid, kind)).catch(() => []);
  const rows = await Promise.all(blobs.map((b) => fetchJson(b.url)));
  return rows
    .filter(Boolean)
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
}

// Fold a batch of guest rows into the signed-in user. Each item is validated independently so one
// bad row doesn't lose the rest of someone's work; the caller gets a per-item result.
export async function attachSaves(uid, app, items) {
  const list = Array.isArray(items) ? items.slice(0, 50) : [];
  const results = [];
  for (const item of list) {
    const { save, error } = await putSave(uid, {
      app,
      kind: item?.kind,
      id: item?.id,
      payload: item?.payload,
    });
    results.push(error ? { ok: false, id: item?.id ?? null, error } : { ok: true, id: save.id });
  }
  return results;
}
