import { join } from "node:path"
import { packagesToTest, touchedAreas } from "./pre-pr-checks.mjs"

export function createPool(size) {
  const queue = []
  let active = 0
  let idle = null
  const next = () => {
    while (active < size && queue.length) {
      const fn = queue.shift()
      active++
      Promise.resolve()
        .then(fn)
        .finally(() => {
          active--
          next()
        })
    }
    if (active === 0 && queue.length === 0 && idle) {
      const resolveIdle = idle
      idle = null
      resolveIdle()
    }
  }
  return {
    add(fn) {
      queue.push(fn)
      next()
    },
    drain() {
      if (active === 0 && queue.length === 0) return Promise.resolve()
      return new Promise((r) => {
        idle = r
      })
    },
  }
}

export async function pool(jobs, size) {
  const p = createPool(size)
  for (const fn of jobs) p.add(fn)
  await p.drain()
}

export const WINDOWS_HARNESS = ["test/pty-session-lifecycle.test.ts", "test/pty-sidecar-shutdown.test.mjs"]

export function buildHeavyJobs({ root, touched, manifests, job, bun, packageTestJob, bashPath, workers }) {
  const rove = join(root, "packages", "rove")
  const harness = join(root, "packages", "rove-harness")
  const areas = touchedAreas(touched)
  const renderArgs = process.platform === "linux" ? ["--platform=linux"] : []
  const renderShards = [1, 2, 3, 4].map((i) =>
    job(`render track ${i}/4`, [
      bun(["scripts/render-track.mjs", ...renderArgs, "--half=main", `--shard=${i}/4`], rove),
    ]),
  )
  const jobs = [
    ...renderShards,
    job("render track PTY half", [bun(["scripts/render-track.mjs", ...renderArgs, "--half=pty"], rove)]),
    job("rove unit tests", [
      bun(["x", "vitest", "run", "--passWithNoTests", "--minWorkers=1", `--maxWorkers=${workers}`], rove),
    ]),
    ...[1, 2].map((i) =>
      job(`daemon socket ${i}/2`, [
        bun(
          [
            "x",
            "vitest",
            "run",
            "test/daemon",
            "--pool",
            "forks",
            "--minWorkers=1",
            `--maxWorkers=${workers}`,
            "--passWithNoTests",
            `--shard=${i}/2`,
          ],
          rove,
          { ROVE_INCLUDE_SOCKET: "1" },
        ),
      ]),
    ),
    ...[1, 2, 3].map((i) =>
      job(`behavior ${i}/3`, [
        bun(
          [
            "x",
            "vitest",
            "run",
            "test/behavior",
            "--pool",
            "forks",
            "--minWorkers=1",
            "--maxWorkers=1",
            "--retry=2",
            "--passWithNoTests",
            `--shard=${i}/3`,
          ],
          rove,
          { ROVE_INCLUDE_BEHAVIOR: "1" },
        ),
      ]),
    ),
    job("visual ground truth", [
      bun(["x", "playwright", "install", "chromium"], harness),
      bun(["run", "visual"], harness),
    ]),
    job("built CLI carries weixin", [bun(["packages/rove/dist/cli/rove.js", "weixin", "--help"])]),
    job("built CLI carries lark", [bun(["packages/rove/dist/cli/rove.js", "lark", "--help"])]),
    ...packagesToTest(touched, manifests).map((name) => packageTestJob(name, manifests)),
  ]
  if (areas.docs) jobs.push(job("docs site build", [bun(["run", "--filter", "@sma1lboy/rove-docs", "build"])]))
  if (areas.uiDocs) jobs.push(job("Rove UI site build", [bun(["run", "--filter", "@sma1lboy/rove-ui-docs", "build"])]))
  if (areas.ios)
    jobs.push(
      job("iOS color guard", [
        { cmd: bashPath(), args: ["scripts/lint-colors.sh"], cwd: join(root, "packages", "rove-ios") },
      ]),
    )
  return jobs
}

