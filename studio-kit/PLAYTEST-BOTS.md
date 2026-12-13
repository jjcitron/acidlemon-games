# Playtest bots: reference for Acidlemon games

A reference, not a rule. Use it when a job is about difficulty, balance, softlocks or "does the game actually play". Approved by Joel 2026-12-12 as a pattern to adopt.

Adapted from the playtest-bot reference in majidmanzarpour/threejs-game-skills (MIT) and from the bots already in Sumi: Climb (`tools/bot-playthrough.mjs`) and GemFight (`npm run bot`).

## Two kinds of bot

1. **Core bot (first choice).** Runs the game's pure rules in node with no browser. Thousands of runs take seconds. Works for any game whose logic is separate from the DOM and Three.js (Climb's `src/core/` is the model).
2. **Input bot.** Drives the real build through Playwright with scripted input. Slow. Use it only to prove that real controls, screens and retry paths work.

A screenshot proves the game renders. Only a bot proves it plays.

## What the game must provide

- All gameplay randomness goes through one seeded RNG. No `Math.random` in rules. Without this, bot numbers are noise.
- Core bot: a rules module with no DOM imports that can start a run from a seed, list or accept legal actions, and report when the run is over.
- Input bot: a `?test=1&seed=N` URL and a small read-only diagnostics object on `window` (frame count, score or objective, player position, complete/fail state).

## What to measure

Core bot, per difficulty, over at least 200 seeds:

- Clear rate with a 95% Wilson interval. Ten seeds cannot tell 40% from 70%.
- For each floor or encounter: runs that reached it, runs that died there, death rate.
- Turns per fight, and hit points left at each boss door.
- Per card or relic: how often picked, and clear rate when picked against when not.

Run at least two bots: one that picks a random legal action and one greedy heuristic.

- A **spike** is a floor whose death rate is at least 15% and at least twice the average of the other floors.
- If the random bot does as well as the greedy bot, the player's choices do not matter there.
- If the greedy bot cannot pass the first threat, the opening is unfair.

Input bot, real-time games:

- Frames advanced for the whole run (a stall is a crash or a frozen loop).
- Distance travelled under held input (near zero means broken input mapping).
- Step of first score (if a scripted sweep never scores, the objective is unreachable or unreadable).
- Softlock windows: frames advanced, input held, no motion and no progress.
- A reckless run that seeks hazards: the fail state must trigger and retry must restore play.
- Two reaction delays (0 ms and 300 ms). If the slow bot survives as long as the fast one, the difficulty is decorative.
- Console and page errors: none for the whole run.

## Headless browser traps

- Playwright's default headless shell renders on the CPU (SwiftShader). Frame-rate numbers from it mean nothing. Pixel and functional checks still hold.
- Run WebGL suites with one worker. Parallel pages fight for the GPU and timed phases flake.
- A desktop GPU number is not a phone number. Motion and performance are judged on a real phone and the TCL tablet.

## Reporting

Give the seed list, the bot used, the table per floor, the spikes, and what was not checked. Changing balance numbers is Joel's call: report the spike, do not tune it away unasked.
