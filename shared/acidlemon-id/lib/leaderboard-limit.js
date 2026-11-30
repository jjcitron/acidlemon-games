import { isIP } from 'node:net';

const WINDOW_MS = 60_000;
const MAX_IPS = 10_000;
const limits = { GET: 60, POST: 30 };
const counts = new Map();
let resetAt = 0;

// Restrict requests that reach this function instance. Shared-cache hits use no Blob operations.
export function leaderboardRetryAfter(req, now = Date.now()) {
  if (now >= resetAt) {
    counts.clear();
    resetAt = (Math.floor(now / WINDOW_MS) + 1) * WINDOW_MS;
  }
  const forwarded = process.env.VERCEL === '1' ? req.headers?.['x-vercel-forwarded-for'] : undefined;
  const ip = typeof forwarded === 'string' && isIP(forwarded)
    ? forwarded
    : req.socket?.remoteAddress ?? 'unknown';
  const key = `${req.method}:${ip}`;
  const count = counts.get(key);
  if (count >= limits[req.method] || (count === undefined && counts.size >= MAX_IPS)) {
    return Math.ceil((resetAt - now) / 1000);
  }
  counts.set(key, (count ?? 0) + 1);
  return 0;
}
