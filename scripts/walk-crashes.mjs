#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, readdirSync, statfsSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"

const MAPS = join(process.env.RUNNER_TEMP ?? "/tmp", "maps")
const DUMPS_OFF = join(MAPS, "dumps-off")
const WATCHED = "WPEWebProcess"
const LOW_DISK_GB = 5
const DUMP_WAIT_SECONDS = 120

export const KNOWN_CRASH = {
  browser: "webkit-2311",
  packaged: "webkit-ubuntu-26.04.zip, WebKit 26.5",
  library: "libWPEWebKit-2.0.so.1",
  frames: ["2ec0c90", "2ec2c8f", "2ec3afc"],
  top: "5eb7bda",
}
const PAGE_GONE = /THE BROWSER CRASHED|Timeout \d+ms exceeded|has been closed|(?:Target|Page) crashed/

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

function ask(command, ...args) {
  return spawnSync(command, args, { encoding: "utf8", timeout: 60_000, maxBuffer: 64 * 1024 * 1024 }).stdout ?? ""
}

export function mapRows(text) {
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [span, mode, , , , ...path] = line.split(/\s+/)
      return `${span} ${mode} ${basename(path.join(" ")) || "no-file"}`
    })
}

export function placeOf(address, rows) {
  const places = rows.map((row) => {
    const [span, mode, ...name] = row.split(" ")
    const [low, high] = span.split("-").map((part) => BigInt(`0x${part}`))
    return { low, high, mode, name: name.join(" ") }
  })
  const base = (name) => places.filter((p) => p.name === name).reduce((a, p) => (p.low < a ? p.low : a), address)
  const found = places
    .filter((p) => p.low <= address && address < p.high)
    .map((p) => `${p.name}+0x${(address - base(p.name)).toString(16)}${p.mode.includes("x") ? "" : " (not code)"}`)
  return [...new Set(found)].sort().join(" or ") || "in no library seen"
}

export function crashText(info, rows) {
  const lines = info.split("\n").map((line) => line.trim())
  const about = lines.filter((line) => /^(Signal|Timestamp):/.test(line))
  const start = lines.findIndex((line) => line.startsWith("Stack trace of thread"))
  if (start < 0) return [...about, "no stack"].join("\n")
  const frames = []
  for (const line of lines.slice(start + 1)) {
    const frame = /^#(\d+)\s+0x([0-9a-f]+)\s+(\S+) \((.+) \+ 0x([0-9a-f]+)\)/.exec(line)
    if (!frame) break
    const [, number, address, symbol, library, offset] = frame
    const place = library === "n/a" ? placeOf(BigInt(`0x${address}`), rows) : `${basename(library)}+0x${offset}`
    frames.push(`#${number} ${place}${symbol === "n/a" ? "" : ` ${symbol}`}`)
  }
  return [...about, ...frames].join("\n")
}

export function withoutStack(kernel, stacks) {
  const known = new Set(stacks.map((one) => one.thread))
  const unmatched = kernel.filter((line) => {
    const thread = /\[(\d+)\]:? (?:segfault at|trap |general protection)/.exec(line)?.[1]
    return thread && !known.has(thread)
  })
  return Math.max(0, unmatched.length - stacks.filter((one) => !one.thread).length)
}

export function countText({ stacks, bare, off }) {
  const bareText = bare ? ` (${bare} without a stack)` : ""
  const storage = stacks.some(({ text }) => /^\w+NetworkProcess /.test(text)) ? ", the storage process crashed" : ""
  return `${stacks.length + bare}${bareText}${storage}${off ? ", dumps were turned off: do not trust this count" : ""}`
}

export function isKnownCrash(text) {
  const frames = text.split("\n").map((line) => /^#\d+ (\S+)/.exec(line)?.[1]?.replace(/(\.so\.\d+)[.\d]*\+/, "$1+"))
  const known = KNOWN_CRASH.frames.map((offset) => `${KNOWN_CRASH.library}+0x${offset}`)
  const seen = frames.filter(Boolean)
  if (seen.length === 1) return seen[0] === `${KNOWN_CRASH.library}+0x${KNOWN_CRASH.top}`
  return frames.some((_, at) => known.every((frame, i) => frames[at + i] === frame))
}

export const isDriverCrash = (text) => /^#\d+ (libgallium|libEGL_mesa)/m.test(text) && !/^#\d+ \S+ exit$/m.test(text)

const crashedAt = (text) => {
  const [, day, time] = /^Timestamp: \w+ (\S+) (\S+) UTC/m.exec(text) ?? []
  return day ? Date.parse(`${day}T${time}Z`) : Number.NaN
}

function causeOf(line, stacks) {
  const pid = /page process (\d+), still/.exec(line)?.[1]
  if (pid) return stacks.find((one) => one.pid === pid) ?? {}
  const seen = Date.parse(/seen at (\S+)\)/.exec(line)?.[1] ?? "")
  const before = stacks.filter((one) => crashedAt(one.text) <= seen)
  return before.sort((a, b) => crashedAt(b.text) - crashedAt(a.text))[0]
}

