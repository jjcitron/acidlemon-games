# studio-kit sync: spec for the Codex job (not code)
- Input: list of repos from studio-kit/SHARED-REGISTRY.md (or studio-kit/repos.txt).
- `sync --check`: read-only; for each repo print one line: in-sync / drift (files) / not installed.
- `sync --apply <repo|all>`: on branch chore/studio-kit-sync-<date>, replace only text between studio-kit:begin/end markers and the .githooks/ folder; create missing docs/agent/* files from templates (never overwrite existing ones); open a PR into integration/approved. Joel's git identity. No push to main, no force-push.
- Idempotent: a second run with no kit change opens nothing.
- Runs as one Dev Bot packet when the kit changes; Monday slate runs only --check.
