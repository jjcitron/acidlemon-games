# <Game>: handover for AI agents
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

## What the game is
(One screen: genre, setting, platforms, live URL, preview URL, status. Link GAME.md/DESIGN.md if present.)

## Running and testing
(Exact commands. Which test for which change. How to capture stills.)

## How the code is built
(Folders, key objects, where tuning numbers live.)

## Pointers
- (Sumi titles only; delete this line in other games) Sumi Bible (required reading for Sumi story, levels, art and copy; if a job conflicts with it, stop and ask Joel): jjcitron/acidlemon-kit `docs/sumi-bible/SUMI-BIBLE.md` (kit copy); box copy /home/box/acidlemon/shared/sumi-bible/SUMI-BIBLE.md.
- Status: docs/agent/STATUS.md
- Decisions and rejections (don't re-propose): docs/agent/DECISIONS.md
- Traps and lessons: docs/agent/LESSONS.md
- Shared modules this game uses: acidlemon-games/studio-kit/SHARED-REGISTRY.md
