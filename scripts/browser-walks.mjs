#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { KNOWN_CRASH, afterRerun, collect, countText, onlyKnownCrash } from "./walk-crashes.mjs"

const LIST = fileURLToPath(new URL("../packages/rove-harness/e2e/walks.tsv", import.meta.url))
const HARNESS = "packages/rove-harness"
const UNKNOWN_SECONDS = 120
const SHARD_SECONDS = 540
const LIMIT_SECONDS = 900
export const MAX_REPEAT = 10

export function readWalks(text) {
  const [head, ...rows] = text
    .trim()
    .split("\n")
    .map((line) => line.split("\t"))
  return rows.map((row) => {
    const { name, browser, needs, seconds, steps, command } = Object.fromEntries(head.map((key, i) => [key, row[i]]))
    return {
      name,
      browser,
      needs: needs.split(" "),
      seconds: Number(seconds) || UNKNOWN_SECONDS,
      steps: Number(steps) || null,
      command,
    }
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
    bin.walks.push({ name: run.name, run: run.run, steps: run.steps, command: run.command })
  }
  return bins.map((b, i) => ({ id: String(i + 1), needs: ` ${[...b.needs].join(" ")} `, walks: b.walks }))
}

export function split(walks, has) {
  const here = []
  const missing = []
  for (const walk of walks) {
    const file = /e2e\/[^ ]+\.ts/.exec(walk.command)?.[0]
    if (!file || has(join(HARNESS, file))) here.push(walk)
    else missing.push(walk.name)
  }
  if (here.length === 0) throw new Error(`nothing to run: ${missing.length} walks match, none is in this commit`)
  return { here, missing }
}

export function stepsOf(text) {
  const line = [...text.matchAll(/^walk steps: (\d+) of (\d+), (\d+) skipped$/gm)].at(-1)
  return line ? { ran: Number(line[1]), planned: Number(line[2]), skipped: Number(line[3]) } : null
}

export function resultOf({ status, signal, text, floor = null, counts = true }) {
  const steps = stepsOf(text)
  if (status !== 0) {
    const crashed = text.includes("THE BROWSER CRASHED") ? ", the browser crashed during a step" : ""
    const why = status === 124 ? `stopped after ${LIMIT_SECONDS} s` : `failed (${signal ?? status})`
    return { state: "red", said: `${why}${crashed}`, steps }
  }
  const red = (said) => ({ state: "red", said, steps })
  if (!steps && !counts) return { state: "old", said: "old script, no step count", steps }
  if (!steps) return red("no step count in the log")
  if (steps.ran === 0) return red("0 steps ran")
  if (steps.ran < steps.planned) return red(`only ${steps.ran} of ${steps.planned} steps ran`)
  if (floor && steps.ran < floor) return red(`only ${steps.ran} steps ran, walks.tsv asks for ${floor}`)
  return { state: "ok", said: floor ? "ok" : "ok, no floor set", steps }
}

export function stepsText(steps, floor) {
  const least = floor ? `at least ${floor}` : "no floor"
  if (!steps) return `none counted (${least})`
  return `${steps.ran} of ${steps.planned} (${least}${steps.skipped ? `, ${steps.skipped} skipped` : ""})`
}

export function withoutPaths(text, { workspace, home }) {
  return text.replaceAll(workspace, ".").replaceAll(home, "~")
}

function output(name, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
}

function summary(text) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
}

