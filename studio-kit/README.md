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

The managed block also carries Joel's coder order, daily cap, subagent and Claude account rules (2026-12-13).
