# Shared git hooks: spec for the Codex job (not code)
Location: acidlemon-games/studio-kit/githooks/, synced into each repo's .githooks/; enabled with `git config core.hooksPath .githooks`.
Works for any CLI (Codex, Grok, agy, Claude) because it is plain git.
- pre-commit: fail if author or committer is not "Joel Citron <jcitron@aimediagroup.com>"; fail on staged files over 500 KB with image/video extensions; fail on anything under node_modules/; fail on .env files.
- commit-msg: if src/ or game files changed and neither CHANGELOG.md nor docs/agent/STATUS.md is staged, print a warning (warn only, not block, for the first two weeks; then block if Joel agrees).
- pre-push: fail on pushes to main, master or prod; fail on non-fast-forward (force) pushes.
- Every hook prints one final verdict line ("studio-kit hooks: PASS" or the reason).
Acceptance: a test script in the kit proves each rule fires and each passes on a clean commit; re-running sync with no kit change makes no diff.
