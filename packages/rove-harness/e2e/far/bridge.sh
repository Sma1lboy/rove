#!/bin/bash
set -e
port=$1
shift
root=$(dirname "$HOME")
echo "$HOME" > /srv/ctl/home
there=/srv/hub$root
mkdir -p "$there"
(cd "$root" && tar cf - --exclude=./home/.rove --exclude=./home/.runtime .) | tar xf - -C "$there"
if [ -d "$HOME/.rove/worktrees" ]; then
  mkdir -p "$there/home/.rove/worktrees"
  cp -a "$HOME/.rove/worktrees/." "$there/home/.rove/worktrees/"
fi
mkdir -p -m 700 "$there/home/.runtime"
find "$there" -path "$there/home/.config" -prune -o -name .git -prune -o -type f -print0 | while IFS= read -r -d '' file; do
  printf 'HUB COPY of the wrong computer\n' > "$file"
done
mkdir -p "$there/home/.rove"
cp "$HOME/.rove/web-token" "$there/home/.rove/web-token" 2>/dev/null || true
if [ -n "$ROVE_FAR_PAIRED" ]; then
  bun --conditions=browser "$(dirname "$0")/pair.ts" "$ROVE_FAR_PAIRED" "$HOME" "$there/home" >&2
fi
hub=$(cat /srv/ctl/hubpid)
export PATH=/srv/hubbin:$PATH ROVE_MACHINE_TRANSPORT=stdio
exec /srv/nsx --mount=/proc/$hub/ns/mnt --uts=/proc/$hub/ns/uts env -C "$root" bash -c '
[ -n "$ROVE_FAR_PAIRED" ] || rove machine add dev@deck --alias deck --yes >&2
rove machine list >&2
port=$1
shift
exec rove --web --port "$port" --no-qr "$@"' bash "$port" "$@"
