# <Game>: handover for AI agents
<!-- studio-kit:begin (managed by acidlemon-games/studio-kit; edit there, not here) -->
Read first, always: this file. Then only the docs/agent file your task touches. Never read every file "to get context".
Also follow loop/policy/STARTUP.md (operating manual) and the Acidlemon studio workflow.
Tool order: the "Who does the work" section of Joel's global agent rules (Joel 2026-12-13, usage rules 2026-12-14) decides who does each job. It overrides every older Codex-first, Sol-orchestrator or Claude-primary line, including the ones further down this file and in CLAUDE.md, CODEX.md and ROUTING.md.

## Who you're working for
- Joel designs and plays; he doesn't read the code. Plain words, answer first, 5 lines max.
- Show, don't claim: stills/video for anything visual, tests and numbers for the rest. Say what you couldn't check.
- Ask only when it's Joel's call (looks, balance, lore, what goes in, spend, shipping). Do the obvious engineering yourself.
- New ideas go in docs/agent/IDEAS.md. Don't build them unasked.

## Hard rules
- Commit as Joel Citron <jcitron@aimediagroup.com>. Never push to main/master/prod. Never force-push. Work lands in integration/approved via PR.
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
- Rules come only from Joel's words. If this file contradicts what Joel says now, Joel wins; record the change in DECISIONS.md.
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
