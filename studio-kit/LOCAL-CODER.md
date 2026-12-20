# Local coder: instructions for the dev agent (updated 2026-12-12)

Copies: `A:\dev\local-coder\DEV-AGENT-INSTRUCTIONS.md` on the gaming PC and `studio-kit/LOCAL-CODER.md` in jjcitron/acidlemon-games. Keep them identical. Read this before you write any job for the local coder.

These replace anything you knew about Ollama model names on the gaming PC.

## What changed

- Ollama is retired on the gaming PC. Its service is stopped and its scheduled task is disabled. Do not send jobs with Ollama model names (`qwen3-coder-64k`, `qwen35-9b-64k`, `lc-qwen4-32k`, `qwen3-coder:30b` and so on). A job that names one now fails with "not a llama.cpp profile in config.json (Ollama is retired)".
- The worker serves models itself through llama.cpp. The default is `qwen4-35b-a3b` (Qwen4-35B-A3B, Q4_K_M, 128k context, about 65 tokens/s).
- The default turn limit is 50 (was 40). The hard cap is still 50.
- Reads are allowed up to 250 lines per call on profiles with 48k context or more (was 80). A hook enforces it.
- Model thinking is capped at 3,000 tokens per turn on the server. You do not need to ask for it.

## How to send a job

Unchanged: write `A:\dev\local-coder\queue\.<id>.tmp`, then rename it to `queue\<id>.md`. Results land in `done\<id>.result.md` or `failed\<id>.result.md`.

Front matter:

```
---
repo: <folder under A:\dev>
branch: <short-name>
base: <commit or origin/branch>
check: <command that proves the job>
max_minutes: 30
family: <stable name shared by retries of the same task>
---
```

- Leave `model:` out. The default is the right choice. Only name a profile when Joel asks for a comparison.
- Always give a `check:` line. Without one the worker guesses `npm test`.
- If the repo's tests launch a browser, put the browser path in the check. Dreidel needs it:
  `check: set "CHROME_PATH=C:\Users\joelc\AppData\Local\ms-playwright\chromium-1255\chrome-win64\chrome.exe" && npm test`
  Without it two Dreidel Playwright tests fail on `/usr/bin/google-chrome` and a correct change is marked failed.
- Do not set `max_turns` below 40. Medium jobs use 40 to 50 turns.

## Profiles available

| Profile | Use |
|---|---|
| `qwen4-35b-a3b` | Default. Use for everything local. |
| `qwen38-27b` | Alternate, 57k context. Level with the default on small jobs, failed one medium job on wrong file paths. Comparison runs only. |
| `qwen38-27b-mtp` | Same model with a draft head, faster but only 32k context. Comparison runs only. |
| `qwen3-coder-30b-a3b` | Older. Do not use. |

`flint` and `qwen3-coder-next` were removed on 2026-12-12; jobs naming them fail.

## What to send locally and what to escalate

Measured on 2026-12-11 with the default profile:

- Send locally: a change in one to four named files with a test that proves it. CSS rules, a small UI behaviour, a guard or flag in a module, a new unit test. These finish in 2 to 5 minutes.
- Send locally with care: a change across five or more files, or one that needs the model to find the right place itself. Expect 10 to 20 minutes and up to 50 turns.
- Do not send locally: bugs that are intermittent, timing or race related, or that only reproduce in a real browser (the acidlemon-kit touch Save bug failed on every local model, 30 minutes each time, with no edit made). Escalate these straight to the next tool in the routing order.

A result of "N/50 turns with no diff" means the model never found what to change. Do not retry it locally with the same text. Either add the exact file and line range to the job, or escalate.

## Brief contract (added 2026-12-12)

The local model sees nothing of your conversation. Each job must stand alone.

- One step per job. A feature that needs three steps is three jobs, sent one after another.
- At most two source files per job, plus the test file. If a change needs more, split it or escalate.
- Describe the change in two to four sentences, then give the exact `check:` command.
- You read the diff and run the check yourself before accepting the result. "done" from the worker means its check passed, not that the change is right.
- One corrected retry, with the reason the first try failed added to the job. After that, do the work with the next tool in the routing order; do not send it a third time.

## Reuse rules (Joel, 2026-12-12)

These apply to every job you write, local or not, and the worker repeats them to the local model.

