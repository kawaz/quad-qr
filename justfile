# quad-qr justfile
#
# Task runner following the canonical justfile of kawaz/bump-semver: VCS-shaped gates delegate to `bump-semver vcs` subcommands.

set shell := ["bash", "-euo", "pipefail", "-c"]

# default behaviour: alias for `list`
default: list

# show the recipe list
list:
    @just --list --unsorted

# ---------- development ----------

# run the unit tests
test:
    bun test

# type check and lint
check:
    bunx tsc -p .
    bunx oxlint src tests scripts

# generate the version 5 example (four one-letter contents) into DIR and read it with every reader
example dir="tmp.local/example":
    bun src/cli/main.ts generate --version 5 --bottom-right N --top-right E --top-left S --bottom-left W --out {{dir}}
    bun src/cli/main.ts verify {{dir}}

# measure the cover / header / format facts for versions 1-10
probe-cover:
    bun scripts/probe-cover.ts 10

# ---------- gates (used by `just push`; rarely invoked directly) ----------

# working copy is clean
[private]
ensure-clean:
    bump-semver vcs is clean

# fail if the current bookmark / branch is not the default
[private]
check-on-default-branch:
    bump-semver vcs is on-default-branch

# ---------- push ----------

# push the default branch to origin (default branch + clean working copy)
push: check-on-default-branch ensure-clean
    bump-semver vcs push --branch "$(bump-semver vcs get default-branch)" --jj-bookmark-auto-advance