export function onlyKnownCrash({ log, stacks, bare, off, browsers }) {
  if (bare || off || !browsers.includes(KNOWN_CRASH.browser)) return false
  const known = stacks.filter((one) => isKnownCrash(one.text))
  const failed = log.split("\n").filter((line) => line.trimStart().startsWith("✗"))
  if (!failed.length || !failed.every((line) => PAGE_GONE.test(line))) return false
  const causes = failed.filter((line) => line.includes("THE BROWSER CRASHED")).map((line) => causeOf(line, stacks))
  if (causes.length && causes.every(Boolean))
    return causes.every((one) => known.includes(one) || (one.text && isDriverCrash(one.text)))
  return known.length > 0 && known.length === stacks.length
}

export function afterRerun(first, again) {
  const known = [...first.stacks, ...again.stacks].filter((one) => isKnownCrash(one.text)).length
  const what = known
    ? `WebKit's own compositor crash, ${known} time${known === 1 ? "" : "s"}`
    : "a crash in the graphics driver"
  const repeated = again.stacks.some((one) => isKnownCrash(one.text))
  const red = again.state === "red" || repeated
  const said = red ? `red, ${again.said}${repeated ? ", crashed the same way" : ""}` : again.said
  return { red, text: `${what}; run once more: ${said}` }
}

function rowsOf(pid) {
  try {
    return readFileSync(join(MAPS, `${pid}.txt`), "utf8").split("\n")
  } catch {
    return []
  }
}

export async function collect(out, since) {
  for (let i = 0; i < DUMP_WAIT_SECONDS && ask("pgrep", "-x", "systemd-coredum"); i++) await sleep(1000)
  const kernel = ask("sudo", "journalctl", "-k", "--no-pager", "--no-hostname", "--since", `@${since}`)
    .split("\n")
    .filter((line) => /segfault at|trap |general protection|oom|killed process/i.test(line))
  if (kernel.length) writeFileSync(join(out, "kernel.txt"), `${kernel.join("\n")}\n`)
  const cores = ask("sudo", "find", "/var/lib/systemd/coredump", "-type", "f", "-name", "core.*").split("\n")
  const stacks = []
  for (const core of cores.filter(Boolean)) {
    const pid = /\.(\d+)\.\d+(\.[a-z0-9]+)?$/.exec(core)?.[1]
    if (pid) {
      const info = ask("sudo", "coredumpctl", "info", pid, "--no-pager")
      const program = basename(/^\s*Executable: (.+)$/m.exec(info)?.[1] ?? "unknown")
      const text = `${program} ${pid}\n${crashText(info, rowsOf(pid))}\n`
      writeFileSync(join(out, `crash-${pid}.txt`), text)
      stacks.push({ text, pid, thread: /Stack trace of thread (\d+)/.exec(info)?.[1] })
    }
    ask("sudo", "rm", "-f", core)
  }
  for (const text of [...kernel, ...stacks.map((one) => one.text)]) console.log(text)
  return { stacks, bare: withoutStack(kernel, stacks), off: existsSync(DUMPS_OFF) }
}

async function watch() {
  mkdirSync(MAPS, { recursive: true })
  const seen = new Map()
  for (;;) {
    const { bavail, bsize } = statfsSync("/")
    if (bavail * bsize < LOW_DISK_GB * 1e9 && !existsSync(DUMPS_OFF)) {
      writeFileSync(DUMPS_OFF, "")
      ask("sudo", "sysctl", "-qw", "kernel.core_pattern=|/bin/false")
    }
    for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
      try {
        if (readFileSync(`/proc/${pid}/comm`, "utf8").trim() !== WATCHED) continue
        const rows = seen.get(pid) ?? new Set()
        const before = rows.size
        for (const row of mapRows(readFileSync(`/proc/${pid}/maps`, "utf8"))) rows.add(row)
        seen.set(pid, rows)
        if (rows.size > before) writeFileSync(join(MAPS, `${pid}.txt`), [...rows].join("\n"))
      } catch {}
    }
    await sleep(1000)
  }
}

async function tryOne() {
  const out = join(process.env.WALK_OUT, "try")
  mkdirSync(out, { recursive: true })
  const since = Math.floor(Date.now() / 1000)
  const { pid } = spawn("sleep", ["100"], { stdio: "ignore" })
  await sleep(1000)
  process.kill(pid, "SIGSEGV")
  await sleep(3000)
  const { stacks } = await collect(out, since)
  if (!stacks.some(({ text }) => /^sleep|^coreutils/.test(text) && /#0 \S+\+0x/.test(text)))
    throw new Error("a crash made on purpose left no stack: crashes on this machine would go unseen")
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await (process.argv[2] === "watch" ? watch() : tryOne())
