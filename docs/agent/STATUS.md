# Agent status

## 2026-12-19 · Studio kit lands; rule files agree (AG-51)

The studio-kit branch is merged onto the integration line. AGENTS.md, CLAUDE.md, CODEX.md and the studio-kit AGENTS template now defer to the "Who does the work" order in the global agent rules, and point at the operating-manual files that live outside this repo. ASSET-PIPELINE.md prompts Effigy for the studio art direction instead of flat low-poly. New `studio-kit/VISUAL-QA.md` describes the reference-shot loop built in acidlemon-kit (AG-52).


## 2026-12-14 · Tokizu sign-in

Acidlemon ID accepts id.tokizu.app. That host sets a .tokizu.app session cookie. Requests to id.acidlemon.com still set the .acidlemon.com cookie. Climb, Crossfire, GemFight and Tear Runner are registered app ids at their tokizu.app origins. Clash and Cyberhell keep their Acidlemon origins and can return to Tokizu. No deploy in this job.

## 2026-12-04 · Dreidel shared ID

The follow-up to job 20261126-1318 adds skin-only writes, exact Vercel project preview CORS, and 20/100 ranking limits when a board is named. Existing game progress fields and older board queries remain compatible. The integration guide covers lazy snapshot expansion and rollback.

## 2026-12-04 · Dreidel job 18, Ship A round 4

Account deletion advances the version of cold and warm leaderboard snapshots. A cold request that read a deleted score retries from the current snapshot, and interrupted daily cleanup can find the affected dates again. Public responses use the stored snapshot and carry `Cache-Control: no-store`.

## 2026-12-03 · Dreidel job 18, Ship A round 3

The eligible score checkpoint lets older accounts earn Today gelt from their first ranked win and preserves lifetime bests. Cold boards seed two pages per attempt and only return entries once the scan is complete.

## 2026-12-03 · Dreidel job 18, Ship A round 2

Lifetime rankings keep the full best gelt and win totals. The daily board uses the prior score or a first-post baseline and caps each increase at 80 gelt and one win. The collection can sync eligible gelt separately from the purse. Cold public GETs fill snapshots in bounded pages and retain the legacy entries-only response.

## 2026-12-03 · Dreidel job 18, Ship A

The Acidlemon ID feature branch builds on the production baseline `a8fd755` and fast-forwards through the F1/F2 leaderboard fixes at `a192ad4`. Dreidel collection saves accept wins and Chanukah nights. Signed-in score submissions update four bounded-read rankings with per-game caps. Frontlines is registered with its existing CORS denial preserved.

The offline suites mock storage and email. The staging Blob smoke and real sender delivery remain pending operator access. See the job handoff at `/home/box/handoffs/jobs/dreidel-18-signin-leaderboard/`.
