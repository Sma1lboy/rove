#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const LIST = fileURLToPath(new URL("../packages/rove-harness/e2e/walks.tsv", import.meta.url))
const HARNESS = "packages/rove-harness"
const UNKNOWN_SECONDS = 120
const SHARD_SECONDS = Number(process.env.SHARD_SECONDS) || 540
const LIMIT_SECONDS = Number(process.env.LIMIT_SECONDS) || 600
const CRASHED = /Target crashed|Page crashed|browser itself crashed|browser has been closed/
const AGAIN_AFTER_A_CRASH = 2
export const MAX_REPEAT = 10

export function readWalks(text) {
  return text
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => {
      const [name, browser, needs, seconds, command] = line.split("\t")
      return { name, browser, needs: needs.split(" "), seconds: Number(seconds) || UNKNOWN_SECONDS, command }
    })
}

export function pick(walks, { only = "", browser = "all" }) {
  const wanted = new RegExp(only || ".")
  return walks.filter(
    (w) => wanted.test(w.name) && (browser === "all" || w.browser === browser || w.browser === "both"),
  )
}

export function shards(walks, repeat = 1) {
  const times = Math.min(MAX_REPEAT, Math.max(1, Math.floor(Number(repeat)) || 1))
  const runs = walks.flatMap((walk) => Array.from({ length: times }, (_, i) => ({ ...walk, run: i + 1 })))
  runs.sort((a, b) => b.seconds - a.seconds)
  const bins = []
  for (const run of runs) {
    const far = run.needs.includes("far")
    let bin = bins.find((b) => b.far === far && b.seconds + run.seconds <= SHARD_SECONDS)
    if (!bin) {
      bin = { far, seconds: 0, needs: new Set(), walks: [] }
      bins.push(bin)
    }
    bin.seconds += run.seconds
    for (const need of run.needs) bin.needs.add(need)
    bin.walks.push({ name: run.name, run: run.run, command: run.command })
  }
  return bins.map((b, i) => ({
    id: b.walks.length === 1 ? `${b.walks[0].name}-${b.walks[0].run}` : String(i + 1),
    needs: ` ${[...b.needs].join(" ")} `,
    walks: b.walks,
  }))
}

export async function walksForChange(touched, walks) {
  const { addWebWalks } = await import("./pre-pr-suites.mjs")
  const files = new Set(touched.filter((f) => /e2e\/[^/]+\.ts$/.test(f)).map((f) => f.slice(f.indexOf("e2e/"))))
  const waiting = []
  addWebWalks({
    touched,
    harness: HARNESS,
    site: "",
    bun: (args) => args,
    job: (_, commands) => async () => {
      for (const args of commands) if (args[0].startsWith("e2e/")) files.add(args[0])
      return true
    },
    add: (run) => waiting.push(run),
  })
  for (const run of waiting) await run()
  return walks.filter((w) => files.has(/e2e\/[^ ]+\.ts/.exec(w.command)?.[0]) && !w.needs.includes("far"))
}

function output(name, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
}

async function plan() {
  const all = readWalks(readFileSync(LIST, "utf8"))
  const { BASE, ONLY, BROWSER, REPEAT } = process.env
  let walks = pick(all, { only: ONLY, browser: BROWSER })
  if (BASE) {
    const diff = spawnSync("git", ["diff", "--name-only", `${BASE}...HEAD`], { encoding: "utf8" })
    if (diff.status !== 0) throw new Error(diff.stderr)
    walks = await walksForChange(diff.stdout.split("\n").filter(Boolean), all)
  } else if (walks.length === 0) throw new Error("no walk matches")
  const found = shards(walks, REPEAT)
  for (const s of found) console.log(`${s.id}:${s.needs}${s.walks.map((w) => `${w.name}#${w.run}`).join(" ")}`)
  output("shards", JSON.stringify(found))
  output("any", found.length > 0)
}

function run() {
  const out = process.env.WALK_OUT
  const rows = ["| walk | run | result | seconds |", "|---|---|---|---|"]
  let failed = 0
  const waiting = JSON.parse(process.env.WALKS)
  while (waiting.length) {
    const walk = waiting.shift()
    const { name, run, command } = walk
    const file = /e2e\/[^ ]+\.ts/.exec(command)?.[0]
    const id = `${name}.${run}`
    const shots = join(out, id)
    let result = "not in this commit"
    let seconds = 0
    if (!file || existsSync(join(HARNESS, file))) {
      mkdirSync(shots, { recursive: true })
      const log = openSync(join(shots, "log.txt"), "w")
      const began = Date.now()
      const env = { ...process.env }
      for (const key of ["ROVE_DOCS_SHOTS", "ROVE_FILES_SHOTS", "ROVE_FILE_BACK_SHOTS", "ROVE_BACK_SWIPE_SHOTS"])
        env[key] = shots
      const { status } = spawnSync(
        "timeout",
        ["-k", "10", String(LIMIT_SECONDS), "bash", "-c", command.replaceAll("/tmp/shots", shots)],
        {
          cwd: HARNESS,
          env,
          stdio: ["ignore", log, log],
        },
      )
      seconds = Math.round((Date.now() - began) / 1000)
      result = status === 0 ? "ok" : status === 124 ? `stopped after ${LIMIT_SECONDS} s` : `failed (${status})`
      const text = readFileSync(join(shots, "log.txt"), "utf8")
      if (CRASHED.test(text)) {
        result += ", the browser itself crashed"
        if (!walk.again)
          for (let i = 1; i <= AGAIN_AFTER_A_CRASH; i++)
            waiting.push({ ...walk, run: `${run}-again-${i}`, again: true })
      }
      if (status !== 0) {
        failed++
        console.log(`::group::${id} ${result}\n${text.split("\n").slice(-80).join("\n")}\n::endgroup::`)
      }
    }
    console.log(`${id} ${result} ${seconds}s`)
    rows.push(`| ${name} | ${run} | ${result} | ${seconds} |`)
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${rows.join("\n")}\n`)
  process.exitCode = failed ? 1 : 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await (process.argv[2] === "run" ? run() : plan())
