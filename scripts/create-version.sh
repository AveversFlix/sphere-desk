#!/bin/sh
# Save a working Sphere Desk version.
#
# What it does, in order:
#   1. Records every current change as a Git commit.
#   2. Optionally marks that commit with a tag (v1.0, v1.1, …).
#   3. By default, writes a ZIP of the project into versions/ so it can be downloaded.
#
# Examples:
#   sh scripts/create-version.sh "Add a copy-speaker button"
#   sh scripts/create-version.sh "Coverage planner ready for daily use" --tag v1.0
#   sh scripts/create-version.sh "Tiny wording fix" --no-zip
#
# This script never resets history and never force-pushes.

set -eu

# Always run from the project root, no matter where the command was started.
cd "$(dirname "$0")/.."

MESSAGE="${1:-}"
TAG=""
MAKE_ZIP=1

if [ -n "${1:-}" ]; then
  shift
fi

while [ $# -gt 0 ]; do
  case "$1" in
    --tag)
      TAG="${2:-}"
      if [ -z "$TAG" ]; then
        echo "After --tag, write the name. Example: --tag v1.1"
        exit 1
      fi
      shift 2
      ;;
    --tag=*)
      TAG="${1#--tag=}"
      shift
      ;;
    --no-zip)
      MAKE_ZIP=0
      shift
      ;;
    *)
      echo "Unknown option: $1"
      echo "Use: sh scripts/create-version.sh \"What changed\" [--tag v1.1] [--no-zip]"
      exit 1
      ;;
  esac
done

if [ -z "$MESSAGE" ]; then
  echo "Please describe this version in a short sentence."
  echo "Example: sh scripts/create-version.sh \"Fix the scale tool\""
  exit 1
fi

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "This folder is not a Git project yet. Run: git init -b main"
  exit 1
fi

# A brand-new repository has no author name. Set one for this project only.
if [ -z "$(git config user.email || true)" ]; then
  git config user.email "sphere-desk@local"
fi
if [ -z "$(git config user.name || true)" ]; then
  git config user.name "Sphere Desk"
fi

# Stage everything that is not ignored (source, styles, this script). Not node_modules.
git add -A

if git diff --cached --quiet; then
  echo "No file changes to commit."
else
  git commit -m "$MESSAGE"
  echo "Saved commit: $MESSAGE"
fi

if [ -n "$TAG" ]; then
  if git rev-parse "$TAG" >/dev/null 2>&1; then
    echo "Tag $TAG already exists. Pick a new name, such as v1.2."
    exit 1
  fi
  git tag -a "$TAG" -m "$MESSAGE"
  echo "Tagged $TAG"
fi

if [ "$MAKE_ZIP" -eq 1 ]; then
  mkdir -p versions
  STAMP=$(date +%Y%m%d-%H%M%S)
  # Keep the file name short and safe on Windows.
  SLUG=$(printf '%s' "$MESSAGE" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9' '-' | cut -c1-40 | sed 's/-*$//')
  OUT="versions/sphere-desk-${STAMP}${SLUG:+-$SLUG}.zip"
  python3 - "$OUT" <<'PY'
import os
import sys
import zipfile

out = sys.argv[1]
skip_dirs = {
    ".git",
    "node_modules",
    "dist",
    ".output",
    ".nitro",
    ".vercel",
    ".tanstack",
    "screenshots",
    "versions",
}
root = os.getcwd()
with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as archive:
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [name for name in dirnames if name not in skip_dirs and name != "sphere-desk-build"]
        for name in filenames:
            if name.endswith(".log") or name.endswith(".zip"):
                continue
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, root)
            if rel.startswith("artifacts/sphere-desk-build"):
                continue
            archive.write(full, rel)
print(out)
PY
  echo "Download file: $OUT"
fi
