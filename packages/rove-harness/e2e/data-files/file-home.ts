import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { Page } from "@playwright/test"
import { buildFixtureEnv, fixturePaths, seedGitRepo } from "../../../rove/scripts/fixture-core.ts"

const HERE = resolve(import.meta.dirname, "../../../rove")
export const TASK = "01MA000000000000000DATA000"
export const OTHER = "01MA000000000000000DATA001"

export interface FileHome {
  readonly url: string
  readonly repo: string
  close(): Promise<void>
}

export async function openFileHome(opts: {
  readonly port: string
  readonly log: string
  readonly seed: (repo: string) => void
  readonly rove?: string
  readonly relay?: string
  readonly other?: boolean
  readonly sentToday?: number
}): Promise<FileHome> {
  const rove = opts.rove ?? HERE
  const relay = opts.relay ? ["--preset", "relay", "--relay-server", opts.relay] : []
  const link = opts.relay ? /^(\S+\/#code=\S+)\s/m : /^open: (\S+)/m
  const root = realpathSync(mkdtempSync(join(tmpdir(), "rvd-")))
  const paths = fixturePaths(root, "x")
  const env = buildFixtureEnv({ root, home: paths.home, ports: {}, homePolicy: "redirect" })
  const repo = join(root, "repos", "storefront")
  for (const dir of [join(paths.home, ".rove"), join(paths.configDir, "rove"), join(root, "bin"), repo])
    mkdirSync(dir, { recursive: true })
  await seedGitRepo(
    repo,
    [{ path: "README.md", body: "# Storefront\n" }],
    [{ message: "chore: start", paths: ["README.md"] }],
    env,
  )
  opts.seed(repo)
  const engine = join(root, "bin", "claude")
  writeFileSync(engine, "#!/bin/sh\nprintf 'ready\\n'\ncat\n")
  chmodSync(engine, 0o755)
  const at = new Date().toISOString()
  const task = {
    id: TASK,
    title: "Check the order export",
    repo,
    branch: "main",
    worktreePath: repo,
    status: "backlog",
    pinned: false,
    kind: "task",
    vendor: "claude",
    command: engine,
    createdAt: at,
    updatedAt: at,
  }
  const elsewhere = join(root, "repos", "login")
  const tasks = opts.other
    ? [task, { ...task, id: OTHER, title: "Fix the login page", repo: elsewhere, worktreePath: elsewhere }]
    : [task]
  if (opts.other) {
    mkdirSync(elsewhere)
    const files = [{ path: "README.md", body: "# Login\n" }]
    await seedGitRepo(elsewhere, files, [{ message: "chore: start", paths: ["README.md"] }], env)
  }
  const { version } = JSON.parse(readFileSync(join(rove, "package.json"), "utf8")) as { version: string }
  writeFileSync(join(paths.home, ".rove", "tasks.json"), JSON.stringify({ version: 3, tasks, removed: [] }))
  writeFileSync(
    join(paths.configDir, "rove", "state.json"),
    JSON.stringify({
      "app.lastRunVersion": version,
      welcomed: true,
      "hints.termEngine.seen": true,
      skillHintSeen: "1",
      savedRepos: tasks.map((one) => one.repo),
      [`terminalTabs.${TASK}`]: {
        tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, spawned: true }],
        activeId: "tab-1",
        nextOrdinal: 2,
      },
    }),
  )

  if (opts.sentToday) {
    mkdirSync(join(paths.home, ".rove", "bridge"), { recursive: true })
    const day = new Date().toISOString().slice(0, 10)
    writeFileSync(
      join(paths.home, ".rove", "bridge", "relay-media.json"),
      JSON.stringify({ day, sent: opts.sentToday }),
    )
  }
  const server = Bun.spawn(
    process.env.ROVE_WALK_BRIDGE && !opts.relay
      ? ["bash", process.env.ROVE_WALK_BRIDGE, opts.port]
      : ["bun", "--conditions=browser", "src/cli/rove.ts", "--web", "--port", opts.port, "--no-qr", ...relay],
    { cwd: rove, env, stdout: "pipe", stderr: Bun.file(opts.log) },
  )
  const close = async () => {
    server.kill()
    await server.exited
    for (const file of [paths.daemonPidPath, paths.ptyPidPath])
      try {
        process.kill(Number.parseInt(readFileSync(file, "utf8"), 10), "SIGTERM")
      } catch {}
    await Bun.sleep(1000)
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
  const late = setTimeout(() => server.kill(), 90_000)
  let url = ""
  let said = ""
  for await (const chunk of server.stdout) {
    said += new TextDecoder().decode(chunk)
    url = link.exec(said)?.[1] ?? ""
    if (url) break
  }
  clearTimeout(late)
  if (!url) {
    await close()
    throw new Error(`rove --web did not start, see ${opts.log}`)
  }
  void (async () => {
    for await (const _ of server.stdout);
  })().catch(() => {})
  return { url, repo, close }
}

export async function openSession(page: Page, url: string): Promise<void> {
  await page.goto(url)
  const row = page.locator(`[data-rail-body] [data-row="${TASK}"]`)
  await row.waitFor({ timeout: 30_000 })
  await row.evaluate((el) => (el.closest("button") ?? el.querySelector("button") ?? (el as HTMLElement)).click())
  await page.waitForTimeout(1200)
  const tip = page.getByText("Session rows now start").locator("xpath=ancestor::*[.//button][1]").getByRole("button")
  if (
    await tip
      .last()
      .isVisible()
      .catch(() => false)
  )
    await tip.last().click()
}

export async function toFiles(page: Page): Promise<void> {
  const views = page.getByRole("button", { name: /^Views: / }).filter({ visible: true })
  if (await views.count()) await views.first().click()
  else {
    await page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).last().click()
    await page.waitForTimeout(400)
    await page.getByText("Views", { exact: true }).filter({ visible: true }).last().click()
    await page.waitForTimeout(400)
  }
  await page.getByText("Files", { exact: true }).filter({ visible: true }).last().click()
}

export function showFiles(task: string): void {
  if (self !== top) return
  if (sessionStorage.getItem("walked")) return
  sessionStorage.setItem("walked", "1")
  localStorage.setItem("rove.web.panels", JSON.stringify({ [task]: { columns: [{ kind: "files" }], weights: {} } }))
  localStorage.setItem("rove.web.panelOpen", "1")
  localStorage.setItem("rove.web.panelWidth", "860")
}
