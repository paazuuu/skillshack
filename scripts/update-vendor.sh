#!/usr/bin/env bash
# Re-copies a vendored repository from its default branch.
#   scripts/update-vendor.sh              # mattpocock-skills (default)
#   scripts/update-vendor.sh video-to-notes
#   scripts/update-vendor.sh nuwa-skill
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
NAME="${1:-mattpocock-skills}"
case "$NAME" in
  mattpocock-skills) URL=https://github.com/mattpocock/skills; EXCLUDE=(--exclude=node_modules --exclude=.github) ;;
  video-to-notes) URL=https://github.com/KIRVO-REPORTING/video-to-notes; EXCLUDE=(--exclude=docs) ;;
  nuwa-skill) URL=https://github.com/paazuuu/nuwa-skill; EXCLUDE=(--exclude=.github --exclude=assets --exclude=wechat-qrcode.jpg --exclude=x-thread-en.md) ;;
  *) echo "unknown vendor: $NAME" >&2; exit 2 ;;
esac
DEST="$REPO/vendor/$NAME"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
git clone -q --depth 1 "$URL" "$TMP/src"
SHA="$(git -C "$TMP/src" rev-parse HEAD)"
DATE="$(git -C "$TMP/src" log -1 --format=%cs)"
NOTE="$(cat "$DEST/VENDORED.md")"
rm -rf "$DEST"
mkdir -p "$DEST"
(cd "$TMP/src" && tar --exclude=.git "${EXCLUDE[@]}" -cf - .) | tar -xf - -C "$DEST"
printf '%s\n' "$NOTE" | sed -E "s/^- Commit: .*/- Commit: $SHA ($DATE)/" > "$DEST/VENDORED.md"
echo "vendored $NAME @ $SHA"
