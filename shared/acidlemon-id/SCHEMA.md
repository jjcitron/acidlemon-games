# Shared identity schema — users, user_apps, saves

Job `20260903-0836-shared-auth-saves`. Direction OK'd by Joel 2026-09-03.

## Why membership is a table, not a column

One person plays more than one title. A single `users.app` column can only ever record the last
title they touched, so it cannot answer "does this player already own a Cyberhell pack?" without
destroying the answer to the same question about Sumi. Membership is therefore its own row per
(user, app), and the user record carries only a soft `last_app` pointer for routing and copy.

## Logical schema

This is the canonical shape. It is written as DDL because that is the clearest way to state it and
because a SQL backend is the likely destination, but nothing is deployed to SQL by this job — see
"Physical mapping" for what actually stores the bytes today.

```sql
CREATE TABLE users (
  id          TEXT PRIMARY KEY,   -- opaque, stable, derived from the email (see note below)
  email       TEXT UNIQUE,        -- NOT persisted by the current blob backend; see note
  username    TEXT UNIQUE,        -- optional display name, claimed after first sign-in
  created_at  TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL,
  last_app    TEXT REFERENCES apps(id)   -- soft pointer, routing/copy only, never authorization
);

CREATE TABLE user_apps (
  user_id       TEXT NOT NULL REFERENCES users(id),
  app           TEXT NOT NULL,    -- registered title id, including acidlemon-com for the website
  first_seen_at TIMESTAMPTZ NOT NULL,
  last_seen_at  TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, app)
);

CREATE TABLE saves (
  id         TEXT NOT NULL,       -- unique within (user_id, app, kind)
  user_id    TEXT NOT NULL REFERENCES users(id),
  app        TEXT NOT NULL,
  kind       TEXT NOT NULL,       -- level | fighter | pack | collection
  payload    JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, app, kind, id)
);
```

`app` ids: `sumi`, `space-runner-3d`, `clash-of-steel-blades`, `cyberhell`, `cyberkart`,
`dreidel`, `frontlines`, `acidlemon-com`, `climb`, `crossfire`, `gemfight`, `tear-runner`.
The website has no save kinds and uses the shared account and
preferences API. Save kinds are `level`, `fighter`, `pack`, and `collection`.

A `kind` is only accepted for an app that declares it (`lib/apps.js` → `kinds`), so a Cyberhell
client cannot write a `fighter` row into Clash's namespace. Today: Sumi and Space Runner 3D take
`level`, Clash takes `fighter`, Cyberhell takes `pack`, and Dreidel takes `collection`.

### Note on `users.email` — deviation from DESIGN.md, deliberate

DESIGN.md lists `users (id, email, created_at, last_app)`. The current backend is the **public**
Vercel Blob store that Sumi already uses, and Sumi's existing code deliberately never writes a raw
email into it (see the comment in `samurai-action-game-repo/api/auth/username.js`). Persisting
`email` now would be a privacy regression against the live behaviour, so:

- `users.id` is `HMAC(ID_SECRET, lower(trim(email)))`, truncated to 32 hex chars — stable,
  unguessable, and not reversible to an address.
- The raw email lives only inside the HMAC-signed session cookie, and is echoed back by
  `/api/auth/me` to the signed-in player themselves.
- The `email` column above is kept in the logical schema for the eventual private/SQL backend,
  where storing it is safe and makes account recovery and support possible.

This is the one place the implementation intentionally diverges from the design doc. Flagging it
for review rather than silently choosing either side.

### Note on the id secret

Sumi derived its user hash from `SESSION_SECRET`. That conflates two jobs: signing cookies (which
you want to be able to rotate) and naming users (which must never change). `lib/ids.js` reads
`ID_SECRET` and falls back to `SESSION_SECRET`, so the ids stay byte-compatible with what Sumi has
already written. **Set `ID_SECRET` once to the current `SESSION_SECRET` value before rotating
`SESSION_SECRET`, or every user and save is orphaned.**

## Physical mapping (Vercel Blob, today)

Reuses Sumi's existing public Blob store. The service uses `@vercel/blob`, with conditional writes
for leaderboard updates. All keys sit under an `id/` prefix so this service never
collides with Sumi's existing `users/`, `usernames/`, `levels/`, and `tokens/` objects.