async function plan() {
  const all = readWalks(readFileSync(LIST, "utf8"))
  const { ONLY, BROWSER, REPEAT } = process.env
  const walks = pick(all, { only: ONLY, browser: BROWSER })
  const { here, missing } = split(walks, (file) => existsSync(join(process.env.TESTED ?? ".", file)))
  if (missing.length) {
    const text = `${missing.length} of ${walks.length} walks are not in this commit and did not run: ${missing.join(", ")}`
    console.log(text)
    summary(text)
  }
  const found = shards(here, REPEAT)
  for (const s of found) console.log(`${s.id}:${s.needs}${s.walks.map((w) => `${w.name}#${w.run}`).join(" ")}`)
  output("shards", JSON.stringify(found))
}

export const stamped = (command, times) =>
  `set -o pipefail; { ${command}; } 2>&1 | tee >(perl -MPOSIX -ne '$| = 1; print strftime("%T ", gmtime), $_' > "${times}")`

async function walkOnce({ name, id, floor, command, counts }) {
  const shots = join(process.env.WALK_OUT, id)
  mkdirSync(shots, { recursive: true })
  const log = openSync(join(shots, "log.txt"), "w")
  const began = Date.now()
  const env = { ...process.env }
  for (const key of ["ROVE_DOCS_SHOTS", "ROVE_FILES_SHOTS", "ROVE_FILE_BACK_SHOTS", "ROVE_BACK_SWIPE_SHOTS"])
    env[key] = shots
  const { status, signal } = spawnSync(
    "timeout",
    [
      "-k",
      "10",
      String(LIMIT_SECONDS),
      "bash",
      "-c",
      stamped(command.replaceAll("/tmp/shots", shots), join(shots, "times.txt")),
    ],
    { cwd: HARNESS, env, stdio: ["ignore", log, log] },
  )
  const seconds = Math.round((Date.now() - began) / 1000)
  const text = withoutPaths(readFileSync(join(shots, "log.txt"), "utf8"), {
    workspace: process.cwd(),
    home: process.env.HOME,
  })
  const { state, said, steps } = resultOf({ status, signal, text, floor, counts })
  if (state === "red") console.log(`::group::${id} ${said}\n${text.split("\n").slice(-80).join("\n")}\n::endgroup::`)
  const crashes = await collect(shots, Math.ceil(began / 1000))
  const did = stepsText(steps, floor)
  console.log(`${id} ${said}, steps: ${did}, ${seconds}s, browser crashes: ${countText(crashes)}`)
  const row = (run) => `| ${name} | ${run} | ${said} | ${did} | ${seconds} | ${countText(crashes)} |`
  return { state, said, log: text, row, ...crashes }
}

async function run() {
  const rows = ["| walk | run | result | steps | seconds | browser crashes |", "|---|---|---|---|---|---|"]
  const old = []
  const loose = []
  const rerun = []
  let failed = 0
  const counts = existsSync(join(HARNESS, "e2e/steps.ts"))
  const list = counts ? readWalks(readFileSync(join(HARNESS, "e2e/walks.tsv"), "utf8")) : []
  const kept = join(process.env.HOME, ".cache/ms-playwright")
  const browsers = existsSync(kept) ? readdirSync(kept) : []
  for (const { name, run, steps, command } of JSON.parse(process.env.WALKS)) {
    const id = `${name}.${run}`
    const floor = list.find((walk) => walk.name === name)?.steps ?? steps
    const first = await walkOnce({ name, id, floor, command, counts })
    rows.push(first.row(run))
    if (first.state === "old") old.push(id)
    if (first.state === "ok" && !floor) loose.push(id)
    if (first.state !== "red") continue
    if (!onlyKnownCrash({ ...first, browsers })) {
      failed++
      continue
    }
    const again = await walkOnce({ name, id: `${id}.again`, floor, command, counts })
    rows.push(again.row(`${run}, again`))
    const { red, text } = afterRerun(first, again)
    if (red) failed++
    rerun.push(`${id}: ${text}`)
  }
  summary(rows.join("\n"))
  for (const [ids, what] of [
    [old, "old scripts without a step count, neither passed nor failed"],
    [loose, "passed without a floor in walks.tsv"],
  ])
    if (ids.length) {
      const text = `${ids.length} ${what}: ${ids.join(", ")}`
      console.log(`::warning::${text}`)
      summary(`\n${text}`)
    }
  if (rerun.length) {
    const text = [
      `Run once more because of a known crash in ${KNOWN_CRASH.browser} (${KNOWN_CRASH.packaged}):`,
      ...rerun,
    ]
    console.log(`::warning::${text.join(" ")}`)
    summary(`\n${text.join("\n- ")}`)
  }
  process.exitCode = failed ? 1 : 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await (process.argv[2] === "run" ? run() : plan())
