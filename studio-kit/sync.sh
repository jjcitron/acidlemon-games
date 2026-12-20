#!/bin/sh
# Synchronise the publisher's shared studio kit into Acidlemon repositories.
#
# --check is read-only.  --install only writes the explicitly requested local
# worktree.  --apply is the PR-opening mode and is deliberately guarded by
# --yes because it creates commits, pushes a branch, and opens a pull request.

set -u

SCRIPT_DIR=$(CDPATH= cd "$(dirname "$0")" 2>/dev/null && pwd) || exit 1
KIT_DIR=$SCRIPT_DIR
REPOS_FILE=$KIT_DIR/repos.txt
AGENTS_TEMPLATE=$KIT_DIR/templates/AGENTS.md
DOCS_TEMPLATE_DIR=$KIT_DIR/templates/docs/agent
HOOKS_DIR=$KIT_DIR/githooks
CHANGELOG_TEMPLATE=$KIT_DIR/templates/CHANGELOG.md
DEFAULT_ROOT=/workspace/handover-20261130/wt

usage() {
    cat >&2 <<'EOF'
usage:
  sync.sh --check [--ref REF] [--root CLONE-ROOT]
  sync.sh --install WORKTREE
  sync.sh --apply REPO|all --yes [--root CLONE-ROOT]
EOF
}

die() {
    printf 'studio-kit sync: %s\n' "$*" >&2
    exit 2
}

[ -f "$REPOS_FILE" ] || die "missing repository list: $REPOS_FILE"
[ -f "$AGENTS_TEMPLATE" ] || die "missing template: $AGENTS_TEMPLATE"

mode=
target=
ref=HEAD
root=$DEFAULT_ROOT
yes=0

while [ "$#" -gt 0 ]; do
    case $1 in
        --check)
            [ -z "$mode" ] || die "choose one mode"
            mode=check
            ;;
        --install)
            [ -z "$mode" ] || die "choose one mode"
            mode=install
            shift
            [ "$#" -gt 0 ] || die "--install needs a worktree path"
            target=$1
            ;;
        --apply)
            [ -z "$mode" ] || die "choose one mode"
            mode=apply
            shift
            [ "$#" -gt 0 ] || die "--apply needs a repository name or all"
            target=$1
            ;;
        --yes)
            yes=1
            ;;
        --ref)
            shift
            [ "$#" -gt 0 ] || die "--ref needs a ref"
            ref=$1
            ;;
        --root)
            shift
            [ "$#" -gt 0 ] || die "--root needs a directory"
            root=$1
            ;;
        -h|--help)
            usage >&2
            exit 0
            ;;
        *)
            die "unknown argument: $1"
            ;;
    esac
    shift
done

[ -n "$mode" ] || { usage; exit 2; }

case $mode in
    install)
        [ "$yes" -eq 0 ] || die "--yes is only valid with --apply"
        ;;
    check)
        [ "$yes" -eq 0 ] || die "--yes is only valid with --apply"
        ;;
    apply)
        [ "$yes" -eq 1 ] || die "--apply is guarded; pass --yes to create a branch, commit, push, and PR"
        ;;
esac

tmpdir=
cleanup() {
    if [ -n "$tmpdir" ] && [ -d "$tmpdir" ]; then
        rm -rf "$tmpdir"
    fi
}
trap cleanup EXIT HUP INT TERM

make_tmpdir() {
    [ -n "$tmpdir" ] || tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/studio-kit-sync.XXXXXX") || die "cannot create temporary directory"
}

managed_block() {
    # Print one complete managed block, including its marker lines.
    file=$1
    grep -q '^<!-- studio-kit:begin' "$file" || return 1
    grep -q '^<!-- studio-kit:end -->' "$file" || return 1
    awk '
        /^<!-- studio-kit:begin/ { inside=1 }
        inside { print }
        /^<!-- studio-kit:end -->/ { exit }
    ' "$file"
}

pointer_line() {
    sed -n '1p' "$KIT_DIR/templates/CLAUDE.md"
}

copy_if_different() {
    source=$1
    destination=$2
    if [ -e "$destination" ] && cmp -s "$source" "$destination"; then
        return 0
    fi
    mkdir -p "$(dirname "$destination")" || return 1
    cp "$source" "$destination" || return 1
}

