#!/bin/bash
# Build the level editor (editor/) into a static folder for the site.
#
#   tools/build_editor.sh SITE_DIR [BUILD_DIR]      (BUILD_DIR default: build/editor)
#   FSA_CHECK_DISC=path/to/G4SE01.iso tools/build_editor.sh ...  (also prove no game data)
#
# Needs the .NET 10 SDK (DOTNET_ROOT, or ../fsadecomp/tools/dotnet; install it
# with https://dot.net/v1/dotnet-install.sh --channel 10.0 --install-dir DIR).
# Fetches Venomalia's EFSAdvent repository at the commit below and compiles the
# two libraries in it that are published under MIT, FSALib and
# FSALib.Rendering (with editor/fsalib.patch, for speed). Nothing else of that repository is used: the Windows
# editor itself has no licence, and its data folder holds game files.
# Publish with: FSA_PAGES_PATH=editor tools/publish_pages.sh SITE_DIR
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SITE=${1:?usage: tools/build_editor.sh SITE_DIR [BUILD_DIR]}
BUILD=${2:-$ROOT/build/editor}
LIB_REPO=https://github.com/Venomalia/EFSAdvent.git
LIB_COMMIT=c9455919a510711d2dd1f119b3d326e2ba215525

export DOTNET_ROOT=${DOTNET_ROOT:-$ROOT/../fsadecomp/tools/dotnet}
[ -x "$DOTNET_ROOT/dotnet" ] || { echo ".NET SDK not found: set DOTNET_ROOT" >&2; exit 1; }
DOTNET_ROOT=$(cd "$DOTNET_ROOT" && pwd)
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
export NUGET_PACKAGES=${NUGET_PACKAGES:-$DOTNET_ROOT/nuget} DOTNET_CLI_HOME=${DOTNET_CLI_HOME:-$DOTNET_ROOT/home}

mkdir -p "$BUILD"
BUILD=$(cd "$BUILD" && pwd)
LIB=$BUILD/fsalib

# Only the two library folders, at the pinned commit.
if [ "$(git -C "$LIB" rev-parse HEAD 2>/dev/null)" != "$LIB_COMMIT" ]; then
  rm -rf "$LIB"
  git init -q "$LIB"
  git -C "$LIB" remote add origin "$LIB_REPO"
  git -C "$LIB" sparse-checkout set --no-cone '/FSALib/' '/FSALib.Rendering/'
  git -C "$LIB" fetch -q --depth 1 --filter=blob:none origin "$LIB_COMMIT"
  git -C "$LIB" -c advice.detachedHead=false checkout -q FETCH_HEAD
fi
git -C "$LIB" checkout -q -- .
git -C "$LIB" apply "$ROOT/editor/fsalib.patch"
for p in FSALib FSALib.Rendering; do
  grep -q '<PackageLicenseExpression>MIT</PackageLicenseExpression>' "$LIB/$p/$p.csproj" || { echo "$p: not MIT at $LIB_COMMIT" >&2; exit 1; }
done

# Built from a copy, so that obj/ and bin/ stay out of the source tree.
rm -rf "$BUILD/app/out"
mkdir -p "$BUILD/app"
cp "$ROOT/editor/Editor.csproj" "$ROOT/editor/Api.cs" "$BUILD/app/"
if ! "$DOTNET_ROOT/dotnet" publish "$BUILD/app/Editor.csproj" -c Release -p:FsaLibDir="$LIB" \
    -p:DebugType=none "-p:PathMap=$BUILD/app=/editor%2c$LIB=/fsalib" -o "$BUILD/app/out" > "$BUILD/build.log" 2>&1; then
  grep -E 'error' "$BUILD/build.log" | sort -u | head -20 >&2
  exit 1
fi

rm -rf "$SITE"
mkdir -p "$SITE"
SITE=$(cd "$SITE" && pwd)
cp "$ROOT"/editor/web/* "$ROOT/platform/web/disc_store.js" "$SITE/"
cp -r "$BUILD/app/out/wwwroot/_framework" "$SITE/_framework"
find "$SITE/_framework" \( -name '*.br' -o -name '*.gz' -o -name '*.map' -o -name '*.pdb' \) -delete

# The library's definitions (names, actor fields, tile properties) in one file.
python3 - "$LIB/FSALib/assets" "$SITE/definitions.json" <<'PY'
import json, pathlib, sys
src = pathlib.Path(sys.argv[1])
files = {f.relative_to(src).as_posix(): json.loads(f.read_text("utf-8-sig")) for f in sorted(src.rglob("*.json"))}
assert len(files) > 300, "definitions missing"
pathlib.Path(sys.argv[2]).write_text(json.dumps(files, ensure_ascii=False, separators=(",", ":")), "utf-8")
PY

{
  echo "Third-party software in the level editor"
  echo "========================================"
  cat <<TXT

FSALib and FSALib.Rendering (the stage files, the drawing, and the names and
descriptions in definitions.json), and the AuroraLib libraries under them
(Core, Core.Format, Pixel, Pixel.Formats, Pixel.Formats.Dolphin, Compression,
Compression.Nintendo): Copyright (c) Venomalia. Used under the MIT license.
  https://github.com/Venomalia/EFSAdvent ($LIB_COMMIT)
  https://github.com/Venomalia
FSALib credits Jaytheham for the majority of the original reverse engineering
and the first editor for this game, and @nbouteme for documenting the sprite
format.

The .NET runtime and libraries (_framework): Copyright (c) .NET Foundation and
Contributors. Used under the MIT license.

The MIT license, which applies to each of the above:

TXT
  sed -n '/^Permission is hereby granted/,$p' "$DOTNET_ROOT/LICENSE.txt"
  printf '\n\n---- Notices of the .NET runtime ----\n\n'
  cat "$DOTNET_ROOT/ThirdPartyNotices.txt"
} > "$SITE/THIRD_PARTY_LICENSES.txt"
grep -q 'WITHOUT WARRANTY OF ANY KIND' "$SITE/THIRD_PARTY_LICENSES.txt" || { echo "no MIT text in $DOTNET_ROOT/LICENSE.txt" >&2; exit 1; }

# Relative paths only, no paths of the machine that built it.
if grep -nE '(src|href)="/[^/]|fetch\(.?/[a-z]' "$SITE"/*.html "$SITE"/*.js; then
  echo "absolute path (the site is served under a sub-path)" >&2; exit 1
fi
if grep -rlaF -e "$ROOT" -e "$HOME/" "$SITE"; then
  echo "the site contains a path of the build machine (files above)" >&2; exit 1
fi
if [ -n "${FSA_CHECK_DISC:-}" ]; then
  python3 "$ROOT/tools/check_editor_data.py" "$FSA_CHECK_DISC" "$SITE"
fi
echo "editor: $SITE ($(du -sh "$SITE" | cut -f1))"
