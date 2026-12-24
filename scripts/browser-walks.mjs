#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { collect, countText } from "./walk-crashes.mjs"

const LIST = fileURLToPath(new URL("../packages/rove-harness/e2e/walks.tsv", import.meta.url))
const HARNESS = "packages/rove-harness"
const UNKNOWN_SECONDS = 120
const SHARD_SECONDS = 540
const LIMIT_SECONDS = 900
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

export function resultOf({ status, signal, text }) {
  if (status === 0) return "ok"
  const crashed = text.includes("THE BROWSER CRASHED") ? ", the browser crashed during a step" : ""
  return `${status === 124 ? `stopped after ${LIMIT_SECONDS} s` : `failed (${signal ?? status})`}${crashed}`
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

async function run() {
  const out = process.env.WALK_OUT
  const rows = ["| walk | run | result | seconds | browser crashes |", "|---|---|---|---|---|"]
  let failed = 0
  for (const { name, run, command } of JSON.parse(process.env.WALKS)) {
    const id = `${name}.${run}`
    const shots = join(out, id)
    mkdirSync(shots, { recursive: true })
    const log = openSync(join(shots, "log.txt"), "w")
    const began = Date.now()
    const env = { ...process.env }
    for (const key of ["ROVE_DOCS_SHOTS", "ROVE_FILES_SHOTS", "ROVE_FILE_BACK_SHOTS", "ROVE_BACK_SWIPE_SHOTS"])
      env[key] = shots
    const { status, signal } = spawnSync(
      "timeout",
      ["-k", "10", String(LIMIT_SECONDS), "bash", "-c", command.replaceAll("/tmp/shots", shots)],
      { cwd: HARNESS, env, stdio: ["ignore", log, log] },
    )
    const seconds = Math.round((Date.now() - began) / 1000)
    const text = withoutPaths(readFileSync(join(shots, "log.txt"), "utf8"), {
      workspace: process.cwd(),
      home: process.env.HOME,
    })
    const result = resultOf({ status, signal, text })
    if (status !== 0) {
      failed++
      console.log(`::group::${id} ${result}\n${text.split("\n").slice(-80).join("\n")}\n::endgroup::`)
    }
    const crashes = countText(await collect(shots, Math.ceil(began / 1000)))
    console.log(`${id} ${result} ${seconds}s, browser crashes: ${crashes}`)
    rows.push(`| ${name} | ${run} | ${result} | ${seconds} | ${crashes} |`)
  }
  summary(rows.join("\n"))
  process.exitCode = failed ? 1 : 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await (process.argv[2] === "run" ? run() : plan())