install_agents() {
    repo=$1
    make_tmpdir
    expected=$tmpdir/expected-agents
    managed_block "$AGENTS_TEMPLATE" > "$expected" || die "AGENTS.md template has no complete managed block"

    destination=$repo/AGENTS.md
    if [ ! -e "$destination" ]; then
        copy_if_different "$AGENTS_TEMPLATE" "$destination" || die "cannot create $destination"
        return 0
    fi

    current=$tmpdir/current-agents
    managed_block "$destination" > "$current" 2>/dev/null
    current_status=$?
    if [ "$current_status" -eq 0 ]; then
        before=$tmpdir/agents-before
        after=$tmpdir/agents-after
        candidate=$tmpdir/agents-candidate
        awk '/^<!-- studio-kit:begin/ { exit } { print }' "$destination" > "$before"
        awk '
            /^<!-- studio-kit:end -->/ { seen=1; next }
            seen { print }
        ' "$destination" > "$after"
        cat "$before" "$expected" "$after" > "$candidate" || die "cannot prepare AGENTS.md"
    else
        # A begin marker without an end marker is ambiguous: do not risk
        # replacing game-specific instructions.
        if grep -q '^<!-- studio-kit:begin' "$destination"; then
            grep -q '^<!-- studio-kit:end -->' "$destination" || die "AGENTS.md has an unterminated studio-kit block"
        fi
        before=$tmpdir/agents-before
        after=$tmpdir/agents-after
        candidate=$tmpdir/agents-candidate
        heading_found=0
        : > "$before"
        : > "$after"
        while IFS= read -r line || [ -n "$line" ]; do
            if [ "$heading_found" -eq 0 ] && printf '%s\n' "$line" | grep -q '^# '; then
                printf '%s\n' "$line" >> "$before"
                heading_found=1
            elif [ "$heading_found" -eq 0 ]; then
                printf '%s\n' "$line" >> "$before"
            else
                printf '%s\n' "$line" >> "$after"
            fi
        done < "$destination"
        if [ "$heading_found" -eq 1 ]; then
            cat "$before" "$expected" "$after" > "$candidate" || die "cannot prepare AGENTS.md"
        else
            cat "$expected" "$destination" > "$candidate" || die "cannot prepare AGENTS.md"
        fi
    fi
    if ! cmp -s "$candidate" "$destination"; then
        cp "$candidate" "$destination" || die "cannot update $destination"
    fi
}

install_pointers() {
    repo=$1
    line=$(pointer_line)
    [ -n "$line" ] || die "CLAUDE.md template is empty"
    for name in CLAUDE.md GROK.md GEMINI.md; do
        destination=$repo/$name
        if [ ! -e "$destination" ]; then
            # Prefer the per-file template when present, but all three kit
            # pointers intentionally have the same first line.
            source=$KIT_DIR/templates/$name
            [ -f "$source" ] || source=$KIT_DIR/templates/CLAUDE.md
            copy_if_different "$source" "$destination" || die "cannot create $destination"
            continue
        fi
        first=$(sed -n '1p' "$destination")
        [ "$first" = "$line" ] && continue
        make_tmpdir
        candidate=$tmpdir/pointer-$(printf '%s' "$name" | tr '/ ' '__')
        { printf '%s\n' "$line"; cat "$destination"; } > "$candidate" || die "cannot prepare $destination"
        if ! cmp -s "$candidate" "$destination"; then
            cp "$candidate" "$destination" || die "cannot update $destination"
        fi
    done
}

