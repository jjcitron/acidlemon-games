import { cors, methodGuard, readJsonLimited, send } from '../lib/http.js';
import { LeaderboardConflict, updateLeaderboardName, updateVersioned, validDisplayName } from '../lib/leaderboard.js';
import { paths } from '../lib/schema.js';
import { readSession } from '../lib/session.js';
import * as store from '../lib/store.js';

const COOLDOWN_SECONDS = 60;

export default async function handler(req, res) {
  const methods = ['GET', 'PUT'];
  res.setHeader('Cache-Control', 'no-store');
  if (cors(req, res, methods) || methodGuard(req, res, methods)) return;
  const session = readSession(req);
  if (!session) return send(res, 401, { error: 'Sign in to set a name.' });
  if (req.query?.app !== 'dreidel') return send(res, 400, { error: 'This app has no leaderboard name.' });

  const pathname = paths.userApp(session.uid, 'dreidel');
  try {
    if (req.method === 'GET') {
      const membership = await store.getJson(pathname);
      return send(res, 200, { name: membership?.display_name ?? null });
    }

    const body = await readJsonLimited(req, 512);
    if (!body.ok) return send(res, body.status, { error: body.error });
    const { name } = body.value ?? {};
    if (!validDisplayName(name)) return send(res, 400, { error: 'Choose a name with 3 to 16 letters, digits, spaces, underscores, or hyphens.' });

    const now = Date.now();
    const throttlePath = paths.leaderboardNameCooldown(session.uid);
    let retryAfter = 0;
    await updateVersioned(store, throttlePath, (prior) => {
      retryAfter = Math.max(0, Math.ceil(((prior?.at ?? -Infinity) + COOLDOWN_SECONDS * 1000 - now) / 1000));
      return retryAfter ? prior : { at: now };
    });
    if (retryAfter) {
      res.setHeader('Retry-After', String(retryAfter));
      return send(res, 429, { error: 'Wait a minute before choosing another name.' });
    }

    const timestamp = new Date(now).toISOString();
    await updateVersioned(store, pathname, (prior) => ({
      ...prior, user_id: session.uid, app: 'dreidel', display_name: name,
      first_seen_at: prior?.first_seen_at ?? timestamp, last_seen_at: timestamp,
    }));
    await updateLeaderboardName(store, session.uid, name);
    return send(res, 200, { name });
  } catch (err) {
    if (err instanceof LeaderboardConflict) return send(res, 409, { error: err.message });
    return send(res, 500, { error: 'Could not update leaderboard name.' });
  }
}
