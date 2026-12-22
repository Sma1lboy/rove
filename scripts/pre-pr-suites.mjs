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

export function webAlignJobs(touched, job, bun, harness) {
  const jobs = []
  const chromium = bun(["x", "playwright", "install", "chromium"], harness)
  if (touched.some((f) => f.startsWith("packages/rove-web/src/") || f.includes("e2e/web-align")))
    jobs.push(job("web alignment", [chromium, bun(["e2e/web-align.ts"], harness)]))
  if (
    touched.some((f) =>
      /rove-web\/src\/(bot-group|transcript|remembered|kept|demo\/|ui\/copy-button|markdown-view)|e2e\/web-(chat-open|chat-quote|message-copy|bot-clear|group-)/.test(
        f,
      ),
    )
  )
    jobs.push(job("web chat open", [chromium, bun(["e2e/web-chat-open.ts"], harness)]))
  if (
    touched.some((f) =>
      /rove-web\/src\/(phone-return|layout|rail-view|rail-chrome|app\.tsx|bot-group|term-drafts|demo\/)|rove-web\/src\/(bots\/bot-phone|rail\/(rail-chrome|phone-return)|shell\/workspace-view)|rove-ui\/src\/phone|e2e\/web-bot-return/.test(
        f,
      ),
    )
  )
    jobs.push(job("web bot return", [chromium, bun(["e2e/web-bot-return.ts"], harness)]))
  if (
    touched.some((f) =>
      /rove-web\/src\/(app\.tsx|shell\/(phone-tabs|workspace-view|layout|nav-history|back-swipe)|ui\/(phone|composer)|rail\/rail-phone|inbox\/inbox-page|panels\/panel-layout|new-session\/|terminal\/composer\/term-key-row|demo\/)|rove-ui\/src\/(chat-composer|segmented|tabs|follow-viewport)\.|e2e\/web-(phone-tabs|phone-taps|back-swipe)/.test(
        f,
      ),
    )
  )
    jobs.push(job("web phone tabs", [chromium, bun(["e2e/web-phone-tabs.ts"], harness)]))
  if (
    touched.some((f) =>
      /rove-web\/src\/(gate-asks|term-composer|inbox-peek|bot-panel|demo\/)|e2e\/web-bot-asks/.test(f),
    )
  )
    jobs.push(job("web bot asks", [chromium, bun(["e2e/web-bot-asks.ts"], harness)]))
  if (
    touched.some((f) =>
      /rove-ui\/src\/(dialog|pull-down|sheet|menu|select|popover|confirm-inline)|rove-web\/src\/(ui\/(dialogs|overlay|controls\/(dialogs|confirm-inline))|bots-dialog|bots\/(bot-engine-picker|bot-look|new\/)|inbox\/gate-asks|ui\/phone\/bot-new|kanban\/issue|new-session\/new-session-menus)|e2e\/web-overlays/.test(
        f,
      ),
    )
  )
    jobs.push(job("web overlays", [chromium, bun(["e2e/web-overlays.ts"], harness)]))
  if (touched.some((f) => /rove-web\/src\/(rail\/rail-(view|archive|pick)|ui\/rail\.ts)|e2e\/web-rail-pick/.test(f)))
    jobs.push(job("web rail pick", [chromium, bun(["e2e/web-rail-pick.ts"], harness)]))
  if (
    touched.some((f) =>
      /rove-web\/src\/(rail\/(rail-drag|rail-row|move-mode)|lib\/(drop-settle|drag-pointer)|settings\/settings-engines)|e2e\/web-rail-drag/.test(
        f,
      ),
    )
  )
    jobs.push(job("web rail drag", [chromium, bun(["e2e/web-rail-drag.ts"], harness)]))
  if (
    touched.some((f) =>
      /rove-web\/src\/(app\.tsx|panels\/(panel-(layout|model|state|storage)|side-panel)|browser\/use-native-browser)|rove-ui\/src\/resize-grip|e2e\/web-panel-width/.test(
        f,
      ),
    )
  )
    jobs.push(job("web panel width", [chromium, bun(["e2e/web-panel-width.ts"], harness)]))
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
  return jobs
}
