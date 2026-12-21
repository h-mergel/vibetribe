#!/usr/bin/env bash
# Usage: scripts/pack.sh <plugin-dir> <uuid>, from the repo root after the plugin's build
# (`pnpm plugin:pack [code|ci]` does both). Validates <plugin-dir>/<uuid>.sdPlugin and packs it into
# dist/<uuid>/ for the Marketplace. `streamdeck pack` rewrites the manifest of the folder it packs,
# so it works on a copy in dist/stage/<uuid>, never on the source folder. Only that plugin's stage
# and output are replaced.
set -euo pipefail
die() {
  echo "pack: $*" >&2
  exit 1
}
[ $# -eq 2 ] && [[ $2 =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ ]] && [[ $2 != *..* ]] ||
  die "usage: pack.sh <plugin-dir> <uuid>"
DIR=$1
UUID=$2
STAGE=dist/stage/$UUID
OUT=dist/$UUID
rm -rf "${STAGE:?}" "${OUT:?}"
mkdir -p "$STAGE" "$OUT"
cp -r "$DIR/$UUID.sdPlugin" "$STAGE/"
streamdeck validate "$STAGE/$UUID.sdPlugin"
streamdeck pack --force --output "$OUT" "$STAGE/$UUID.sdPlugin"
