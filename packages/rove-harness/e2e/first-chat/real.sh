HERE=$PWD/e2e/first-chat
V=$RUNNER_TEMP/versions
mkdir -p $V
prev=
for step in "$@"; do
  IFS=: read name engine mode rounds <<< "$step"
  if [ ! -d $V/$name ]; then
    (
      set -e
      cd ../..
      sha=$(grep "^$name=" $HERE/versions2 | cut -d= -f2)
      git fetch -q --depth 1 https://github.com/Sma1lboy/rove.git $sha
      git worktree add -q --detach $V/$name $sha
      cd $V/$name
      git submodule update -q --init --depth 1 vendor/opentui
      bun install --frozen-lockfile | tail -1
      bun --filter @sma1lboy/rove-mod-sdk build > /dev/null
      cp $HERE/../real.ts $HERE/../find-browser.ts $HERE/../shrink.ts packages/rove-harness/e2e/
    ) || echo "BAD build $name"
  fi
  script=real.ts; [ $mode = follow ] && script=shrink.ts
  (cd $V/$name/packages/rove-harness && timeout 420 bun e2e/$script $name $engine $mode $rounds 2>&1) || echo "BAD $step"
done
