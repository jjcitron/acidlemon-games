# Visual QA: reference shots and the shot critic

A reference, adopted 2026-12-19 (AG-52, AG-59). Use it for any job that changes how a game looks: lighting, materials, post-processing, backgrounds, characters in scene.

Why: Spiderbench, a browser game built by agents, reached a far higher visual bar than ours. The method behind it was a loop, not a model. It used reference images, a fixed camera shot for each, a numeric critic that compared them, and numbered rounds of fixes. Its code is view-only licensed, so we copy the method, never the code.

## The loop

1. **References are Joel's call.** Each game keeps 3 to 5 target images in `refs/`, each with a source or licence line in `refs/SOURCES.md`.
2. **Shots in the game.** Use `installShotHooks` from `@acidlemon/shot-critic` (acidlemon-kit). Add one named shot per reference, reached with `?shot=<name>`, fully deterministic through the seeded RNG.
3. **Builder rounds.** Run `shot-capture` into `shots/round-NN`, then run `shot-critic --round NN`. Fix the biggest failures first. Tag commits with the round ("lighting r3: ..."). Stop when a round improves nothing, and report.
4. **Animation.** Use `shot-capture --reel N` and look at the contact sheet for foot slide, popping, and anticipation, impact and recovery.
5. **Verifier.** A different model, in fresh context, reruns capture and critic and reads the report beside the images.
6. **Joel judges looks.** A green critic means the render is close to the target in numbers. It does not mean the render is good. Send him the captures beside the references.

Full commands and metric bands are in `acidlemon-kit/packages/shot-critic/README.md`. Keep committed captures under 500 KB each.
