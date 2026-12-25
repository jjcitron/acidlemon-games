// GET /api/auth/verify?token=...  -> a page with one button. Uses nothing up: mail scanners open links too.
// POST /api/auth/verify?token=... -> validate token, upsert users + user_apps, mint the shared
// .acidlemon.com session cookie, redirect back into whichever title asked for the link.
// After the cookie is minted, one anonymous signin_success line is written for the scorecard.
import { send } from '../../lib/http.js';
import { getJson, removeByPath } from '../../lib/store.js';
import { sessionCookie } from '../../lib/session.js';
import { requestHost } from '../../lib/hosts.js';
import { paths } from '../../lib/schema.js';
import { APPS, isApp, tokizuReturnOrigin } from '../../lib/apps.js';
import { touchUser } from '../../lib/users.js';
import { userId } from '../../lib/ids.js';
import { logSigninSuccess } from '../../lib/signinEvent.js';
import { confirmPage } from '../../lib/confirmPage.js';

export default async function handler(req, res) {
  if (!['GET', 'HEAD', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD, POST');
    return send(res, 405, { error: 'Method not allowed' });
  }
  // A scanner's probe: answer without touching the token.
  if (req.method === 'HEAD') return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end();

  const token = String(req.query?.token || '');
  // Fallback landing spot if we can't even read the token record to learn the app.
  const fallback = APPS.sumi.origin;
  const fail = (origin, reason) =>
    res.writeHead(302, { Location: `${origin}/?auth=${reason}` }).end();

  if (!token) return fail(fallback, 'invalid');
  const rec = await getJson(paths.loginToken(token));
  if (!rec) return fail(fallback, 'invalid');

  const primary = isApp(rec.app) ? APPS[rec.app].origin : fallback;
  // Only a Tokizu origin registered for this app may replace the Acidlemon return host.
  const origin = tokizuReturnOrigin(rec.app, rec.returnOrigin) || primary;

  if (Date.now() > rec.exp) {
    await removeByPath(paths.loginToken(token));
    return fail(origin, 'expired');
  }

  if (req.method === 'GET') {
    const page = confirmPage(token, rec.app);
    return res.writeHead(200, page.headers).end(page.html);
  }

  // One-time use, and only by the player's own tap.
  await removeByPath(paths.loginToken(token));
  await removeByPath(paths.loginCooldown(userId(rec.email)));

  await touchUser(rec.email, rec.app);

  const path = String(rec.next || '/');
  const safeNext = path.startsWith('/') && !path.startsWith('//') ? path : '/';
  // Dreidel asks for auth=ok explicitly. Canonicalize it once and keep it before any fragment.
  const dreidelNext = rec.app === 'dreidel' ? new URL('/', origin) : null;
  if (dreidelNext) {
    // Assign the parsed parts onto the trusted origin, even for paths containing backslashes.
    const requested = new URL(safeNext, 'https://local.invalid');
    if (requested.origin === 'https://local.invalid') {
      dreidelNext.pathname = requested.pathname;
      dreidelNext.search = requested.search;
      dreidelNext.hash = requested.hash;
    }
    dreidelNext.searchParams.set('auth', 'ok');
  }
  const sep = safeNext.includes('?') ? '&' : '?';

  res
    .writeHead(303, {
      'Set-Cookie': sessionCookie(rec.email, requestHost(req)),
      Location: dreidelNext?.href ?? `${origin}${safeNext}${sep}auth=ok`,
    })
    .end();

  // Telemetry is after the response is committed. It must not change Location,
  // Set-Cookie, or the status, and it must not throw out of this handler.
  try {
    logSigninSuccess(req, rec.app);
  } catch {
    // Logging must never change the redirect or the cookie.
  }
}
