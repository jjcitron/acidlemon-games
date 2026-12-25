# acidlemon-id — shared magic-link identity + saves

One Acidlemon identity across its game titles and website. Magic link by email (Mailgun, from
acidlemon.com),
one session cookie on `.acidlemon.com` (and `.tokizu.app` when the request host is `id.tokizu.app`), guest-create with sign-in required to save.

Extracted from the live Sumi implementation in `samurai-action-game-repo/api/`. **Those Sumi files
were not modified** — this is a copy that generalises them. Sumi keeps running on its own auth
until it is cut over in a later packet.

- Schema and the guest→account flow: [`SCHEMA.md`](./SCHEMA.md)
- Client integration and rollback: [`INTEGRATION.md`](./INTEGRATION.md)

## Shape

Deployed as its own Vercel project at `https://id.acidlemon.com`, and also served at
`https://id.tokizu.app` for Tokizu titles. Registered titles call it with `credentials: 'include'`.
A request to `id.acidlemon.com` still sets `Domain=.acidlemon.com`. A request to `id.tokizu.app`
sets `Domain=.tokizu.app`. The browser will not accept the other domain from that host.
`www.acidlemon.com` is also an approved CORS origin. Pages on `*.tokizu.app` should use
`https://id.tokizu.app` so the Lax cookie is same-site. The shared client does that from the page
hostname unless `base` is passed. That way there is exactly one auth implementation, not vendored copies that drift.

```
lib/apps.js     app registry — hosts, branding, allowed save kinds, CORS allowlist
lib/ids.js      opaque stable user ids (HMAC of email)
lib/session.js  HMAC-signed cookie on .acidlemon.com, or .tokizu.app for id.tokizu.app
lib/hosts.js    production id hosts and which cookie domain each one may set
lib/store.js    Vercel Blob helpers (from Sumi)
lib/mailgun.js  magic-link email, branded per title (from Sumi)
lib/schema.js   record shapes, blob paths, validation, fighter-kit slots
lib/users.js    users + user_apps upserts
lib/account.js  account-deletion plan + sweep (store injected, so it is selftested offline)
lib/saves.js    save read/write, guest attach
lib/leaderboard.js  versioned score updates and bounded ranking snapshots
lib/http.js     json/method helpers (from Sumi) + credentialed CORS
lib/signinEvent.js  one anonymous signin_success line after a magic link is accepted

api/auth/request.js   POST { email, app, next? }  -> emails a link
api/auth/verify.js    GET  ?token=...             -> page with a Sign in button, uses nothing up (mail scanners open links)
                      POST ?token=...             -> cookie + redirect back into the title
api/auth/me.js        GET                         -> { id, email, username, apps[] } | 401
api/auth/logout.js    POST                        -> clears the shared cookie
api/auth/delete-account.js POST { confirm:true, app? } -> hard-deletes the account + receipt email
api/saves/index.js    GET ?app=&kind= | PUT       -> list / upsert  (401 = sign in to save)
api/saves/attach.js   POST { app, items[] }       -> fold guest work into the account
api/prefs.js          GET | PUT                    -> read / validate and store account preferences
api/leaderboard.js    GET ?app=&limit=              -> public { entries: [{ name, gelt, wins }] }
                      POST { app, gelt, wins, baseline? } -> signed-in scores as { entry }
api/leaderboard-name.js   GET | PUT ?app=dreidel  -> read / set a leaderboard name

client/acidlemon-id.js   browser client the titles import
scripts/selftest.mjs     offline checks (no network, no deps)
```

From `shared/acidlemon-id`, run `npm ci`, `npm test`, and `npm run check` for a clean offline
test run after dependencies are installed. The leaderboard tests use mocked storage, sessions and mail.

## Consuming it from a title

```js
import { AcidlemonId } from 'https://id.acidlemon.com/client/acidlemon-id.js';

const id = new AcidlemonId({ app: 'space-runner-3d' });
await id.boot(['level']);          // resolves session; folds in guest work after a link lands

const r = await id.save('level', payload, 'stage-3');
if (r.needsSignIn) {
  // Work is already safe in localStorage. Show the email form.
  await id.requestLink(email, '/editor');
}
```

