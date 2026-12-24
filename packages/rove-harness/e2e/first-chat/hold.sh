for v in v347 main; do
  (cd $RUNNER_TEMP/versions/$v/packages/rove-harness && timeout 400 bun e2e/find.ts $v 2>&1) || echo "BAD $v"
done
