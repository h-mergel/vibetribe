#!/usr/bin/env bash
# Usage: scripts/deploy.sh <plugin-dir> <uuid>, from the repo root (<plugin-dir> is relative to it).
# Copies the built plugin <plugin-dir>/<uuid>.sdPlugin into Stream Deck's plugin folder: from the
# WSL repo into the Windows one (a junction cannot point at \\wsl.localhost, so the plugin is
# copied, not linked), or on a Mac
# into ~/Library/Application Support/com.elgato.StreamDeck/Plugins. Run after the plugin's build
# (`pnpm plugin:deploy [code|ci]` does both);
# afterwards Stream Deck must be quit completely and started again (streamdeck://plugins/restart
# only works in developer mode).
#
# The new version is staged next to the target ($DEST.new) and swapped in with renames; the old
# files are only deleted after every new file is in place, and are put back if a step fails.
# logs/ (written by the SDK at runtime) is never touched.
#
# Test seams (the tests never touch the real %APPDATA%):
#   VIBETRIBE_DEPLOY_APPDATA_WIN  Windows path used instead of asking cmd.exe for %APPDATA%
#   VIBETRIBE_DEPLOY_PLUGINS_MAC  Mac plugin folder used instead of the one under ~/Library
#   VIBETRIBE_DEPLOY_SRC          plugin folder to deploy instead of <plugin-dir>/<uuid>.sdPlugin
set -euo pipefail
FILES=(bin imgs profiles ui manifest.json)

die() {
  echo "deploy: $*" >&2
  exit 1
}

[ $# -eq 2 ] && [[ $2 =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ ]] && [[ $2 != *..* ]] ||
  die "usage: deploy.sh <plugin-dir> <uuid>"
UUID=$2
SRC=${VIBETRIBE_DEPLOY_SRC:-$1/$UUID.sdPlugin}

[ -f "$SRC/bin/plugin.js" ] || die "$SRC/bin/plugin.js missing - run: pnpm plugin:build [code|ci]"
[ -d "$SRC/imgs" ] || die "$SRC/imgs missing - run: pnpm plugin:build [code|ci]"
[ -d "$SRC/profiles" ] || die "$SRC/profiles missing - run: pnpm plugin:build [code|ci]"
[ -d "$SRC/ui" ] || die "$SRC/ui missing"
[ -f "$SRC/manifest.json" ] || die "$SRC/manifest.json missing"

# Stream Deck's plugin folder on Windows, found from WSL through %APPDATA%
windows_plugins() {
  local appdata_win
  if [ -n "${VIBETRIBE_DEPLOY_APPDATA_WIN:-}" ]; then
    appdata_win=$VIBETRIBE_DEPLOY_APPDATA_WIN
  else
    command -v cmd.exe >/dev/null 2>&1 || die "cmd.exe not found - run this from WSL with Windows interop enabled"
    [ -d /mnt/c ] || die "/mnt/c is not mounted - cannot reach the Windows side"
    # cmd.exe refuses a WSL cwd; ask it from a Windows path
    appdata_win=$( (cd /mnt/c && cmd.exe /c 'echo %APPDATA%' 2>/dev/null) | tr -d '\r' || true)
  fi
  case $appdata_win in
    *$'\n'*) die "%APPDATA% is not a single line: refusing to deploy" ;;
    *..*) die "%APPDATA% contains '..': $appdata_win" ;;
  esac
  [[ $appdata_win =~ ^[A-Za-z]:\\ ]] || die "%APPDATA% is not an absolute Windows path (got: '$appdata_win')"
  command -v wslpath >/dev/null 2>&1 || die "wslpath not found - run this from WSL"
  PLUGINS="$(wslpath -u "$appdata_win")/Elgato/StreamDeck/Plugins"
  RESTART="Quit Stream Deck completely and start it again so the plugin reloads"
}

if [ -n "${VIBETRIBE_DEPLOY_APPDATA_WIN:-}" ]; then
  windows_plugins
elif [ -n "${VIBETRIBE_DEPLOY_PLUGINS_MAC:-}" ] || [ "$(uname)" = Darwin ]; then
  PLUGINS=${VIBETRIBE_DEPLOY_PLUGINS_MAC:-$HOME/Library/Application Support/com.elgato.StreamDeck/Plugins}
  RESTART="Quit Stream Deck completely (osascript -e 'quit app \"Elgato Stream Deck\"') and start it again from the Dock so the plugin reloads"
else
  windows_plugins
fi
[ -d "$PLUGINS" ] || die "$PLUGINS does not exist - Stream Deck not installed?"

DEST="$PLUGINS/$UUID.sdPlugin"
NEW="$DEST.new"
OLD="$DEST.old"
FIRST_INSTALL=0
[ -d "$DEST" ] || FIRST_INSTALL=1

has_files() { [ -n "$(ls -A "$1" 2>/dev/null)" ]; }

# a leftover $NEW is only ever our own staging; files in a leftover $OLD may be the only copy of
# the previous version (a restore that failed, or a run killed during the swap)
if has_files "$OLD"; then
  die "an earlier deploy left files in $OLD (the previous version): replace bin, imgs, ui and manifest.json in $DEST with those in $OLD, or delete $OLD and deploy again if you want the new build"
fi
rm -rf "${NEW:?}" "${OLD:?}"
# KEEP_OLD=1 while $DEST may be incomplete (from the start of the swap until it or the rollback is done)
KEEP_OLD=0
cleanup() {
  rm -rf "${NEW:?}"
  if [ "$KEEP_OLD" = 1 ] && has_files "$OLD"; then
    echo "deploy: the previous files are kept in $OLD - move them back into $DEST by hand" >&2
  else
    rm -rf "${OLD:?}"
  fi
}
trap cleanup EXIT

# 1. stage a full copy; a failure here leaves the installed version untouched
mkdir "$NEW"
cp -r "$SRC/bin" "$SRC/imgs" "$SRC/profiles" "$SRC/ui" "$SRC/manifest.json" "$NEW/" || die "copy failed - the installed plugin was not changed"

# 2. swap: old files out, new files in; every step is a rename
mkdir -p "$DEST"
mkdir "$OLD"
swap() {
  local f
  for f in "${FILES[@]}"; do
    if [ -e "$DEST/$f" ]; then mv "$DEST/$f" "$OLD/$f" || return 1; fi
  done
  for f in "${FILES[@]}"; do
    mv "$NEW/$f" "$DEST/$f" || return 1
  done
}
rollback() {
  local f
  # nothing was installed before: do not leave a half-filled plugin folder behind
  if [ "$FIRST_INSTALL" = 1 ]; then
    rm -rf "${DEST:?}"
    KEEP_OLD=0
    return 0
  fi
  local failed=0
  for f in "${FILES[@]}"; do
    if [ -e "$OLD/$f" ]; then
      rm -rf "${DEST:?}/$f"
      mv "$OLD/$f" "$DEST/$f" || {
        echo "deploy: could not restore $f from $OLD" >&2
        failed=1
      }
    fi
  done
  KEEP_OLD=$failed
}
KEEP_OLD=1
if ! swap; then
  rollback
  if [ "$KEEP_OLD" = 1 ]; then
    die "swapping the new files in failed and the previous version could not be fully restored"
  fi
  if [ "$FIRST_INSTALL" = 1 ]; then
    die "swapping the new files in failed - nothing was installed"
  fi
  die "swapping the new files in failed - the previous version was restored"
fi
KEEP_OLD=0
# 3. only now the old version goes
cleanup

echo "deployed to $DEST"
echo "$RESTART"
