<!-- operating-manual:startup:begin -->
## Operating manual startup adapter
Read `loop/policy/STARTUP.md`, then `loop/policy/SHARED.md` from the repository root.
Read `loop/policy/ROUTING.md` when selecting workers or crossing providers.
Use the read-only preflight for claim-history summaries; never dump full host boards or ledgers into model context.
Those policies override only obsolete shared process, model, or budget defaults; local project safety and product laws remain in force.
Discover `AGENTS.md`, `CLAUDE.md`, `CODEX.md`, `GROK.md`, `GEMINI.md`, and `.github/copilot-instructions.md` when present, then follow `ROUTING.md`, `loop/coordination.md`, `loop/contract.md`, and the existing `loop/guardrails/verify.sh` or `verify.ps1` gate.
Check the nearest nested `AGENTS.md` before working in a subtree and use the existing claims/coordination references for shared files.
This is the native repository entrypoint adapter.
<!-- operating-manual:startup:end -->

# AGENTS.md
<!-- studio-kit:begin (managed by acidlemon-games/studio-kit; edit there, not here) -->
Read first, always: this file. Then only the docs/agent file your task touches. Never read every file "to get context".
Also follow loop/policy/STARTUP.md and the Acidlemon studio workflow. Joel's operating manual is C:\dev\operating_manual on his laptop.

## Who does the work (Joel 2026-12-13)
This order overrides any older Codex-first, Sol-orchestrator or Claude-primary line, in this repo or the operating manual.
- Coder order for personal work:
  1. Local models, when they can handle the job.
  2. Claude on Joel's personal Claude Max: sonnet by default, haiku for light jobs, opus for hard ones.
  3. Gemini through agy (Gemini Pro; always name the model).
  4. Grok.
  5. Codex: Luna for light jobs, Sol by default, never Astra without Joel's yes for that job.
- A tool that hits its cap or fails a job twice: move to the next one.
- Daily cap: Claude, agy, Grok and Codex each use at most 14% of their own weekly limit per day. Check a tool's usage before dispatch, write a `usage` field into the job's task.json, and drop a capped tool for the rest of the day.
- Claude may spawn subagents on other models for build and review steps. Those count against the other tools' own caps. The final verifier is always a different model from the builder.
- Claude accounts: personal jobs only on the personal Claude Max account, company jobs only on the company account. The personal one uses the same jcitron@aimediagroup.com email under Joel's personal org. They are separate logins, never switched back and forth.
- Every Claude job first checks the signed-in account and org (`claude auth status`) and stops on a mismatch. Until the box has a personal login, personal Claude jobs run on the gaming PC.

## Who you're working for
- Joel designs and plays; he doesn't read the code. Plain words, answer first, 5 lines max.
- Show, don't claim: stills/video for anything visual, tests and numbers for the rest. Say what you couldn't check.
- Ask only when it's Joel's call (looks, balance, lore, what goes in, spend, shipping). Do the obvious engineering yourself.
- New ideas go in docs/agent/IDEAS.md. Don't build them unasked.

## Hard rules
- Commit as Joel Citron <jcitron@aimediagroup.com>. Never push to main/master/prod; prod moves only through the gated fast-forward. Never force-push. Work lands in integration/approved via PR.
- Share preview links only. Play tests are Joel's.
- Stage files by name. No `git add -A`. No screenshots over 500 KB in git. Never commit node_modules.
- Every game change: CHANGELOG.md line + version bump + commit + STATUS.md update (docs/agent/routines/finish-a-change.md).
- Never change a test just to make it pass. A failing test outside your change: stop and report.
- Only permissive licences (CC0, CC-BY, MIT, BSD, Apache, zlib, OFL). Read each file's own licence line.
- Acidlemon game rules: no tints/recolours, no photo-real textures on low-poly, no A/T-pose, music pauses on blur, separate music/SFX sliders, touch fades with gamepad, levels unlocked on previews only.
- Use acidlemon-kit for shared code, never copy it.
- Reuse before you build (Joel 2026-12-12): never write or regenerate multiplayer/rooms, controller or touch-layout customization, gamepad, or Acidlemon ID sign-up/sign-in code. Import the pinned acidlemon-kit package (online, layout-editor, touch, gamepad, acidlemon-id). A kit gap is fixed in the kit; if a job seems to need a second copy, stop and report.
- Use shared assets (Joel 2026-12-12): models, rigs, animations, VFX, UI kits and audio in acidlemon-games/studio-kit/SHARED-REGISTRY.md are used as they are. Never regenerate, re-create or restyle a registered asset.
- New 3D models, characters, rigs or animations (Joel 2026-12-12): use a registered asset first; otherwise make it with Effigy on the gaming PC and follow acidlemon-games/studio-kit/ASSET-PIPELINE.md. Never use the old A:\dev\ai\trellis2 install for anything that ships (non-commercial code).
- Before writing a job for the local coder on the gaming PC, read acidlemon-games/studio-kit/LOCAL-CODER.md and follow it (one step, two files, exact check line, no Ollama model names).
- Rules come only from Joel's words. What he says is one-off unless he says standing, permanent, or "from now on, always". If this file contradicts what he says now, he wins; record standing changes in DECISIONS.md.
<!-- studio-kit:end -->

