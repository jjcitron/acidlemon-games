#!/bin/sh
set -eu

hooks=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/pre-commit-test.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
export GIT_AUTHOR_NAME='Joel Citron' GIT_AUTHOR_EMAIL='jcitron@aimediagroup.com'
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"

example=shared/.env.example

start() {
    mkdir "$scratch/$1"
    cd "$scratch/$1"
    git init --quiet --initial-branch=target
    git -c commit.gpgsign=false commit --quiet --allow-empty -m 'Initial fixture'
    git config commit.gpgsign false
    mkdir shared
}

merge_example() {
    # Seed synthetic history before installing the hook under test.
    git switch --quiet -c incoming
    printf '%s\n' "$1" >"$example"
    git add -- "$example"
    git commit --quiet -m 'Incoming example'
    git switch --quiet target
    git commit --quiet --allow-empty -m 'Target fixture'
    git config core.hooksPath "$hooks"
    git merge --quiet --no-ff --no-commit incoming
}

reject() {
    label=$1 expected=$2
    shift 2
    if output=$("$@" 2>&1) || ! printf '%s\n' "$output" | grep -Fq -- "$expected"; then
        printf 'FAIL: %s\n' "$label" >&2
        exit 1
    fi
    printf 'PASS: %s\n' "$label"
}

start inherited-placeholder
merge_example "$(printf '%s\r\n' '# Configuration example' 'EMPTY=' 'KEY=changeme' \
    'TOKEN="your-api-token-here"' 'PASSWORD=<PASSWORD>' 'NAME=example' 'SECRET=xxx')"
test "$(git rev-parse ":$example")" = "$(git rev-parse "MERGE_HEAD:$example")"
printf '%s\n' 'TOKEN=ghp_unstaged_fixture_only' >"$example"
git commit -m 'Inherit placeholders' >"$scratch/merge.log" 2>&1
grep -Fx 'studio-kit hooks: PASS' "$scratch/merge.log"
test "$(git rev-parse HEAD^2)" = "$(git rev-parse incoming)"
test "$(git rev-parse "HEAD:$example")" = "$(git rev-parse "HEAD^2:$example")"
printf '%s\n' 'PASS: inherited placeholder example in a two-parent commit'

reject_inherited() {
    start "inherited-$1"
    merge_example "TOKEN=$2"
    reject "inherited synthetic $1 rejected" '.env' git commit -m 'Inherit token'
}

reject_inherited github-token ghp_synthetic_fixture_only
reject_inherited wrapped-api-key '<sk-syntheticfixture>'
reject_inherited wrapped-access-key '<AKIAFAKEFIXTUREONLY>'
reject_inherited jwt 'eyJfixture.eyJfixture.signature'
reject_inherited opaque-token 'Q4k9GjPxH0sLtU2w8Rvm'

start head-parent
printf '%s\n' 'TOKEN=changeme' >"$example"
git add -- "$example"
git commit --quiet -m 'Existing example fixture'
git config core.hooksPath "$hooks"
git update-index --chmod=+x -- "$example"
git commit --quiet -m 'Change example mode only'
test "$(git rev-parse "HEAD:$example")" = "$(git rev-parse "HEAD^:$example")"
printf '%s\n' 'PASS: staged example with the same HEAD blob'

start modified-example
merge_example 'TOKEN=changeme'
printf '%s\n' 'TOKEN=<sk-syntheticfixture>' >"$example"
git add -- "$example"
reject 'modified synthetic token rejected' '.env' git commit -m 'Modify example'
printf '%s\n' 'TOKEN=example' >"$example"
git add -- "$example"
reject 'modified placeholder differs from both parents' '.env' git commit -m 'Modify placeholder'

start new-files
git config core.hooksPath "$hooks"
for path in .env .env.local shared/.env.production "$example"; do
    printf '%s\n' 'TOKEN=changeme' >"$path"
    git add -f -- "$path"
    reject "new $path rejected" '.env' git commit -m 'Add fixture'
    git rm --quiet --cached -- "$path"
done

printf 'fixture\n' >README.md
git add -- README.md
reject 'wrong author rejected' 'author must be Joel Citron' \
    git commit --author='Fixture <fixture@example.com>' -m 'Wrong author'
reject 'wrong committer rejected' 'committer must be Joel Citron' \
    env GIT_COMMITTER_NAME=Fixture git commit -m 'Wrong committer'
mkdir node_modules
printf 'fixture\n' >node_modules/fixture.js
git add -f -- node_modules/fixture.js
reject 'node_modules rejected' 'node_modules path is not allowed' git commit -m 'Stage dependency'
git rm --quiet --cached -- node_modules/fixture.js
dd if=/dev/zero of=large.png bs=1024 count=501 2>/dev/null
git add -- large.png
reject 'oversized media rejected' 'exceeds 500 KB' git commit -m 'Stage media'
