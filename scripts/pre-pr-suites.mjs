import { join } from "node:path"
import { packagesToTest, touchedAreas } from "./pre-pr-checks.mjs"

export const WINDOWS_HARNESS = ["test/pty-session-lifecycle.test.ts", "test/pty-sidecar-shutdown.test.mjs"]

export function buildHeavyJobs({ root, touched, manifests, job, bun, harnessJob, packageTestJob, bashPath }) {
  const rove = join(root, "packages", "rove")
  const harness = join(root, "packages", "rove-harness")
  const areas = touchedAreas(touched)
  const harnessTests =
    process.platform === "win32"
      ? WINDOWS_HARNESS
      : ["test/pty-session-lifecycle.test.ts", "test/pty-tree-lifecycle.test.mjs", "test/pty-sidecar-shutdown.test.mjs"]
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
      bun(["x", "vitest", "run", "--passWithNoTests", "--minWorkers=1", "--maxWorkers=8"], rove),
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
            "--maxWorkers=4",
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
    harnessJob(harnessTests),
    job("visual ground truth", [
      bun(["x", "playwright", "install", "chromium"], harness),
      bun(["run", "visual"], harness),
    ]),
    job("built CLI carries weixin", [bun(["packages/rove/dist/cli/rove.js", "weixin", "--help"])]),
    job("built CLI carries lark", [bun(["packages/rove/dist/cli/rove.js", "lark", "--help"])]),
    ...packagesToTest(touched, manifests).map((name) => packageTestJob(name, manifests)),
  ]
  if (areas.docs) jobs.push(job("docs site build", [bun(["run", "--filter", "@sma1lboy/rove-docs", "build"])]))
  if (areas.ios)
    jobs.push(
      job("iOS color guard", [
        { cmd: bashPath(), args: ["scripts/lint-colors.sh"], cwd: join(root, "packages", "rove-ios") },
      ]),
    )
  return jobs
}
