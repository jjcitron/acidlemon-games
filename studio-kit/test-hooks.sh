#!/bin/sh

# Exercise the shared hooks in isolated repositories.  The test intentionally
# uses only git and standard coreutils so it can run in every game checkout.

script_dir=$(CDPATH= cd "$(dirname "$0")" 2>/dev/null && pwd) || exit 1
hook_dir=$script_dir/githooks

for hook in pre-commit commit-msg pre-push; do
    if [ ! -x "$hook_dir/$hook" ]; then
        printf '%s\n' "studio-kit hooks: FAIL missing executable $hook"
        exit 1
    fi
done

test_root=$(mktemp -d "${TMPDIR:-/tmp}/studio-kit-hooks.XXXXXX") || exit 1
trap 'rm -rf "$test_root"' 0 1 2 3 15

passed=0
failed=0

pass_case() {
    passed=$((passed + 1))
    printf 'PASS: %s\n' "$1"
}

fail_case() {
    failed=$((failed + 1))
    printf 'FAIL: %s\n' "$1"
}

init_repo() {
    repo=$1
    mkdir -p "$repo" || return 1
    git -C "$repo" init -q || return 1
    git -C "$repo" config user.name 'Joel Citron' || return 1
    git -C "$repo" config user.email 'jcitron@aimediagroup.com' || return 1
    git -C "$repo" config core.hooksPath "$hook_dir" || return 1
}

check_failed_commit() {
    label=$1
    expected=$2
    repo=$3
    shift 3

    output=$("$@" 2>&1)
    status=$?
    if [ "$status" -ne 0 ]; then
        case "$output" in
            *"$expected"*) pass_case "$label"; return 0 ;;
        esac
    fi
    fail_case "$label"
    return 1
}

# Wrong author, with a valid committer.
repo=$test_root/wrong-author
if init_repo "$repo"; then
    printf '%s\n' test >"$repo/file.txt"
    git -C "$repo" add file.txt
    check_failed_commit 'wrong author rejected' 'author must be Joel Citron' "$repo" \
        git -C "$repo" commit --author='Not Joel <not-joel@example.com>' -m 'wrong author'
else
    fail_case 'wrong author rejected (setup)'
fi

# Wrong committer, while the author is explicitly Joel.
repo=$test_root/wrong-committer
if init_repo "$repo"; then
    git -C "$repo" config user.name 'Not Joel'
    git -C "$repo" config user.email 'not-joel@example.com'
    printf '%s\n' test >"$repo/file.txt"
    git -C "$repo" add file.txt
    check_failed_commit 'wrong committer rejected' 'committer must be Joel Citron' "$repo" \
        env GIT_AUTHOR_NAME='Joel Citron' GIT_AUTHOR_EMAIL='jcitron@aimediagroup.com' \
        GIT_COMMITTER_NAME='Not Joel' GIT_COMMITTER_EMAIL='not-joel@example.com' \
        git -C "$repo" commit -m 'wrong committer'
else
    fail_case 'wrong committer rejected (setup)'
fi

# A staged image over 500 KiB is rejected based on its index size.
repo=$test_root/large-image
if init_repo "$repo"; then
    dd if=/dev/zero of="$repo/large.png" bs=1024 count=501 >/dev/null 2>&1
    git -C "$repo" add large.png
    check_failed_commit 'large image rejected' 'staged image/video exceeds 500 KB' "$repo" \
        git -C "$repo" commit -m 'large image'
else
    fail_case 'large image rejected (setup)'
fi

# Anything under node_modules is rejected.
repo=$test_root/node-modules
if init_repo "$repo"; then
    mkdir -p "$repo/node_modules/example"
    printf '%s\n' test >"$repo/node_modules/example/index.js"
    git -C "$repo" add node_modules/example/index.js
    check_failed_commit 'node_modules path rejected' 'node_modules path is not allowed' "$repo" \
        git -C "$repo" commit -m 'node modules'
else
    fail_case 'node_modules path rejected (setup)'
fi

