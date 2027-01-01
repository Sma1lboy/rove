import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { APP, makeBundle } from "../scripts/bundle.ts"
import { sleep, until } from "./app.ts"
import type { Report } from "./report.ts"
import { alive, clear, newRoot } from "./roots.ts"

const children = (pid: number): number[] =>
  spawnSync("pgrep", ["-P", String(pid)], { encoding: "utf8" })
    .stdout.split("\n")
    .filter(Boolean)
    .map(Number)
    .flatMap((child) => [child, ...children(child)])

async function startAs(report: Report, language: string, rove: string) {
  const root = newRoot("start")
  mkdirSync(`${root}/Library/Logs`, { recursive: true })
  const app = Bun.spawn([`${APP}/Contents/MacOS/rove-mygo`, "-AppleLanguages", `(${language})`], {
    env: { HOME: root, PATH: "/usr/bin:/bin", LANG: `${language.replace("-", "_")}.UTF-8`, ROVE_MYGO_BIN: rove },
    stdout: "ignore",
    stderr: Bun.file(`${root}/stderr`),
  })
  const log = () => {
    try {
      return readFileSync(`${root}/Library/Logs/Rove MyGo Preview.log`, "utf8")
    } catch {
      return ""
    }
  }
  try {
    await until("the server's process", () => children(app.pid).length > 0)
    await sleep(6000)
    const family = children(app.pid)
    const running = alive(app.pid)
    app.kill("SIGTERM")
    await Promise.race([app.exited, sleep(8000)])
    const remaining = () => [app.pid, ...family].filter(alive)
    await until("the processes to end", () => !remaining().length, 5000).catch(() => {})
    const left = remaining()
    const errors = log()
      .split("\n")
      .filter((line) => /script error|panic|fatal/i.test(line))
    if (app.exitCode) errors.unshift(...readFileSync(`${root}/stderr`, "utf8").split("\n").slice(0, 12))
    const fine = running && !left.length && !errors.length
    const detail = `${family.length} child processes, ${left.length} left after quitting`
    report.add(`start: the packed app in ${language}`, fine, [detail, ...errors.slice(0, 12)].join("\n    "))
    for (const pid of left) process.kill(pid, "SIGKILL")
  } finally {
    clear(root)
  }
}

export async function checkStart(report: Report, url: string) {
  await makeBundle()
  const root = newRoot("rove")
  const rove = `${root}/rove`
  writeFileSync(rove, `#!/bin/sh\necho "open: ${url}"\nexec sleep 600\n`, { mode: 0o755 })
  try {
    await startAs(report, "zh-Hans", rove)
    await startAs(report, "en", rove)
  } finally {
    clear(root)
  }
}
