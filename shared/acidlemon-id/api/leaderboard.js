// Public rankings and authenticated best-of scores for apps with a leaderboard.
import { appOrNull } from '../lib/apps.js';
import { cors, methodGuard, readJson, send } from '../lib/http.js';
import { easternDate, LeaderboardConflict, listEntries, recordScore, validateScore } from '../lib/leaderboard.js';
import { leaderboardRetryAfter } from '../lib/leaderboard-limit.js';
import { readSession } from '../lib/session.js';
import * as store from '../lib/store.js';

const cachePolicy = 'public, max-age=0, s-maxage=5, stale-while-revalidate=10';
const easternTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

export default async function handler(req, res) {
  const methods = ['GET', 'POST'];
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Origin');
  if (cors(req, res, methods)) return;
  if (methodGuard(req, res, methods)) return;

  const retryAfter = leaderboardRetryAfter(req);
  if (retryAfter) {
    res.setHeader('Retry-After', String(retryAfter));
    return send(res, 429, { error: 'Too many leaderboard requests.' });
  }

  const posting = req.method === 'POST';
  const session = posting ? readSession(req) : null;
  if (posting && !session) return send(res, 401, { error: 'Sign in to post scores.' });

  const input = posting ? await readJson(req).catch(() => null) : req.query;
  const app = input?.app;
  const meta = typeof app === 'string' ? appOrNull(app) : null;
  if (!meta) return send(res, 400, { error: 'Unknown app.' });
  if (!meta.leaderboard) return send(res, 400, { error: 'This app has no leaderboard.' });

  if (!posting) {
    const { board = 'gelt', period = 'all' } = input;
    if (!['gelt', 'wins'].includes(board) || !['today', 'all'].includes(period)) {
      return send(res, 400, { error: 'Use board=gelt or wins, and period=today or all.' });
    }
    const now = new Date();
    const date = period === 'today' ? easternDate(now) : undefined;
    const personal = input.mine === '1';
    try {
      const { entries, ownRank, pending } = await listEntries(store, app, input.limit, {
        board, date, uid: personal ? readSession(req)?.uid : undefined,
      });
      if (pending) {
        res.setHeader('Retry-After', '1');
        return send(res, 503, { error: 'Leaderboard is loading. Please retry.' });
      }
      // The shared cache must expire even its stale window before the ET date rolls.
      if (!personal && (!date || easternTime.format(now) < '23:59:44')) {
        res.setHeader('Cache-Control', cachePolicy);
        res.setHeader('CDN-Cache-Control', cachePolicy);
      }
      const extended = input.board !== undefined || input.period !== undefined || personal;
      return send(res, 200, {
        entries,
        ...(extended ? { board, period } : {}),
        ...(date ? { date } : {}),
        ...(personal ? { ownRank: ownRank || null } : {}),
      });
    } catch (err) {
      if (err instanceof LeaderboardConflict) {
        res.setHeader('Retry-After', '1');
        return send(res, 503, { error: err.message });
      }
      return send(res, 500, { error: 'Could not load leaderboard.' });
    }
  }

  const error = validateScore(input);
  if (error) return send(res, 400, { error });
  try {
    return send(res, 200, { entry: await recordScore(store, app, session.uid, input) });
  } catch (err) {
    if (err instanceof LeaderboardConflict) {
      res.setHeader('Retry-After', '1');
      return send(res, 409, { error: err.message });
    }
    return send(res, 500, { error: 'Could not post score.' });
  }
}
