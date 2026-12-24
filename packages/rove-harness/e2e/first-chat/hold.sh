for v in v347 main; do
  (cd $RUNNER_TEMP/versions/$v/packages/rove-harness && timeout 400 bun e2e/hold.ts $v touch plain 2>&1) || echo "BAD $v"
done
