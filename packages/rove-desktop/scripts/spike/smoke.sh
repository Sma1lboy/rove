#!/usr/bin/env bash
# Spike only: a packaged app that carries its core, on a machine with no rove and no bun on PATH.
# smoke.sh <work dir> <app executable>
set -uo pipefail
[ -n "${GITHUB_ACTIONS:-}" ] || { echo "runs on a CI machine only: it uses the real home" >&2; exit 2; }
work="$1"; app="$2"
home="${USERPROFILE:-$HOME}"; command -v cygpath >/dev/null && home="$(cygpath -u "$home")"
store="$home/.rove/core"
note() { printf '\n=== %s\n' "$*"; }
fail=0; check() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fail=1; fi; }

if [ "${RUNNER_OS:-}" = Windows ]; then
  # The Windows PTY host runs under node; a real build would carry node.exe. Here the runner's node stands in for it.
  node_dir="$(dirname "$(command -v node)")"
  export PATH="$node_dir:/usr/bin:/bin:/mingw64/bin:/cmd:/c/Windows/System32:/c/Windows:/c/Windows/System32/WindowsPowerShell/v1.0"
  launcher="$store/rove.cmd"
  run() { local v; v="$(tr -d '\r\n' < "$store/current")"; "$store/$v/bun.exe" "$store/$v/pkg/node_modules/@sma1lboy/rove/dist/cli/rove-run.js" "$@"; }
else
  export PATH="/usr/bin:/bin"
  launcher="$store/rove"; run() { "$launcher" "$@"; }
fi
note "nothing installed"; command -v rove bun 2>&1; check "no rove or bun on PATH" '! command -v rove >/dev/null && ! command -v bun >/dev/null'
ps_before() { if [ "${RUNNER_OS:-}" = Windows ]; then tasklist //FI "IMAGENAME eq bun.exe" //FO CSV //NH 2>/dev/null | head -5; fi; }

export ROVE_DESKTOP_USER_DATA="$work/ud" ROVE_DESKTOP_SMOKE="$work/smoke.png"
mkdir -p "$work/ud/logs"
note "first launch"
if [ "${RUNNER_OS:-}" = Linux ]; then timeout 180 xvfb-run -a "$app" --no-sandbox 2>&1 | tee "$work/smoke.log" | grep -E 'core:|rove:|bridge|smoke' || true
else timeout 180 "$app" 2>&1 | tee "$work/smoke.log" | grep -E 'core:|rove:|bridge|smoke' || true; fi
check "the app chose its carried core" 'grep -q "core: mine" "$work/smoke.log"'
check "bridge came up" 'grep -q "bridge up on http://127.0.0.1:" "$work/smoke.log"'
check "a page rendered" 'test -s "$work/smoke.png"'
ls -la "$store" || true

note "after the app quit"
run --version; check "the carried core runs" 'run --version | grep -q "^rove "'
if [ "${RUNNER_OS:-}" = Windows ]; then
  cmd.exe //c "$(cygpath -w "$launcher")" --version; check "rove.cmd runs" 'cmd.exe //c "$(cygpath -w "$launcher")" --version | grep -q "^rove "'
else
  check "the store launcher runs" '"$launcher" --version | grep -q "^rove "'
fi
run daemon status 2>&1 | grep -E 'roveVersion|daemonPid|no daemon' || true
check "the daemon outlived the app" 'run daemon status 2>/dev/null | grep -q roveVersion'

note "a session"
repo="$work/proj"; git init -q "$repo"; git -C "$repo" -c user.email=s@s -c user.name=s commit -q --allow-empty -m init
eng="$work/eng.sh"; log="$work/engine.log"
command -v cygpath >/dev/null && { eng="$(cygpath -m "$eng")"; log="$(cygpath -m "$log")"; repo="$(cygpath -m "$repo")"; }
cat > "$work/eng.sh" <<E
#!/bin/sh
while :; do printf '%s pid=%s rove=[%s] which=%s\n' "\$(date +%T)" "\$\$" "\$(rove --version 2>&1 | head -1)" "\$(command -v rove)" >> "$log"; sleep 2; done
E
chmod +x "$work/eng.sh"
run api add --repo "$repo" --title spike --command "sh $eng" --prompt x 2>&1 | head -c 400; echo
sleep 12; tail -3 "$work/engine.log" 2>/dev/null
check "the session's engine runs" 'test -s "$work/engine.log"'
check "rove works inside the session" 'tail -1 "$work/engine.log" | grep -q "rove=\[rove "'
pid_before="$(tail -1 "$work/engine.log" 2>/dev/null | sed -n "s/.*pid=\([0-9]*\).*/\1/p")"

note "files in use"; ps_before
v="$(tr -d '\r\n' < "$store/current")"
rt="$store/$v/bun"; [ -f "$rt.exe" ] && rt="$rt.exe"
if mv "$store/$v" "$store/$v.moved" 2>/dev/null; then echo "RESULT the running version folder could be renamed"; mv "$store/$v.moved" "$store/$v"; else echo "RESULT the running version folder could NOT be renamed"; fi
if cp -R "$store/$v" "$store/9.9.9" 2>/dev/null; then echo "RESULT a second version folder could be written beside it"; else echo "RESULT a second version folder could NOT be written"; fi
note "daemon restart with the session running"
run daemon restart 2>&1 | tail -2
sleep 8; tail -2 "$work/engine.log"
pid_after="$(tail -1 "$work/engine.log" | sed -n "s/.*pid=\([0-9]*\).*/\1/p")"
check "the session survived the daemon restart" '[ -n "$pid_before" ] && [ "$pid_before" = "$pid_after" ]'
note "delete the running runtime (last: nothing after this needs it)"
if [ "${RUNNER_OS:-}" = Windows ]; then
  cmd.exe //c del //f //q "$(cygpath -w "$rt")" 2>&1 | head -2
  if [ -e "$rt" ]; then echo "RESULT native del could NOT delete the running runtime"; else echo "RESULT native del deleted the running runtime"; fi
  if [ -e "$rt" ] && mv "$rt" "$rt.old" 2>/dev/null; then echo "RESULT the running runtime could be renamed aside"; mv "$rt.old" "$rt"; fi
else
  if rm -f "$rt" 2>/dev/null && [ ! -e "$rt" ]; then echo "RESULT the running runtime could be deleted"; else echo "RESULT the running runtime could NOT be deleted"; fi
fi
[ -e "$rt" ] && run daemon stop 2>&1 | tail -1 || true
exit "$fail"
