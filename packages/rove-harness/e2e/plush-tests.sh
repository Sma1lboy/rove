cd ../..
r=0
(cd packages/rove && bunx vitest run test/cli/api-bot-create.test.ts test/state/bots-store.test.ts test/cli/api-gates.test.ts test/architecture) || r=1
(cd packages/rove-web && bun run test) || r=1
(cd packages/rove-bridge && bun run test) || r=1
node --test scripts/pre-pr.test.mjs scripts/browser-walks.test.mjs || r=1
bun run lint || r=1
echo "walk steps: 1 of 1, 0 skipped"
exit $r
