# 3D asset pipeline: Effigy on the gaming PC (Joel, 2026-12-12)

Read this before you make, generate or source any new 3D model, character, rig or animation for an Acidlemon game.

## Order of choice

1. **Registered asset.** Look in `studio-kit/SHARED-REGISTRY.md` first. A registered model, rig, animation or VFX is used as it is (reuse rule). Never regenerate, re-create or restyle it.
2. **Effigy.** Anything not registered is made with Effigy on the gaming PC. This is now the default for characters, creatures and props: Joel judged its first four characters better than earlier hand-built and TRELLIS-sprint work.
3. **Anything else** (hand modelling in Blender, other generators, downloaded packs) only when Effigy cannot make it, and with the licence read per file.

Do not use the old TRELLIS install at `A:\dev\ai\trellis2` (StableProjectorz) for anything that ships. It includes NVIDIA code under a non-commercial licence.

## What Effigy is

Effigy (MIT, https://github.com/SifuInTheShell/Effigy) runs locally at `A:\dev\Effigy`. Its web UI and API are at http://127.0.0.1:8000 on the gaming PC only. Start, stop and check it with `A:\dev\tools\effigy-ctl.ps1 start|stop|status` (`status` prints JSON with `running` and `busy`). The AI kill switch stops it on pause and restarts it on resume.

It makes game-ready assets from a sentence or a picture through these steps:

1. Concept images (Z-Image-Turbo)
2. Cut-out, then re-pose to an A-pose for rigging
3. Image to 3D, with TRELLIS.2 ("fast") or Pixal3D ("faithful")
4. Clean, then decimate to a triangle budget
5. UV unwrap, then bake PBR maps
6. Auto-rig (52-joint humanoid or eight creature templates), then skin
7. Retarget 178 CC0 animation clips
8. Export (web GLB, Godot, Unity, Unreal)

Every step writes a new version in its library (`A:\dev\Effigy\library\<asset>\NNN_step\`). Nothing is overwritten.

Every component allows commercial use. Each export carries `CREDITS.txt` and `LICENSES.json`.
- Check that `LICENSES.json` says `"restricted": false`.
- Copy the credit lines ("Built with DINOv3", the Mesh2Motion courtesy line) into the game's credits.

## Proven recipe (2026-12-12 trial, 4 characters, 3 to 5 minutes each)

The script `A:\dev\tools\effigy-trial\run_chain.py` drives this over the HTTP API. Copy it and change the asset list, heights and clips.

| Step | Params |
|---|---|
| `brief` | `{"prompt": "realistic illustrated <character>, <2-3 costume details>, real-feeling skin and cloth texture, ink linework and grit", "category": "character"}` (the 2026-12-12 trial used an older "stylised low-poly, flat colours" prompt; the studio art direction replaces it) |
| `concepts` | `{}`, which gives four candidates. Pick the one with the clearest gap between arms and body. |
| `prep` | `{"pick": N}` |
| `canon` | `{}`, which re-poses to an A-pose. Check `gate.json` shows `"pose": "a"`. |
| `prep` | `{}` on the canon version |
| `trellis2` | `{"weights": "fast"}` (TRELLIS.2; see below) |
| `clean` | `{"height_m": 1.8}` (the character's real height) |
| `remesh` | `{"faces": 10000, "topology": "tri", "symmetry": "x"}` |
| `uv`, then `bake` | `{}`, then `{"texture_size": 2048, "normal_map": true}` |
| `project` | `{"region": "head"}` |
| `rig_fit` | `{"template": "mixamo52"}`, then `POST /api/assets/<id>/versions/<v>/fit-check`. All joints must be inside the mesh. |
| `rig_skin` | `{"engine": "auto"}`. Read `qa.json`: every item should pass; a warning needs a look at the animation frames. |
| `anim` | `{"clips": ["Idle_A", "Walk", "Jog", ...]}` (names from `GET /api/clips`) |
| `export` | `{"profile": "web"}`, which writes a meshopt-compressed GLB of about 0.4 to 0.7 MB. Three.js needs `MeshoptDecoder`. |

Generator: the same four characters were run through both generators, and both made usable, rigged characters.
- **TRELLIS.2 (`"weights": "fast"`), the default and Joel's preference.** Cleaner, chunkier shapes with fewer skinning warnings (fit scores 71–79). Colours drift: magenta came out red, and the cyan visor glow was lost.
- **Pixal3D (`"weights": "faithful"`).** Keeps the concept's colours and proportions better (the Ronin's magenta trim, the Courier's visor glow, slimmer builds). Its surfaces are lumpier, and it scored a little lower on rig fit (64–78), with one skin warning each on two characters.

Use Pixal3D when matching the concept's colours matters more than clean shapes. Each generation takes about a minute, so when in doubt branch both from the same `prep` version and show Joel both.

## Checks before an asset goes into a game

- Look at it. `GET /api/assets/<id>/versions/<v>/look` gives four views. With `?clip=<name>` it gives four frames of that clip. Send Joel the sheet; he judges looks.
- Watch for what the A-pose step drops. Held weapons and belts can disappear (the trial Ronin lost its katana). Put a weapon back as a rigid part on the hand bone (`rig_skin` `{"rigid": {"Sword": "RightHand"}}` after `parts`), not by re-generating.
- Studio rules still apply:
  - The A-pose is only the rigging pose. No character stands in an A or T pose in the game.
  - Prompt for the studio art direction: realistic illustration, real-feeling skin and texture, ink and grit. Not plastic, not Pixar, not photorealism.
  - No tints or recolours of the result. A wrong colour means a new concept, not a tint.
- New assets go through the Art Gate. They are added to `SHARED-REGISTRY.md` before a second game uses them.

## Limits

- **Gaming PC only, one GPU job at a time.** Effigy and the local coder both need most of the 16 GB GPU.
  - Before starting Effigy work, check that `A:\dev\local-coder\queue\` is empty and `llama-server` is not running.
  - Before queuing a local-coder job, follow the Effigy section of `LOCAL-CODER.md`: stop an idle Effigy with `effigy-ctl.ps1 stop`, never a busy one.
  - Do not queue a local-coder job while Effigy is generating.
- **Never AiMG.** AiMG work never goes on the gaming PC.
- **Agents on another machine** (laptop, box) cannot reach 127.0.0.1:8000. They ask Joel or a gaming-PC session to run the asset job.
- **Models** (88 GB) are in `A:\dev\Effigy\models`.
- **Not installed:** text-to-motion (Kimodo) needs CMake and a C++ compiler on the PC. Use the CC0 clips.
