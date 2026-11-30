// Account deletion. The target planner and cleanup can run against an in-memory store.
//
// Policy: hard-delete private saves and public leaderboard entries that belong to this user.
import { APPS, APP_IDS } from './apps.js';
import { rebuildLeaderboard } from './leaderboard.js';
import { paths } from './schema.js';

const UID_RE = /^[a-f0-9]{32}$/;

// Everything that belongs to one user. Saves are swept for every registered app, kind-agnostic,
// so a kind that was later retired still gets cleaned. The users row goes last so a failure part
// way through leaves the account intact and the delete can simply be retried.
export function accountTargets(uid) {
  return {
    prefixes: [
      ...APP_IDS.map((app) => paths.savePrefix(app, uid, null)),
      paths.userAppPrefix(uid),
    ],
    exact: [
      ...APP_IDS.map((app) => paths.leaderboardEntry(app, uid)),
      paths.loginCooldown(uid), paths.prefs(uid), paths.user(uid),
    ],
  };
}

// store = { removePrefix(prefix) -> count, removeExact(pathname) -> count }, both throwing on error.
export async function deleteAccountData(uid, store, leaderboardStore) {
  // An empty or malformed uid would turn "id/user-apps/<uid>/" into a prefix that matches
  // everyone, so refuse anything that is not a derived user id.
  if (!UID_RE.test(String(uid || ''))) throw new Error('Invalid user id.');
  const { prefixes, exact } = accountTargets(uid);
  let removed = 0;
  for (const prefix of prefixes) removed += await store.removePrefix(prefix);
  for (const [index, app] of APP_IDS.entries()) {
    removed += await store.removeExact(exact[index]);
    if (APPS[app].leaderboard) {
      await rebuildLeaderboard(leaderboardStore ?? await import('./store.js'), app, uid);
    }
  }
  for (const pathname of exact.slice(APP_IDS.length)) removed += await store.removeExact(pathname);
  return removed;
}