`save()` stashes to `localStorage` *before* it calls the server, so an unauthenticated or failed
save never costs the player their build.

## Chanukah Spin and Frontlines

The `dreidel` app defaults to `https://spin.acidlemon.com` for magic-link returns and allows
credentialed requests from both production game origins and matching Vercel project previews.
The browser harness mocks preview ID traffic. A signed-in player can sync their collection,
including skin-only updates, post solo and online wins, and choose an
app-only leaderboard name. Guests can read the gelt and wins rankings for today and all time.
Today uses a separate eligible-gelt checkpoint, so players with older lifetime scores
earn credit from their first ranked win. Cold leaderboards build a snapshot on demand.
When a scan needs another request, the API returns a retryable 503 until the ranking
is complete. Ranking responses check the current stored snapshot so a successful account
deletion takes effect on the next read. See [INTEGRATION.md](INTEGRATION.md) for the wire contract.

The `frontlines` registry entry supplies its magic-link redirect and sender branding. Frontlines
declares no cloud save kinds and its browser origin remains outside the CORS allowlist.

See the [Dreidel client contract and rollback](./INTEGRATION.md#chanukah-spin-dreidel) and
[collection and leaderboard schema](./SCHEMA.md#chanukah-spin-collections-and-leaderboard).

## Account deletion (Apple 5.1.1(v))

`POST /api/auth/delete-account { confirm: true, app? }` needs a session (401 otherwise). It
**hard-deletes** the users row, every `user_apps` row, the saves in every registered title, the
preferences record, login cooldown, and leaderboard rows in every registered app. Leaderboard
rows appear publicly under the player's display name or a generated pseudonym and are hard-deleted
with the account. The endpoint clears the shared cookie and emails a receipt from the title's
own sender (`from` in `lib/apps.js`, e.g. CyberKart). Any future published player creations
keep their content with the account attribution removed. The client receives
`id.deleteAccount()` -> `{ ok, receipt } | { error }`.

## Sign-in event

A successful `POST /api/auth/verify` writes one JSON line to stdout after the session cookie is
minted: `{ game: "acidlemon-id", name: "signin_success", type: "signin", props: { app }, ... }`.
`app` is a registry id (`sumi`, `cyberkart`, …). The line has no email, user id, token, cookie,
IP, or user agent. Opening the link, and invalid and expired tokens, emit nothing. Count sign-ins by this line, not by requests to `/verify`.
A mail that could not be sent writes `magic_link_send_failed` with a reason (`http_401`, `timeout`, `network`, ...) and starts no cooldown.
The log is try/caught so it cannot change `Location` or `Set-Cookie`. Read it from the Vercel
runtime logs. It is not a Blob write. Preview hosts, non-production `VERCEL_ENV`, QA query flags,
automation user agents, and the `acidlemon_internal=1` cookie are marked `internal`.

## Checks

```
node scripts/selftest.mjs
npm test
```

`npm test` covers sign-in, app contracts, Dreidel rankings and Blob ETag behavior with mocks. Offline assertions cover schema rules, preferences and body limits, fighter-kit slots, blob paths,
cookie attributes, session tamper-resistance, id stability, app registration, Mailgun sender/receipt
copy and the account-deletion sweep against an in-memory store. Mailgun delivery and real Blob I/O
require staging credentials and are tracked in [INTEGRATION.md](./INTEGRATION.md).

## Rules this service keeps

- No second auth system. If a title needs sign-in, it calls this.
- Membership is `user_apps` rows, never a `users.app` column.
- Guest work lives in the browser until a link is clicked.
- Redirect targets come from the server-side app registry, never from request input. A Tokizu return host is used only when it is the origin registered for that app.
- The public Blob store never receives a raw email.
- A body that is missing, invalid JSON, or not a JSON object is a 400 JSON error. Handlers do not throw.