install_docs() {
    repo=$1
    if [ -d "$DOCS_TEMPLATE_DIR" ]; then
        find "$DOCS_TEMPLATE_DIR" -type f -print | while IFS= read -r source; do
            relative=${source#"$DOCS_TEMPLATE_DIR/"}
            destination=$repo/docs/agent/$relative
            if [ ! -e "$destination" ]; then
                mkdir -p "$(dirname "$destination")" || exit 1
                cp "$source" "$destination" || exit 1
            fi
        done || die "cannot install docs/agent templates"
    fi
    mkdir -p "$repo/docs/agent/history" || die "cannot create docs/agent/history"
    if [ ! -e "$repo/docs/agent/history/.gitkeep" ]; then
        : > "$repo/docs/agent/history/.gitkeep" || die "cannot create history/.gitkeep"
    fi
}

install_changelog() {
    repo=$1
    [ -e "$repo/CHANGELOG.md" ] && return 0
    if [ -f "$CHANGELOG_TEMPLATE" ]; then
        copy_if_different "$CHANGELOG_TEMPLATE" "$repo/CHANGELOG.md" || die "cannot create CHANGELOG.md"
    else
        printf '# Changelog\n\n' > "$repo/CHANGELOG.md" || die "cannot create CHANGELOG.md"
    fi
}

install_hooks() {
    repo=$1
    [ -d "$HOOKS_DIR" ] || die "missing kit hooks directory: $HOOKS_DIR"
    mkdir -p "$repo/.githooks" || die "cannot create $repo/.githooks"
    find "$HOOKS_DIR" -type f -print | while IFS= read -r source; do
        relative=${source#"$HOOKS_DIR/"}
        destination=$repo/.githooks/$relative
        if [ ! -e "$destination" ] || ! cmp -s "$source" "$destination"; then
            mkdir -p "$(dirname "$destination")" || exit 1
            cp "$source" "$destination" || exit 1
        fi
        chmod +x "$destination" || exit 1
    done || die "cannot install .githooks"
}

install_local() {
    repo=$1
    [ -d "$repo" ] || die "worktree is not a directory: $repo"
    install_agents "$repo"
    install_pointers "$repo"
    install_docs "$repo"
    install_changelog "$repo"
    install_hooks "$repo"
}

repo_entries() {
    # Keep parsing deliberately small: the kit registry is a two-column file.
    while IFS=' ' read -r name base extra; do
        [ -n "${name:-}" ] || continue
        case $name in \#*) continue ;; esac
        [ -n "${base:-}" ] || continue
        printf '%s %s\n' "$name" "$base"
    done < "$REPOS_FILE"
}

read_repo_file() {
    repo_name=$1
    path=$2
    destination=$3
    clone=$root/$repo_name
    if [ -d "$clone" ] && git -C "$clone" rev-parse --git-dir >/dev/null 2>&1; then
        git -C "$clone" show "$ref:$path" > "$destination" 2>/dev/null
        return $?
    fi
    # A missing local clone is the only case in which --check may use the
    # network.  gh api is read-only and returns the GitHub content endpoint's
    # base64 payload.
    command -v gh >/dev/null 2>&1 || return 1
    encoded=$(gh api "repos/jjcitron/$repo_name/contents/$path?ref=$ref" --jq '.content' 2>/dev/null) || return 1
    printf '%s' "$encoded" | tr -d '\r\n' | base64 -d > "$destination" 2>/dev/null || return 1
    return 0
}

check_repo() {
    repo_name=$1
    make_tmpdir
    repo_tmp=$tmpdir/check-$repo_name
    mkdir -p "$repo_tmp" || return 1

    expected_agents=$repo_tmp/expected-agents
    actual_agents=$repo_tmp/actual-agents
    managed_block "$AGENTS_TEMPLATE" > "$expected_agents" || die "AGENTS.md template has no complete managed block"
    if ! read_repo_file "$repo_name" AGENTS.md "$actual_agents"; then
        printf '%s: not installed\n' "$repo_name"
        return 3
    fi
    actual_block=$repo_tmp/actual-block
    if ! managed_block "$actual_agents" > "$actual_block" 2>/dev/null; then
        printf '%s: not installed\n' "$repo_name"
        return 3
    fi

    drift=
    if ! cmp -s "$expected_agents" "$actual_block"; then
        drift="AGENTS.md"
    fi

    # Hooks are content-managed.  The docs are presence-managed: their
    # game-specific lines may differ between titles and are not overwritten.
    if [ -d "$HOOKS_DIR" ]; then
        while IFS= read -r source; do
            relative=${source#"$HOOKS_DIR/"}
            actual=$repo_tmp/actual-$(printf '%s' "$relative" | tr '/ ' '__')
            if ! read_repo_file "$repo_name" ".githooks/$relative" "$actual" || ! cmp -s "$source" "$actual"; then
                [ -n "$drift" ] && drift="$drift,"
                drift="${drift}.githooks/$relative"
            fi
        done <<EOF
$(find "$HOOKS_DIR" -type f -print)
EOF
    fi

    required_docs='docs/agent/STATUS.md
docs/agent/DECISIONS.md
docs/agent/LESSONS.md
docs/agent/IDEAS.md
docs/agent/routines/finish-a-change.md'
    while IFS= read -r path; do
        [ -n "$path" ] || continue
        [ -f "$DOCS_TEMPLATE_DIR/${path#docs/agent/}" ] || continue
        actual=$repo_tmp/actual-$(printf '%s' "$path" | tr '/ ' '__')
        if ! read_repo_file "$repo_name" "$path" "$actual"; then
            [ -n "$drift" ] && drift="$drift,"
            drift="${drift}$path"
        fi
    done <<EOF
$required_docs
EOF

    if [ -n "$drift" ]; then
        printf '%s: drift (%s)\n' "$repo_name" "$drift"
        return 1
    fi
    printf '%s: in-sync\n' "$repo_name"
    return 0
}

check_all() {
    make_tmpdir
    in_sync=0
    drift_count=0
    not_installed=0
    total=0
    while IFS=' ' read -r repo_name base; do
        [ -n "$repo_name" ] || continue
        total=$((total + 1))
        check_repo "$repo_name"
        status=$?
        case $status in
            0) in_sync=$((in_sync + 1)) ;;
            3) not_installed=$((not_installed + 1)) ;;
            *) drift_count=$((drift_count + 1)) ;;
        esac
    done <<EOF
$(repo_entries)
EOF
    printf 'summary: %s repos; in-sync=%s drift=%s not-installed=%s\n' "$total" "$in_sync" "$drift_count" "$not_installed"
    [ "$drift_count" -eq 0 ] && [ "$not_installed" -eq 0 ]
}

