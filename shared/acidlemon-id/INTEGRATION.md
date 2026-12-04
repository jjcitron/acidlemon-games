# Deploying and consuming acidlemon-id

## Deployment status

Production already serves the shared endpoints at `https://id.acidlemon.com`. Ship A has an offline candidate for the existing Vercel project rooted at `shared/acidlemon-id`. It reuses the project's configured session, Mailgun and Blob services. A staging smoke requires the staging deployment and dedicated preview Blob credentials. Mailgun delivery for Dreidel and Frontlines was exercised with a mock in this job.

## Wiring a title

Space Runner 3D is already wired as the reference consumer:
`3d-harrier/src/net/identity.js` + `3d-harrier/signin-harness.html`.

Both are **new files**. No existing Space Runner file imports them, so the WS1 stage-signoff QA
candidate is byte-identical with them present. Session and play telemetry stay on WS1 `/api/event`
— identity never emits a play event.

For the other two titles, the same shape applies; neither is touched by this job:

- **Clash of Steel Blades** — schema groundwork only, already landed here (`fighter` kind, six
  slots). No Clash file was edited: Wave 1 (`20260902-1156`) is in flight, and there is no Clash
  checkout on this host anyway. The Clash PR waits for Wave 1.
- **Cyberhell** — consumes this service. Do not build a Cyberhell-only login. Guest assemble/drop
  a pack with Save prompting sign-in belongs to the queued `20260902-1719-cyberhell-editor`, which
  is not started here and must not collide with `1523`.
- **Sumi** — keeps its own live auth for now, untouched. Guest-create and save-requires-sign-in
  for Sumi is a later Sumi packet gated on Joel's exact text. Sumi's `sumi_session` cookie and
  `acidlemon_session` can coexist during cutover; this service does not accept the old cookie.

## Chanukah Spin (Dreidel)

Requests from the production game use `https://id.acidlemon.com` with `credentials: 'include'` and JSON bodies. Browser QA uses a mocked ID transport. The cookie is Secure and SameSite=Lax on `.acidlemon.com`.

| Request | Response |
| --- | --- |
| `GET /api/auth/me` | Signed-in user or 401 |
| `POST /api/auth/request` with `{ email, app: 'dreidel', next: '/?auth=ok' }` | `{ ok: true }`. Verification redirects to `https://spin.acidlemon.com/?auth=ok`. |
| `POST /api/auth/logout` | `{ ok: true }` and clears the shared cookie |
| `PUT /api/saves` with `{ app: 'dreidel', kind: 'collection', id: 'main', payload }` | `{ save }`. A guest receives 401. |
| `GET /api/saves?app=dreidel&kind=collection` | `{ saves }`. A guest receives 401. |
| `GET /api/leaderboard?app=dreidel` | Public `{ entries: [{ name, gelt, wins }] }` with an optional limit (default 10, maximum 50). |
| `GET /api/leaderboard?app=dreidel&board=wins&period=today` | Adds `board`, `period` and today's Eastern date. Valid values are `gelt\|wins` and `today\|all`. |
| Same board GET with `mine=1` | Adds the session player's one-based `ownRank` or `null` for the returned rows. |
| `POST /api/leaderboard` with `{ app: 'dreidel', gelt, wins, baseline? }` | `{ entry }` after recording a signed-in solo or online win. Supply the pre-win eligible `{ gelt, wins }` in `baseline` to credit the award against the separate Today checkpoint. A 409 is retryable with the same totals. |
| `GET /api/leaderboard-name?app=dreidel` | Signed-in player gets `{ name }`, with `null` for an unset name. |
| `PUT /api/leaderboard-name?app=dreidel` with `{ name }` | Saves a per-app name and returns `{ name }`. Malformed names get 400 and updates within one minute get 429. |

A collection PUT synchronizes device progress independently of leaderboard submission. Send
the solo and online win gelt checkpoint in optional `rankedGelt` and all collection awards
in `purse`. The versioned server checkpoint lets a player's first ranked win earn
Today gelt even if their old lifetime score is higher. The service keeps the full
lifetime high-water values and caps daily increases. See [SCHEMA.md](SCHEMA.md) for
validation and legacy collection handling.

Cold GETs seed up to 100 rows per attempt. A successful GET always returns a complete
ranking, with only `{ entries }` for requests with `app` and optional `limit`. If a
larger cold board needs additional requests to seed, GET returns 503 with
`Retry-After: 1` and no entries. Retry the same request to advance the saved cursor.
Warm reads use one stored top-50 snapshot. Every response carries `Cache-Control: no-store`
so an HTTP cache cannot serve a score removed by account deletion. The F1/F2 per-IP
throttle remains 60 board GETs and 30 POSTs per minute per instance.

CORS still allows both `https://spin.acidlemon.com` and `https://dreidel.acidlemon.com`. Dreidel
uses `Chanukah Spin <dreidel@games.acidlemon.com>`. Frontlines adds a registry row for redirects
and sender branding using `Cyberhell: Frontlines <frontlines@games.acidlemon.com>`. Its
browser origin remains outside the credentialed CORS allowlist. It currently declares zero save kinds.

The changes require no manual backfill or configuration changes on the existing project.
To roll back ID, redeploy baseline `a8fd755`, deployment `dpl_8jrvUYTy5oPcQqoXyTHPtomPrSA3`.
The older code ignores the new ranking and cooldown keys and reads collection payloads as stored.
Its closed validator still applies to writes, so roll back the Dreidel client or keep its
sign-in rollout closed before rolling back ID.

## Cutting Sumi over later (not this job)

Sketch only, so the extraction's intent is on record:

1. Set `ID_SECRET` to Sumi's current `SESSION_SECRET` so ids stay stable.
2. Point Sumi's client at `id.acidlemon.com`.
3. Accept either cookie for one release, then drop `sumi_session`.
4. Sumi's existing `users/{hash}.json` and `usernames/{name}.json` objects are *not* migrated by
   this service — it writes under `id/`. A one-time backfill into `id/users/` and
   `id/user-apps/{uid}/sumi.json` is needed, and should be its own packet with its own verifier.
