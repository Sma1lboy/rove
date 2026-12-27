#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process"
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const LIMIT_MS = 5 * 60_000
const DONE = new Set(["pass", "fail", "skip", "todo"])
const self = fileURLToPath(import.meta.url)

export default class Unfinished {
  names = new Map()

  onCollected(files = []) {
    const add = (task, name) => {
      if (task.type !== "suite") this.names.set(task.id, name)
      for (const child of task.tasks ?? []) add(child, `${name} > ${child.name}`)
      if (task.type !== "suite") this.note(task.id, task.result?.state)
    }
    for (const file of files) {
      this.names.set(file.id, file.name)
      this.note(file.id, DONE.has(file.result?.state) ? file.result.state : "run")
      add(file, file.name)
    }
  }

  onTaskUpdate(packs) {
    for (const [id, result] of packs) this.note(id, result?.state)
  }

  note(id, state) {
    const name = this.names.get(id)
    if (name && state) appendFileSync(process.env.ROVE_UNIT_SHARD_NOTES, `${JSON.stringify([name, state])}\n`)
  }
}

export function unfinished(notes) {
  const last = new Map(
    notes
      .split("\n")
      .filter((line) => line.endsWith("]"))
      .map((line) => JSON.parse(line)),
  )
  return [...last].filter(([, state]) => !DONE.has(state)).map(([name]) => name)
}

function run(args, limitMs) {
  const dir = mkdtempSync(join(tmpdir(), "rove-unit-shard-"))
  const notes = join(dir, "notes")
  appendFileSync(notes, "")
  const reporters = ["default", ...(process.env.GITHUB_ACTIONS ? ["github-actions"] : []), self]
  const child = spawn("bun", ["x", "vitest", "run", ...args, ...reporters.map((r) => `--reporter=${r}`)], {
    detached: true,
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, ROVE_UNIT_SHARD_NOTES: notes },
  })
  const stop = () => {
    try {
      process.kill(-child.pid, "SIGKILL")
    } catch (err) {
      console.log(`could not stop the tests: ${err}`)
    }
    child.unref()
    end(1)
  }
  const timer = setTimeout(() => {
    const names = unfinished(readFileSync(notes, "utf8"))
    console.log(`\n::error::unit tests were still running after ${limitMs / 1000} s and were stopped`)
    console.log(
      `Not finished:\n${names.map((name) => `  ${name}`).join("\n") || "  nothing had started, or all had ended"}`,
    )
    const ps = spawnSync("ps", ["-eo", "pid,ppid,stat,etime,pcpu,rss,args"], { encoding: "utf8", timeout: 20_000 })
    console.log(`Processes:\n${(ps.stdout ?? "").replace(/^(.{260}).*$/gm, "$1")}`)
    stop()
  }, limitMs)
  let ended = false
  function end(code) {
    if (ended) return
    ended = true
    clearTimeout(timer)
    rmSync(dir, { recursive: true, force: true })
    process.exitCode = code
  }
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, stop)
  child.on("error", (err) => {
    console.error(err)
    end(1)
  })
  child.on("exit", (code) => end(code ?? 1))
}

if (process.argv[1] === self) run(process.argv.slice(2), Number(process.env.ROVE_UNIT_SHARD_LIMIT_MS) || LIMIT_MS)