| Logical row | Blob pathname |
| --- | --- |
| `users` | `id/users/{user_id}.json` |
| `user_apps` | `id/user-apps/{user_id}/{app}.json` |
| `saves` | `id/saves/{app}/{user_id}/{kind}/{save_id}.json` |
| leaderboard entries | `id/leaderboard/{app}/{user_id}.json` |
| F1/F2 legacy leaderboard top 50 | `id/leaderboard-top/{app}/{opaque_board_id}.json` |
| player preferences | `id/prefs/{user_id}.json` |
| login token (transient, 15 min, one-time) | `id/tokens/{token}.json` |
| resend cooldown (transient, 60 s) | `id/tokens/by-user/{user_id}.json` |

Each record has its own object path. `save_id` is constrained to `[A-Za-z0-9_-]{1,48}`
because clients supply it (a guest row keeps
its local id through attach), and an unconstrained id could climb out of its prefix.

## Chanukah Spin collections and leaderboard

Collections use save id `main`. The skin-only payload contains `owned_skins` (up to 64 unique
skin IDs) and `selected_skin` (an owned ID). IDs come from the Chanukah Spin catalog, including
its encoded shape and finish combinations. IDs already stored under the old syntax-only validator
remain valid for that player. The game can also send `purse` (integer 0–1,000,000), `owned`,
`equipped` and `israel` (boolean), with optional integer `wins` (0–100,000), integer
`rankedGelt` (0–1,000,000) and `nights` (unique integers 1–8). If a client sends both field
pairs, their values must agree. A skin-only write retains game progress and includes the
skin-only fields in subsequent reads. Older saves still load.

ETag-checked writes merge purse, ranked gelt and wins by maximum, union owned skins and nights,
and use the incoming selection. Full game writes also update the region. Collection writes are
independent of rankings.

| Data | Path |
| --- | --- |
| All-time source rows | `id/leaderboard/dreidel/{uid}.json` |
| Daily source rows | `id/leaderboard-days/dreidel/{YYYY-MM-DD}/{uid}.json` |
| Ranked top 100 | `id/leaderboard-boards/dreidel/{all-or-date}/{opaque-board-id}.json` |
| Display name | `display_name` on `id/user-apps/{uid}/dreidel.json` |
| Name update cooldown | `id/leaderboard-name-cooldown/{uid}.json` |

Signed-in score POSTs carry total eligible gelt and lifetime wins. Dreidel adds gelt to
`rankedGelt` on solo and online wins and saves finishing awards from all modes in `purse`.
An older collection without `rankedGelt` starts its eligible gelt at zero because the
older purse mixes modes. Existing ranked rows keep their known bests.

All-time rankings keep the full validated gelt and win high-water marks. Clients can
include `baseline: { gelt, wins }` with their eligible totals before the game. Both
baseline integers must be between zero and the corresponding posted totals.

The all-time source row stores an optional `eligible_gelt: { version: 1, gelt, wins }`
checkpoint for Today. On the first ranked win, the baseline starts this checkpoint
independently of the lifetime gelt best. On subsequent wins, the service compares
against the higher of the saved checkpoint and the pre-win baseline. For rows written
by the previous release, the reported win total prevents an already processed win
from being credited again during rollout. The checkpoint can advance while lifetime
totals stay the same. Clients that omit the baseline can still increase lifetime
totals. Their posts use the legacy daily calculation until the account has an
eligible checkpoint.

Today's gains use the server's calendar date in America/New_York and are capped at
**80 gelt and one win per POST**. A table has at most eight seats, ten starting gelt
per seat and one winner. A repeat or stale total earns zero.
Older daily rows are retained, and account deletion removes the player's source rows and
ranked copies. Candle progress uses ET dates December 4–11, 2026, as a calendar-day
simplification of sundown.

