for n in 1 2 3 4 5; do
  for v in $([ $((n % 2)) = 1 ] && echo v347 main || echo main v347); do
    (cd $RUNNER_TEMP/versions/$v/packages/rove-harness && timeout 120 bun e2e/first-chat.ts $v chromium 2>&1) || echo "BAD $v $n"
  done
done
