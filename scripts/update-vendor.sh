#!/usr/bin/env bash
# Re-copies mattpocock/skills into vendor/mattpocock-skills from its default branch.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$REPO/vendor/mattpocock-skills"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
git clone -q --depth 1 https://github.com/mattpocock/skills "$TMP/src"
SHA="$(git -C "$TMP/src" rev-parse HEAD)"
DATE="$(git -C "$TMP/src" log -1 --format=%cs)"
NOTE="$(cat "$DEST/VENDORED.md")"
rm -rf "$DEST"
mkdir -p "$DEST"
(cd "$TMP/src" && tar --exclude=.git --exclude=node_modules --exclude=.github -cf - .) | tar -xf - -C "$DEST"
printf '%s\n' "$NOTE" | sed -E "s/^- Commit: .*/- Commit: $SHA ($DATE)/" > "$DEST/VENDORED.md"
echo "vendored mattpocock/skills @ $SHA"