Rankings sort by the selected score, then the other score, then earliest improvement.
Each steady-state GET reads only snapshot metadata and its body. A cold GET seeds
at most two 50-row pages per attempt and retries an ETag conflict once. Boards of up
to 100 rows finish on their first healthy request. Larger cold boards save their
cursor and return a non-cacheable 503 with `Retry-After: 1` and no entries while the
scan is unfinished. The next GET resumes the scan. During account deletion, each affected
snapshot gets a new revision. A missing snapshot starts with empty candidates and an unset
cursor so the next GET scans the surviving source rows. Existing scan progress is preserved
unless a deleted candidate requires a rebuild to refill the ranking. A daily snapshot key
keeps its date discoverable if deletion is interrupted after removing a source row.
Ranking responses use `Cache-Control: no-store` so each GET checks the current snapshot.
Successful legacy responses contain only `{ entries }`.
An explicit `board` enables the 20-entry default and 100-entry cap. A request for more than 50
entries restarts an older top-50 snapshot scan before serving the expanded ranking. The optional
snapshot `capacity` field tracks how many candidates its scan retained.
Writes use ETag checks and contention retries from F1/F2. Public entries carry
the name, gelt and wins. Absent
a claimed name, the display uses `Spinner XXXX`. A claimed name must already be in
Unicode NFKC form and consist of 3–16 letters, digits, spaces, underscores or hyphens.
Validation rejects URLs, email addresses and common abusive terms.

## Player preferences

`GET /api/prefs` and `PUT /api/prefs` require the shared signed-in session. The GET response is
`{ "prefs": { ... } }`; when no record exists it returns defaults. PUT accepts the preference
object directly and returns the canonical saved object in the same wrapper. Request bodies are
capped at 4 KiB. Volume values are finite numbers from 0 through 1, the three switches are
booleans, and unsupported fields are rejected. The server sets `updatedAt` when it saves.

```json
{
  "audio": { "master": 1, "music": 0.8, "sfx": 1 },
  "emailOptIn": false,
  "releaseNotify": true,
  "reducedMotion": false,
  "updatedAt": "2026-11-22T12:00:00.000Z"
}
```

## Clash of Steel Blades — fighter kit

Groundwork only, per the job constraints: the slot vocabulary is fixed now so that fighters saved
today are still readable when the real mixer UI is built. No editor, no textures, no Wave 1 files
touched.

```
slots = { head, torso, arms, legs, weapon, style }
```

Every slot is optional and nullable — a guest may have mixed only a head — but unknown slots are
rejected, which keeps the vocabulary closed while the customizer is still being designed. Slot
values are opaque string ids up to 64 chars; resolving an id to art is the title's job, not
identity's. Textures/meshes come later.

```json
{
  "id": "fighter-1", "user_id": "…", "app": "clash-of-steel-blades", "kind": "fighter",
  "payload": { "slots": {
    "head": "head-oni-01", "torso": "torso-lamellar-02", "arms": "arms-bare-01",
    "legs": "legs-greaves-01", "weapon": "weapon-odachi-01", "style": "style-iai"
  } }
}
```

## Session

One HMAC-signed httpOnly cookie, `acidlemon_session`. `id.acidlemon.com` sets `Domain=.acidlemon.com`,
so a single magic link covers every registered Acidlemon title and the website hosts. `id.tokizu.app`
sets `Domain=.tokizu.app` for Tokizu titles. A response can set only the domain of the host that sent it,
so the Acidlemon cookie attributes are unchanged. `Secure`, `SameSite=Lax` (Lax
survives the top-level GET navigation the magic link performs, and same-site fetches to the matching id host), 30-day `Max-Age`, and the signed payload's `iat` is rejected
past the same window so a copied token can't outlive its cookie.

`readSession()` re-derives `user_id` from the email in the payload rather than reading a `uid`
field, so a forged or stale payload cannot claim another user's saves.

Sumi's existing host-only `sumi_session` cookie is untouched and is not accepted by this service.
The two can coexist during cutover.

## Guest → signed-in

Guest work is never written to `saves`. It sits in `localStorage` under
`acidlemon.guest.{app}.{kind}` until a magic link is clicked, then `POST /api/saves/attach` folds
it into the account and the local rows are dropped. `PUT /api/saves` answering `401` is the whole
hook: the client keeps the build on disk and shows the sign-in form instead of losing it.
