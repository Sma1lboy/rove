#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { appendFileSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs"
import { hostname } from "node:os"
import { join } from "node:path"
import { collect } from "./walk-crashes.mjs"

const LIMIT_SECONDS = 900
const WALKS = { docs: "e2e/web-docs.ts", "browser-place": "e2e/web-browser-place.ts" }
const ORDERS = [
  ["old", "cut", "main"],
  ["cut", "main", "old"],
  ["main", "old", "cut"],
  ["old", "main", "cut"],
  ["cut", "old", "main"],
  ["main", "cut", "old"],
]
const out = process.env.WALK_OUT
const machine = `${process.env.JOB_NAME} ${process.env.RUNNER_NAME ?? hostname()}`

function kindOf(text) {
  const frames = [...text.matchAll(/^#\d+ (\S+?)\+(0x[0-9a-f]+)/gm)].map((m) => ({ lib: m[1], at: m[2] }))
  if (!frames.length) return "no stack"
  const [top] = frames
  const webkit = top.lib.includes("WPEWebKit")
  if (webkit && ["0x5f47119", "0x5f478b9", "0x5eb7bda"].includes(top.at)) return `+${top.at}`
  if (frames.length === 1) return `one frame ${top.lib}+${top.at}`
  if (frames.some((f) => /gallium|EGL_mesa/.test(f.lib))) return "driver"
  return `other ${top.lib}+${top.at}`
}

for (const round of JSON.parse(process.env.ROUNDS))
  for (const [index, [walk, file]] of Object.entries(WALKS).entries()) {
    if (!JSON.parse(process.env.WALKS).includes(walk)) continue
    const order = ORDERS[(round - 1 + index * 10) % 6]
    for (const [place, side] of order.entries()) {
      const id = `pair-${walk}-${round}-${side}`
      const shots = join(out, id)
      mkdirSync(shots, { recursive: true })
      const log = openSync(join(shots, "log.txt"), "w")
      const began = Date.now()
      const env = { ...process.env, ROVE_WALK_BROWSER: "webkit", ROVE_DOCS_SHOTS: shots, ROVE_FILES_SHOTS: shots }
      const { status, signal } = spawnSync("timeout", ["-k", "10", String(LIMIT_SECONDS), "bun", file], {
        cwd: join(side, "packages/rove-harness"),
        env,
        stdio: ["ignore", log, log],
      })
      const text = readFileSync(join(shots, "log.txt"), "utf8")
      const ended = !signal && (status === 0 || (status === 1 && /\d+ failed/.test(text)))
      const { stacks, bare, off } = await collect(shots, Math.ceil(began / 1000))
      const kinds = {}
      for (const one of stacks) kinds[kindOf(one.text)] = (kinds[kindOf(one.text)] ?? 0) + 1
      if (bare) kinds["no stack"] = (kinds["no stack"] ?? 0) + bare
      const row = {
        pair: `${walk}-${round}`,
        machine,
        side,
        order: place + 1,
        commit: process.env[side.toUpperCase()],
        ended,
        status: status ?? signal,
        seconds: Math.round((Date.now() - began) / 1000),
        dumpsOff: off,
        crashes: stacks.length + bare,
        kinds,
      }
      console.log(`PAIR ${JSON.stringify(row)}`)
      appendFileSync(join(out, "pairs.jsonl"), `${JSON.stringify(row)}\n`)
      if (!ended) writeFileSync(join(shots, "not-ended.txt"), text.split("\n").slice(-40).join("\n"))
    }
  }