- Reuse before you build. Check `acidlemon-kit` and the shared registry (`studio-kit/SHARED-REGISTRY.md`) before writing anything new.
- Never write or regenerate code that already exists in the kit: multiplayer rooms and lobby (`packages/online`), controller and touch-layout customization (`packages/layout-editor`, `packages/touch`), gamepad mapping and fade (`packages/gamepad`), Acidlemon ID sign-up and sign-in (`packages/acidlemon-id`). Import the pinned kit tag. A game-specific need goes in layout data or a thin adapter; a kit gap is fixed in the kit.
- Use shared assets. Models, rigs, animations, VFX, UI kits and audio listed in the shared registry are used as they are. Do not regenerate, re-create or restyle an asset that is registered there.
- If a job seems to need a second copy of any of these, stop and report instead of building it.

## Prompt style that works

- Name the files to change and, where you know them, the line numbers or the selector/function to edit.
- State the acceptance as checks a test can assert. Say which test file to add and what it asserts.
- Say what must not change ("portrait rules unchanged", "never edit src/vendor/").
- One task per job. Split a task that touches two unrelated areas.
- Keep the goal under about 40 lines. Do not paste whole files; the model reads them itself.
- Do not write "at most 80 lines" in job rules any more. The worker states the read limit.
- Steps only the box can do (verifier pass, files under /home/box) should be marked as "done by the box, skip".
- Give the worktree-relative paths, not absolute ones. Models that build an absolute path from the branch name get it wrong.

## Lemonade

You do not need Lemonade for coding jobs. The worker does not use it.

Lemonade runs on the gaming PC at `http://127.0.0.1:13305` (OpenAI-compatible API under `/api/v1`, MCP at `/mcp`). It listens on localhost only, so it is reachable from the gaming PC itself and not from another machine unless Joel opens it up. It keeps one LLM loaded at a time and that model takes most of the 16 GB of VRAM, so never load a Lemonade model while a local-coder job is running: both slow to a crawl. Ask Joel before using it.

## Limits to respect

- One job runs at a time. The GPU has 16 GB and the model uses about 13.7 GB while loaded. It unloads after 10 idle minutes.
- Effigy (the 3D asset tool at `A:\dev\Effigy`, see `studio-kit/ASSET-PIPELINE.md`) needs the same GPU. Do not queue a local-coder job while an Effigy job is generating, and do not start Effigy work while a local-coder job runs. The local coder never generates 3D assets; asset work goes through Effigy.

## Effigy and local-coder jobs: check, stop, start (Grok Bot dev bot and any agent on the gaming PC)

Run these on the gaming PC before you queue a local-coder job:

1. Check: `powershell -NoProfile -ExecutionPolicy Bypass -File A:\dev\tools\effigy-ctl.ps1 status`. It prints one JSON line, for example `{"running":true,"api":true,"busy":false,"workers":0,"vramMB":1042}`.
2. If `"running":false`, queue the job.
3. If `"running":true` and `"busy":false`, Effigy is idle. Stop it to free the GPU, then queue the job: `powershell -NoProfile -ExecutionPolicy Bypass -File A:\dev\tools\effigy-ctl.ps1 stop` (prints `STOPPED n process(es), 0 left, VRAM now ... MB`).
4. If `"busy":true`, an asset job is generating. Do not stop it and do not queue. Wait, checking every 2 minutes; a character step takes under 3 minutes. If it is still busy after 15 minutes, ask Joel. Stopping a busy Effigy loses the step that is running (finished steps are kept).
5. After your local-coder jobs are done, start Effigy again only if you stopped it: `powershell -NoProfile -ExecutionPolicy Bypass -File A:\dev\tools\effigy-ctl.ps1 start` (prints `STARTED http://127.0.0.1:8000`). It refuses while the kill switch is paused.

Only use `effigy-ctl.ps1`. Do not kill python or uv processes by name: other AI tools on this PC use them too. The kill switch (`A:\dev\ai-killswitch`) already stops Effigy on pause and restarts it on resume. While `A:\dev\ai-killswitch\state\PAUSED.flag` exists, start nothing.
- The worker pauses for games and for the kill switch in `A:\dev\ai-killswitch`. A paused job is not a failed job.
- The worker commits as Joel Citron on a `local-coder/<branch>` branch in a worktree and never pushes.
