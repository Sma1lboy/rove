#!/bin/bash
switch=$1
machine=$2
out=${ROVE_DOCS_SHOTS:-/tmp/skia-pair}
order="off on"
[ $((machine % 2)) = 0 ] && order="on off"
look() {
  for wait in 15 15 15 15; do
    sleep "$wait"
    for pid in $(pgrep WPEWebProcess); do
      has=$(tr '\0' '\n' < "/proc/$pid/environ" 2> /dev/null | grep -cE "^WEBKIT_(SKIA_ENABLE_CPU_RENDERING=1|USE_SKIA_FOR_COMPOSITION=0)$")
      gpu=$(cat /proc/"$pid"/task/*/comm 2> /dev/null | grep -c '^llvmpipe')
      echo "$(date -u +%T) DRAWS $1 pid=$pid variable=$has llvmpipe_threads=$gpu skia_threads=$(cat /proc/"$pid"/task/*/comm 2> /dev/null | grep -ci 'skia') all=$(cat /proc/"$pid"/task/*/comm 2> /dev/null | sort | uniq -c | tr -s ' \n' ' ')"
    done
  done
}
red=0
for step in file:30 unsaved:60 base:60; do
  for how in $order; do
    case=${step%:*}
    export LAB_CASE=$case LAB_SECONDS=${step#*:} LAB_ROUNDS=1 ROVE_DOCS_SHOTS="$out/$case-$how"
    mkdir -p "$ROVE_DOCS_SHOTS"
    echo "$(date -u +%T) BEGIN $case $how"
    look "$case-$how" &
    looker=$!
    if [ "$how" = on ]; then
      env "$switch" bun e2e/web-freeze-lab.ts
    else
      bun e2e/web-freeze-lab.ts
    fi
    code=$?
    kill "$looker" 2> /dev/null
    wait "$looker" 2> /dev/null
    echo "$(date -u +%T) END $case $how code=$code"
    [ $code = 0 ] || red=1
  done
done
exit $red
