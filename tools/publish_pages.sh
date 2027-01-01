#!/bin/bash
# Commit a built site (tools/build_pages.sh, or the level editor from
# tools/build_editor.sh) to the gh-pages branch. Does not push.
#
#   tools/publish_pages.sh SITE_DIR [WORKTREE_DIR]   (default: build/gh-pages)
#   FSA_PAGES_PATH=deluxe tools/publish_pages.sh ... (only that folder of the site)
#   FSA_PAGES_PATH=editor tools/publish_pages.sh ... (the level editor)
#   git -C build/gh-pages push origin gh-pages        (then, to publish)
#
# Creates the gh-pages branch (an orphan: no source history in it) and a git
# worktree for it on first use, replaces its whole content with SITE_DIR and
# commits when something changed. The branch holds only the site.
#
# With FSA_PAGES_PATH=NAME the site goes to the folder NAME of the branch
# (https://USER.github.io/REPO/NAME/) and everything else there is left alone.
# Without it the root is replaced and the folders published that way are kept.
# The folders share the root's origin, so also its saves, settings and disc.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SITE=$(cd "${1:?usage: tools/publish_pages.sh SITE_DIR [WORKTREE_DIR]}" && pwd)
WT=${2:-$ROOT/build/gh-pages}
SUB=${FSA_PAGES_PATH:-}
BRANCH=gh-pages

if [ -e "$SITE/editor.js" ]; then
  BUILDER=tools/build_editor.sh NEEDS="index.html editor.js definitions.json _framework/dotnet.js"
  [ "$SUB" = editor ] || { echo "the level editor goes to its own folder: FSA_PAGES_PATH=editor" >&2; exit 1; }
else
  BUILDER=tools/build_pages.sh NEEDS="index.html fsa.js fsa.wasm .nojekyll"
  [ "$SUB" != editor ] || { echo "$SITE is not the level editor" >&2; exit 1; }
fi
for f in $NEEDS; do
  [ -e "$SITE/$f" ] || { echo "$SITE has no $f: not a site from $BUILDER" >&2; exit 1; }
done
[[ "$SUB" =~ ^([A-Za-z0-9_-]+)?$ ]] || { echo "FSA_PAGES_PATH: one folder name (letters, digits, - and _), not '$SUB'" >&2; exit 1; }
[ ! -e "$SITE/fsa.map" ] || { echo "$SITE has fsa.map: rebuild it with tools/build_pages.sh" >&2; exit 1; }

if [ ! -e "$WT/.git" ]; then
  if git -C "$ROOT" show-ref --verify --quiet "refs/heads/$BRANCH"; then
    git -C "$ROOT" worktree add "$WT" "$BRANCH"
  elif git -C "$ROOT" show-ref --verify --quiet "refs/remotes/origin/$BRANCH"; then
    git -C "$ROOT" worktree add -b "$BRANCH" "$WT" "origin/$BRANCH"
  else
    git -C "$ROOT" worktree add --orphan -b "$BRANCH" "$WT"
  fi
fi
[ "$(git -C "$WT" symbolic-ref --short HEAD)" = "$BRANCH" ] || { echo "$WT is not on $BRANCH" >&2; exit 1; }

if [ -n "$SUB" ]; then
  # Replace that folder only.
  rm -rf "${WT:?}/$SUB"
  mkdir "$WT/$SUB"
  cp -a "$SITE/." "$WT/$SUB/"
else
  # Replace everything but .git and the folders that are sites of their own.
  for e in "$WT"/* "$WT"/.[!.]*; do
    [ -e "$e" ] || continue
    [ "$(basename "$e")" != .git ] || continue
    [ ! -f "$e/fsa.wasm" ] && [ ! -f "$e/editor.js" ] || continue
    rm -rf "$e"
  done
  cp -a "$SITE/." "$WT/"
fi
git -C "$WT" add -A
if git -C "$WT" diff --cached --quiet; then
  echo "gh-pages: no change"
  exit 0
fi
SRC=$(git -C "$ROOT" rev-parse --short HEAD)
git -C "$WT" commit -q -m "${SUB:+$SUB/: }Site built from $SRC ($BUILDER)" ${FSA_COMMIT_TRAILER:+-m "$FSA_COMMIT_TRAILER"}
git -C "$WT" log --oneline -1
echo "committed to $BRANCH in $WT (not pushed): git -C $WT push origin $BRANCH"