# Environment files are rejected, including the exact .env name.
repo=$test_root/env-file
if init_repo "$repo"; then
    printf '%s\n' SECRET=do-not-commit >"$repo/.env"
    git -C "$repo" add .env
    check_failed_commit '.env file rejected' '.env files are not allowed' "$repo" \
        git -C "$repo" commit -m 'environment file'
else
    fail_case '.env file rejected (setup)'
fi

# The advisory commit-msg rule warns for a source/game change but does not block.
repo=$test_root/commit-msg-warning
if init_repo "$repo"; then
    mkdir -p "$repo/src"
    printf '%s\n' 'console.log("game");' >"$repo/src/game.js"
    git -C "$repo" add src/game.js
    output=$(git -C "$repo" commit -m 'game change' 2>&1)
    status=$?
    if [ "$status" -eq 0 ]; then
        case "$output" in
            *'studio-kit hooks: WARN game changes should include CHANGELOG.md or docs/agent/STATUS.md'*) pass_case 'commit-msg warning is advisory' ;;
            *) fail_case 'commit-msg warning is advisory' ;;
        esac
    else
        fail_case 'commit-msg warning is advisory'
    fi
else
    fail_case 'commit-msg warning is advisory (setup)'
fi

# A protected branch is rejected by pre-push.
repo=$test_root/protected-branch
remote=$test_root/protected-branch-remote.git
if init_repo "$repo" && git -C "$repo" branch -M main && \
    printf '%s\n' initial >"$repo/file.txt" && git -C "$repo" add file.txt && \
    git -C "$repo" commit -qm initial && git init -q --bare "$remote" && \
    git -C "$repo" remote add origin "$remote"; then
    output=$(git -C "$repo" push origin main 2>&1)
    status=$?
    if [ "$status" -ne 0 ]; then
        case "$output" in
            *'pushes to protected branch main are not allowed'*) pass_case 'push to main rejected' ;;
            *) fail_case 'push to main rejected' ;;
        esac
    else
        fail_case 'push to main rejected'
    fi
else
    fail_case 'push to main rejected (setup)'
fi

# A force push that is not a fast-forward is rejected, even on an unprotected branch.
repo=$test_root/force-push
remote=$test_root/force-push-remote.git
if init_repo "$repo" && git -C "$repo" branch -M feature && \
    printf '%s\n' initial >"$repo/file.txt" && git -C "$repo" add file.txt && \
    git -C "$repo" commit -qm initial && git init -q --bare "$remote" && \
    git -C "$repo" remote add origin "$remote" && git -C "$repo" push -q origin feature; then
    printf '%s\n' amended >"$repo/file.txt"
    git -C "$repo" add file.txt
    if git -C "$repo" commit --amend --no-edit -q; then
        output=$(git -C "$repo" push --force origin feature 2>&1)
        status=$?
        if [ "$status" -ne 0 ]; then
            case "$output" in
                *'non-fast-forward push rejected'*) pass_case 'force push rejected' ;;
                *) fail_case 'force push rejected' ;;
            esac
        else
            fail_case 'force push rejected'
        fi
    else
        fail_case 'force push rejected (amend)'
    fi
else
    fail_case 'force push rejected (setup)'
fi

# A normal clean commit passes all hooks and emits the exact PASS verdict.
repo=$test_root/clean-commit
if init_repo "$repo"; then
    printf '%s\n' clean >"$repo/README.md"
    git -C "$repo" add README.md
    output=$(git -C "$repo" commit -m 'clean commit' 2>&1)
    status=$?
    if [ "$status" -eq 0 ]; then
        case "$output" in
            *'studio-kit hooks: PASS'*) pass_case 'clean commit passes' ;;
            *) fail_case 'clean commit passes' ;;
        esac
    else
        fail_case 'clean commit passes'
    fi
else
    fail_case 'clean commit passes (setup)'
fi

if [ "$failed" -eq 0 ]; then
    printf '%s\n' 'studio-kit hooks: PASS'
    exit 0
fi

printf '%s\n' "studio-kit hooks: FAIL $failed hook test(s) failed"
exit 1
