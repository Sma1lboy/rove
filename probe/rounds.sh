#!/bin/bash
export PHONE_ID=try PHONE_PROOF=0 PHONE_ONLY=docs TRY_BROWSER=webkit LOOK="$GITHUB_WORKSPACE/probe/look.sh"
(while true; do echo "$(date -u +%T) $(cut -d' ' -f1-3 /proc/loadavg) $(ps -eo pcpu,comm --sort=-pcpu | sed -n 2,4p | tr '\n' ';')"; sleep 5; done) > /tmp/out/load.txt &
for i in $(seq 1 "$ROUNDS"); do
  order="main old"; [ $(((i + MACHINE) % 2)) = 0 ] && order="old main"
  for v in $order; do
    export PHONE_OUT=/tmp/out/$v-$i; mkdir -p "$PHONE_OUT"; : > /tmp/iphone-try/out.txt
    cd "$GITHUB_WORKSPACE/$v/packages/rove-harness/e2e"
    PATH="$PWD/iphone/try/bin:$PATH" timeout 600 bun web-iphone.ts > "$PHONE_OUT/log.txt" 2>&1
    code=$?
    cp /tmp/iphone-try/out.txt "$PHONE_OUT/browser.txt"
    echo "RESULT $v $i exit $code load $(cut -d' ' -f1 /proc/loadavg) $(grep -E '^ROUND' "$PHONE_OUT/log.txt" | cut -c1-200)"
    grep -E "✗|^  ! |CRASH|STOPPED|KB: [0-9]" "$PHONE_OUT/log.txt" "$PHONE_OUT/browser.txt" | sed "s#^.*txt:#RESULT $v $i   #" | cut -c1-300
  done
done
