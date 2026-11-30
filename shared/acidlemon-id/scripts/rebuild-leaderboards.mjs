import { APPS } from '../lib/apps.js';
import { rebuildLeaderboard } from '../lib/leaderboard.js';
import * as store from '../lib/store.js';

if (!process.env.PUBLIC_READ_WRITE_TOKEN && !process.env.BLOB_READ_WRITE_TOKEN) {
  throw new Error('Load the target environment’s Blob credentials before rebuilding.');
}
if (!process.env.ID_SECRET && !process.env.SESSION_SECRET) {
  throw new Error('Load the target environment’s ID configuration before rebuilding.');
}

for (const [app, meta] of Object.entries(APPS)) {
  if (meta.leaderboard) {
    const { rows } = await rebuildLeaderboard(store, app);
    console.log(`${app}: published ${rows.length} leaderboard entries`);
  }
}
