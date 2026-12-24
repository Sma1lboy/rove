set -e
HERE=$PWD/e2e/first-chat
V=$RUNNER_TEMP/versions
mkdir -p $V
cd ../..
for pair in $(cat $HERE/versions); do
  name=${pair%%=*}; sha=${pair##*=}
  git fetch -q --depth 1 https://github.com/Sma1lboy/rove.git $sha
  git worktree add -q --detach $V/$name $sha
  (
    cd $V/$name
    git submodule update -q --init --depth 1 vendor/opentui
    bun install --frozen-lockfile | tail -1
    python3 $HERE/trace.py .
    git diff --stat
    cp $HERE/../first-chat.ts packages/rove-harness/e2e/first-chat.ts; cp $HERE/../hold.ts packages/rove-harness/e2e/hold.ts; cp $HERE/../find.ts packages/rove-harness/e2e/find.ts
    bun --filter @sma1lboy/rove-mod-sdk build > /dev/null
    cd packages/rove-web && bun run build | tail -1
  )
done
