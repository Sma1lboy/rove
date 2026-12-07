#!/bin/bash
set -euo pipefail
steps="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
title="${2:-rove-web：改动前后，两边都能点}"
base="${BASE:-origin/main}"
share="${SHARE:-$HOME/.local/bin/brand-studio-share}"
here="$(cd "$(dirname "$0")" && pwd)"
root="$(git -C "$here" rev-parse --show-toplevel)"
out="$(dirname "$steps")"
tmp="$(mktemp -d)"
patch="$tmp/change.patch"

cd "$root"
git diff "$base" -- packages ':!packages/rove-web/src/demo/web-fixture.json' >"$patch"
[ -s "$patch" ] || { echo "no change against $base under packages/" >&2; exit 1; }

build() {
  (cd packages/rove-web && bunx vite build --config "$here/vite.one.config.ts" --outDir "$tmp/$1" --emptyOutDir --logLevel error)
  python3 "$here/pack.py" "$tmp/$1" "$out/$1.html" "$1"
}

build after
git apply -R "$patch"
trap 'git -C "$root" apply "$patch"' EXIT
build before
trap - EXIT
git apply "$patch"

before_url="$("$share" "$out/before.html" --title "rove-web before")"
after_url="$("$share" "$out/after.html" --title "rove-web after")"
python3 - "$here/page.tpl.html" "$steps" "$out/compare.html" "$title" "$before_url" "$after_url" <<'PY'
import pathlib, sys
tpl, steps, out, title, before, after = sys.argv[1:]
page = pathlib.Path(tpl).read_text()
for key, value in {"__STEPS_JS__": pathlib.Path(steps).read_text(), "__TITLE__": title, "__B__": before, "__A__": after}.items():
    page = page.replace(key, value)
pathlib.Path(out).write_text(page)
PY
"$share" "$out/compare.html" --title "$title"