export function addWebWalks({ touched, job, bun, harness, site, add }) {
  const jobs = []
  const walks = []
  const chromium = bun(["x", "playwright", "install", "chromium"], harness)
  const walk = (name, file) => job(name, [bun([file], harness, { ROVE_WEB_SITE_DIR: site })])
  if (touched.some((f) => f.startsWith("packages/rove-web/src/") || f.includes("e2e/web-align")))
    walks.push(walk("web alignment", "e2e/web-align.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/(bot-group|transcript|remembered|kept|demo\/|ui\/copy-button|markdown-view|lib\/long-press)|e2e\/web-(chat-open|chat-hold|chat-lines|chat-quote|message-copy|bot-clear|earlier-chat|rewind|group-)/.test(
        f,
      ),
    )
  )
    walks.push(walk("web chat open", "e2e/web-chat-open.ts"))
  if (
    touched.some((f) =>
      /rove-ui\/src\/chat-composer\.|rove-web\/src\/(ui\/chat\/term-composer|terminal\/composer\/term-composer|bots\/bot-group-composer)|e2e\/web-composer-still/.test(
        f,
      ),
    )
  )
    walks.push(walk("web composer still", "e2e/web-composer-still.ts"))
  if (
    touched.some((f) => /rove-web\/src\/(editor\/|gallery\/documents|ui\/controls\/rich-text)|e2e\/(web-)?rich/.test(f))
  )
    walks.push(
      walk("web rich editor", "e2e/web-rich-editor.ts"),
      walk("web rich editor, long documents", "e2e/web-rich-long.ts"),
    )
  if (
    touched.some((f) =>
      /rove-web\/src\/(phone-return|layout|rail-view|rail-chrome|app\.tsx|bot-group|term-drafts|demo\/)|rove-web\/src\/(bots\/bot-phone|rail\/(rail-chrome|phone-return)|shell\/workspace-view)|rove-ui\/src\/phone|e2e\/web-bot-return/.test(
        f,
      ),
    )
  )
    walks.push(walk("web bot return", "e2e/web-bot-return.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/(app\.tsx|shell\/(phone-tabs|workspace-view|layout|nav-history|back\/)|ui\/(phone|composer)|rail\/rail-phone|inbox\/inbox-page|panels\/panel-layout|new-session\/|terminal\/(composer\/term-key-row|xterm\/)|bots\/bots-view|demo\/|browser\/(browser-view|address\/)|ui\/shell\/panel)|rove-ui\/src\/(chat-composer|segmented|tabs|follow-viewport)\.|e2e\/web-(phone-tabs|phone-taps|back-swipe)/.test(
        f,
      ),
    )
  )
    walks.push(walk("web phone tabs", "e2e/web-phone-tabs.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/(inbox\/(gate-asks|inbox-peek)|terminal\/composer\/term-composer|bots\/bot-panel|demo\/)|e2e\/web-bot-asks/.test(
        f,
      ),
    )
  )
    walks.push(walk("web bot asks", "e2e/web-bot-asks.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/(inbox\/gate-asks|ui\/chat\/(bot|transcript)\.|demo\/)|e2e\/web-ask-running/.test(f),
    )
  )
    walks.push(walk("web ask running", "e2e/web-ask-running.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/inbox\/(gate-asks|inbox-peek)|handlers-gates\.ts|gates-store\.ts|ops\/tasks\/gates\.ts|e2e\/web-ask-delivery/.test(
        f,
      ),
    )
  )
    walks.push(walk("web ask delivery", "e2e/web-ask-delivery.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/transcript\/(outbox|headless-live|queue\/)|rove-web\/src\/terminal\/composer\/term-composer|demo\/|e2e\/web-bot-queue/.test(
        f,
      ),
    )
  )
    walks.push(walk("web bot queue", "e2e/web-bot-queue.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/(transcript\/(outbox|queue\/)|terminal\/composer\/term-composer)|e2e\/web-send-now/.test(f),
    )
  )
    walks.push(walk("web send now", "e2e/web-send-now.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/transcript\/(decode-text|markdown-view|markdown\/markdown-(body|render)|outbox|headless-live|transcript-live)|e2e\/web-reply-stays/.test(
        f,
      ),
    )
  )
    walks.push(walk("web reply stays", "e2e/web-reply-stays.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/(bots\/conversations\/mention-|review\/link-badges|transcript\/(chat-picker|chat-tools|refs\/))|e2e\/web-bot-mentions/.test(
        f,
      ),
    )
  )
    walks.push(walk("web bot mentions", "e2e/web-bot-mentions.ts"))
  if (
    touched.some((f) =>
      /rove-ui\/src\/(dialog|pull-down|sheet|menu|select|popover|confirm-inline)|rove-web\/src\/(ui\/(dialogs|overlay|controls\/(dialogs|confirm-inline))|bots-dialog|bots\/(bot-engine-picker|bot-look|new\/)|inbox\/gate-asks|ui\/phone\/(bot-new|phone)|kanban\/|rail\/rail-chrome|new-session\/new-session-menus)|e2e\/web-overlays/.test(
        f,
      ),
    )
  )
    walks.push(walk("web overlays", "e2e/web-overlays.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/(keys\/held-enter|files\/(quick-open|search-results|find-files)|shell\/palette-view|transcript\/(chat-tools|suggest-field)|diff\/diff-base-picker|editor\/rich\/ui\/slash-menu|new-session\/new-session-folder-browser)|e2e\/web-held-enter/.test(
        f,
      ),
    )
  )
    walks.push(walk("web held enter", "e2e/web-held-enter.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/(rail\/(rail-drag|rail-row|move-mode)|lib\/(drop-settle|drag-pointer|optimistic)|settings\/settings-engines)|e2e\/web-(rail|engine)-drag/.test(
        f,
      ),
    )
  )
    walks.push(walk("web rail drag", "e2e/web-rail-drag.ts"))
  if (
    touched.some((f) =>
      /rove-web\/(src\/(bot-avatar|bots\/bot-plush|gallery\/bots)|package\.json)|e2e\/web-bot-avatars/.test(f),
    )
  )
    jobs.push(job("web bot avatars", [chromium, bun(["e2e/web-bot-avatars.ts"], harness)]))
  if (
    touched.some((f) =>
      /rove-web\/src\/(app\.tsx|blocks\/|panels\/panel-(layout|model|state|storage)|browser\/use-native-browser|lib\/(drag-pointer|slide-order))|e2e\/web-blocks/.test(
        f,
      ),
    )
  )
    walks.push(walk("web blocks", "e2e/web-blocks.ts"))
  if (
    touched.some((f) =>
      /rove-ui\/src\/resize-grip|rove-web\/src\/(blocks\/block-(divider|layout|view)|rail\/rail-(chrome|layout|view)|ui\/shell\/(blocks|shell))|e2e\/web-grips/.test(
        f,
      ),
    )
  )
    walks.push(walk("web grips", "e2e/web-grips.ts"))
  if (
    touched.some((f) =>
      /rove-web\/src\/(diff\/diff-toolbar|sessions\/preview-(view|controls))|e2e\/web-diff-tools/.test(f),
    )
  )
    walks.push(walk("web diff tools", "e2e/web-diff-tools.ts"))
  if (
    touched.some((f) =>
      /widget-(frame|sandbox|card)|frame-strangers|lib\/sandbox-frame|rove-bridge\/src\/transport\/web-static/.test(f),
    )
  )
    jobs.push(job("widget sandbox", [chromium, bun(["e2e/widget-sandbox.ts"], harness)]))
  if (
    touched.some((f) =>
      /artifact-(frame|sandbox)|frame-strangers|artifacts\/page-|lib\/sandbox-frame|rove-bridge\/src\/transport\/web-static/.test(
        f,
      ),
    )
  )
    jobs.push(job("artifact sandbox", [chromium, bun(["e2e/artifact-sandbox.ts"], harness)]))
  if (walks.length)
    jobs.push(async () => {
      if (await job("web build for the walks", [bun(["e2e/web-site.ts", site], harness)])())
        for (const run of walks) add(run)
    })
  for (const run of jobs) add(run)
}