git_clean() {
    [ -z "$(git -C "$1" status --porcelain --untracked-files=all 2>/dev/null)" ]
}

apply_repo_files() {
    repo=$1
    install_agents "$repo"
    install_docs "$repo"
    install_hooks "$repo"
}

apply_one() {
    repo_name=$1
    base=$2
    repo=$root/$repo_name
    [ -d "$repo" ] || { printf '%s: missing local clone (%s)\n' "$repo_name" "$repo" >&2; return 1; }
    git -C "$repo" rev-parse --git-dir >/dev/null 2>&1 || { printf '%s: not a git clone\n' "$repo_name" >&2; return 1; }
    git_clean "$repo" || { printf '%s: worktree is not clean\n' "$repo_name" >&2; return 1; }

    branch=chore/studio-kit-sync-$(date '+%Y-%m-%d')
    case $branch in main|master|prod|*/main|*/master|*/prod) printf '%s: refusing unsafe branch\n' "$repo_name" >&2; return 1 ;; esac
    if git -C "$repo" show-ref --verify --quiet "refs/heads/$branch"; then
        git -C "$repo" switch "$branch" || return 1
    else
        git -C "$repo" fetch origin "$base" || return 1
        git -C "$repo" switch -c "$branch" "origin/$base" || git -C "$repo" switch -c "$branch" "$base" || return 1
    fi

    apply_repo_files "$repo"
    changes=$(git -C "$repo" status --porcelain --untracked-files=all)
    if [ -z "$changes" ]; then
        printf '%s: no changes; no PR\n' "$repo_name"
        return 0
    fi

    # The clean check above means every changed path came from this sync.  We
    # still stage each path by name, never with add -A or add ., and never
    # remove a pre-existing file.
    printf '%s\n' "$changes" | while IFS= read -r line; do
        path=${line#?? }
        [ -n "$path" ] || continue
        git -C "$repo" add -- "$path" || exit 1
    done || return 1
    GIT_AUTHOR_NAME='Joel Citron' \
    GIT_AUTHOR_EMAIL='jcitron@aimediagroup.com' \
    GIT_COMMITTER_NAME='Joel Citron' \
    GIT_COMMITTER_EMAIL='jcitron@aimediagroup.com' \
        git -C "$repo" commit -m 'chore: sync studio kit' || return 1
    git -C "$repo" push -u origin "$branch" || return 1
    command -v gh >/dev/null 2>&1 || { printf '%s: gh is required to open the PR\n' "$repo_name" >&2; return 1; }
    gh pr create --repo "jjcitron/$repo_name" --base "$base" --head "$branch" \
        --title 'chore: sync studio kit' \
        --body 'Sync the shared Acidlemon studio kit managed by acidlemon-games.'
}

apply_all() {
    failures=0
    found=0
    while IFS=' ' read -r repo_name base; do
        [ -n "$repo_name" ] || continue
        found=1
        apply_one "$repo_name" "$base" || failures=$((failures + 1))
    done <<EOF
$(repo_entries)
EOF
    [ "$found" -eq 1 ] || die "repository list is empty"
    [ "$failures" -eq 0 ]
}

case $mode in
    install)
        install_local "$target"
        ;;
    check)
        check_all
        ;;
    apply)
        if [ "$target" = all ]; then
            apply_all
        else
            base=
            while IFS=' ' read -r repo_name repo_base; do
                if [ "$repo_name" = "$target" ]; then
                    base=$repo_base
                    break
                fi
            done <<EOF
$(repo_entries)
EOF
            [ -n "$base" ] || die "unknown repository: $target"
            apply_one "$target" "$base"
        fi
        ;;
esac