## What this repository is / hosts
- Acidlemon Games is the publisher source snapshot for two playable no-build browser prototypes: Sumi: Ink and Steel, a 2D samurai brawler, and 3D Harrier, a head-tracked rail shooter.
- Sumi: Ink and Steel: https://samurai-action-game.vercel.app/
- 3D Harrier: https://3d-harrier.vercel.app/
- `shared/acidlemon-id/` is the shared identity and save service intended for `https://id.acidlemon.com`; its deployment is currently blocked on prerequisites in `shared/acidlemon-id/INTEGRATION.md`.

## Running and testing
- Serve Sumi: `cd sumi-ink-and-steel && python -m http.server 8000`, then open `http://127.0.0.1:8000/`.
- Serve 3D Harrier: `cd 3d-harrier && python -m http.server 8765`, then open `http://localhost:8765/`.
- 3D Harrier browser QA: from `3d-harrier/`, run `node scripts/run-browser-qa.mjs`; use `--profile signoff` for the longer performance/endurance profile.
- Shared identity checks: from `shared/acidlemon-id/`, run `npm run check` and `npm test`.
- Use HTTP localhost or HTTPS; camera and JSON fetch features do not work from `file://`.

## How the code is built
- `sumi-ink-and-steel/`: static site with `index.html`; runtime code is in `js/`, data in `data/`, and assets in `assets/`.
- `3d-harrier/`: vanilla ES-module Three.js app; `src/engine/` contains projection, tracking, input, and audio, while `src/game/` contains world, player, entities, HUD, and stage management.
- `shared/acidlemon-id/`: shared service code in `lib/` and `api/`, browser client in `client/`, and checks in `scripts/` and `test/`.

## Pointers
- Status: docs/agent/STATUS.md
- Decisions and rejections (don't re-propose): docs/agent/DECISIONS.md
- Traps and lessons: docs/agent/LESSONS.md
- Shared modules this game uses: studio-kit/SHARED-REGISTRY.md
- Studio kit documentation: studio-kit/README.md

Codex / multi-agent entrypoint for this repo.

## Read first
1. `CODEX.md` — local laws, dispatch (Sol orchestrator / Luna executors), budget, done definition
2. `CLAUDE.md` — primary developer/orchestrator laws and shared runtime context
3. `GROK.md` — Grok peer-provider laws and shared runtime context
4. `GEMINI.md` — Gemini project laws and shared runtime context
5. `.github/copilot-instructions.md` — GitHub Copilot project laws and shared runtime context
6. `ROUTING.md` — multi-provider dispatch; use for cross-harness work
7. `loop/coordination.md` — cross-harness discovery, host-global claims, and local lane board
8. `loop/contract.md` — acts alone / queues / wakes
9. `loop/memory/STATE.md` — current state
10. `loop/memory/AGENT_NOTES.md` — repository-local lane board
11. `codex_operating_manual.md` — full doctrine (reference; do not paste whole file into every turn)
12. `config/providers.md` — real CLI invocations for seats

## Runtime
- Deterministic gate: `loop/guardrails/verify.sh` (Windows: `loop/guardrails/verify.ps1`)
- Trust: `loop/memory/trust.tsv`
- Skills: `loop/skills/<name>/SKILL.md`
- Host-global coordination on Joel's workstation: `C:\Dev\agentnotes\PROTOCOL.md`

## Default operating mode
1. **Orchestrator (Sol Extra High):** plan in depth; emit work orders only.
2. **Executors (Luna Extra High):** 3–5 parallel max; one work order each; pin Luna — do not inherit Sol; every spawn has a wall-clock deadline.
3. **Verifier (fresh context):** judge spec + diff only.
4. **Gate:** `verify.sh` final vote before claiming done.
5. **Watchdog:** if an executor is silent/idle past deadline, pull partial output, kill it, reclaim the work — never multi-hour "holding for" teammates.

## Never
See `CODEX.md` NEVER block. Short form: no self-graded done, no unattended auth/billing/migrations/secrets, no dependency adds, no test deletion to pass, no Sol on quiet triage, no open-ended subagent waits.

## Sibling
Claude agents use `CLAUDE.md` + `claude_operating_manual.md`. Same `loop/` runtime.
Cross-provider orchestration (including Grok 4.5) uses `ROUTING.md` + skill `loop/skills/multi-model-dispatch/`.
