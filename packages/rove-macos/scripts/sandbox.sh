#!/usr/bin/env bash
# Runs a command against a throwaway Rove home, never the real ~/.rove.
#   scripts/sandbox.sh rove api list     the CLI from this checkout
#   scripts/sandbox.sh app               the built app
#   scripts/sandbox.sh stop              end that home's daemon and PTY host, by the pids they recorded
set -euo pipefail
pkg=$(cd "$(dirname "$0")/.." && pwd)
repo=$(cd "$pkg/../.." && pwd)
# Short on purpose: unix socket paths stop at 104 bytes.
home=${ROVE_MACOS_SANDBOX:-/tmp/rove-macos-sandbox}
mkdir -p "$home"
# An allow list: one inherited ROVE_*_SOCKET_PATH would point all of this at the real daemon.
clean=(env -i HOME="$HOME" USER="$USER" SHELL="$SHELL" PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" LANG="${LANG:-en_US.UTF-8}"
  TERM=xterm-256color ROVE_HOME_DIR="$home" ROVE_DEV=1)
# What the app finds as `rove`, so it starts this checkout's daemon and not an installed one.
printf '#!/bin/sh\nexec bun --conditions=browser "%s/packages/rove/src/cli/rove.ts" "$@"\n' "$repo" > "$home/rove"
chmod +x "$home/rove"
clean+=(ROVE_DESKTOP_BIN="${ROVE_DESKTOP_BIN:-$home/rove}")
case ${1:-} in
rove) shift; exec "${clean[@]}" bun --conditions=browser "$repo/packages/rove/src/cli/rove.ts" "$@" ;;
app) shift; exec "${clean[@]}" "$pkg/dist/Rove.app/Contents/MacOS/Rove" "$@" ;;
stop)
  for role in daemon pty; do
    pid=$(cat "$home/.rove/$role.pid" 2>/dev/null || true)
    [ -z "$pid" ] || kill "$pid" 2>/dev/null || true
  done ;;
*) exec "${clean[@]}" "$@" ;;
esac
