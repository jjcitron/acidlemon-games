# Acidlemon studio kit

This folder is the publisher-owned source for the shared agent handover layout and Git hooks used by Acidlemon repositories. Only Joel makes rules; proposed ideas belong in `docs/agent/IDEAS.md` until he decides.

Check all registered repositories without changing them:

```sh
studio-kit/sync.sh --check
studio-kit/sync.sh --check --ref integration/approved --root /path/to/clones
```

Install or refresh the layout in one checked-out repository (local files only):

```sh
studio-kit/sync.sh --install /path/to/worktree
```

Prepare and open synchronization PRs only after explicit approval:

```sh
studio-kit/sync.sh --apply <repo|all> --yes
```

Enable the installed hooks in each clone:

```sh
git config core.hooksPath .githooks
```

`--install` preserves game-specific text and existing agent records. `--apply` never targets `main`, `master`, or `prod`.

Reference docs: `ASSET-PIPELINE.md` (Effigy), `PLAYTEST-BOTS.md` (does it play), `VISUAL-QA.md` (does it look like the target), `LOCAL-CODER.md`, `SHARED-REGISTRY.md`.
