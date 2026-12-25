# Changelog

- The studio commit hook allows inherited placeholder-only .env.example files and continues to block other environment files.

## Acidlemon ID 0.2.6 · 2026-12-25

- The sign-in link opens a page with one Sign in button, so a mail scanner that opens the link no longer uses it up. When the email could not be sent, the next try is not refused, one stumble of the mail service is tried again, and the server log names the reason (AG-203).

## Acidlemon ID 0.2.5 · 2026-12-14

- Sign-in on Tokizu uses id.tokizu.app and a .tokizu.app session cookie. Acidlemon hosts still use the .acidlemon.com cookie. Climb, Crossfire, GemFight and Tear Runner are registered apps at their tokizu.app origins. Clash and Cyberhell keep their Acidlemon origins and can also return to Tokizu.

## Acidlemon ID 0.2.4 · 2026-12-04

- Chanukah Spin can sync validated skins on their own and request up to 100 results on each ranking board. ID also accepts matching Vercel project preview origins.

## Acidlemon ID 0.2.3 · 2026-12-04

- Fence Dreidel leaderboard snapshots during account deletion, including cold boards, and serve rankings without HTTP response caching so deleted scores disappear on subsequent reads.

## Acidlemon ID 0.2.2 · 2026-12-03

- Credit migrated Dreidel players' Today gelt using a versioned eligible checkpoint. Build complete cold rankings across pages and return a retryable response when the scan needs more requests.

## Acidlemon ID 0.2.1 · 2026-12-03

- Preserve full Dreidel lifetime scores, cap daily increases, and accept a synced ranking baseline. Seed cold rankings with bounded reads while keeping the legacy response shape. Pin ID dependencies for clean installs.

## Acidlemon ID 0.2.0 · 2026-12-03

- Add Dreidel collection progress, four cached leaderboard views and app-scoped display names. Bring in F1/F2 hardening and register Frontlines with existing CORS policy.
