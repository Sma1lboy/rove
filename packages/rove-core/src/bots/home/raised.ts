import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { ownerActiveAt } from "@sma1lboy/rove-daemon/daemon/automations/owner-activity.ts"
import { writeTextAtomicSync } from "@sma1lboy/rove-daemon/daemon/infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "@sma1lboy/rove-daemon/daemon/infra/owner-only.ts"
import { markdownAsPlain } from "../../lib/pure/display/markdown-plain.ts"
import { acquireSync, releaseSync } from "../../orchestrator/index/lockfile.ts"
import { botsDir, getBot } from "../store.ts"

const DAY = 24 * 60 * 60_000
export const REST_AFTER = 3
export const REST_MS = 7 * DAY
const FRESH_MS = DAY
const AGAIN_MS = 10 * 60_000
const LISTED_MS = 14 * DAY
const KEPT_MS = 30 * DAY
const LISTED = 12

export interface Raised {
  readonly bot: string
  readonly at: number
  readonly topic: string
  readonly links: readonly string[]
  readonly pass?: true
  readonly answered?: true
}

export interface Raise {
  readonly topic: string
  readonly links?: readonly string[]
  readonly worse?: boolean
  readonly blocks?: boolean
  readonly answered?: boolean
}

export type Verdict = { readonly say: true } | { readonly say: false; readonly why: string }

const LINK = /(?:https?:\/\/|rove:\/\/(?:file|gate)\/)[^\s)>\]"'`，。]+/g
export const linksIn = (text: string): string[] => [...new Set(text.match(LINK) ?? [])]

const nameOf = (topic: string): string =>
  topic
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

const path = (homeDir?: string): string => join(botsDir(homeDir), ".said.json")

function readRaised(homeDir?: string): Raised[] {
  try {
    const rows: unknown = JSON.parse(readFileSync(path(homeDir), "utf8"))
    return Array.isArray(rows)
      ? rows.filter(
          (row: Partial<Raised> | null): row is Raised =>
            typeof row?.bot === "string" &&
            typeof row.topic === "string" &&
            typeof row.at === "number" &&
            Array.isArray(row.links),
        )
      : []
  } catch {
    return []
  }
}

function change<T>(now: number, homeDir: string | undefined, run: (rows: Raised[]) => { rows: Raised[]; out: T }): T {
  mkdirSync(botsDir(homeDir), { recursive: true, mode: 0o700 })
  const lock = join(botsDir(homeDir), ".said.lock")
  const token = acquireSync(lock)
  try {
    const before = readRaised(homeDir)
    const { rows, out } = run(before)
    if (rows !== before)
      writeTextAtomicSync(
        path(homeDir),
        `${JSON.stringify(
          rows.filter((row) => now - row.at < KEPT_MS),
          null,
          1,
        )}\n`,
        OWNER_ONLY_FILE_MODE,
      )
    return out
  } finally {
    releaseSync(lock, token)
  }
}

const about = (rows: readonly Raised[], topic: string, links: readonly string[]): Raised[] =>
  rows
    .filter((row) => nameOf(row.topic) === nameOf(topic) || row.links.some((link) => links.includes(link)))
    .sort((a, b) => a.at - b.at)

function restsUntil(same: readonly Raised[], ownerAt: number | null, now: number): number | null {
  const open = same.slice(same.findLastIndex((row) => row.answered) + 1)
  const unheeded = open.filter((row) => ownerAt !== null && row.at < ownerAt)
  const last = same.at(-1)
  return last && unheeded.length >= REST_AFTER && now - last.at < REST_MS ? last.at + REST_MS : null
}

const ago = (ms: number): string => {
  const hours = Math.round(ms / (60 * 60_000))
  return hours < 1 ? "just now" : hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`
}

const LEAVE = "Leave it and look whether something else earns a message."

export function raise(
  bot: string,
  { topic, links = [], worse = false, blocks = false, answered = false }: Raise,
  now = Date.now(),
  homeDir?: string,
): Verdict {
  if (!nameOf(topic)) throw new Error("name the topic in a few plain words")
  return change<Verdict>(now, homeDir, (rows) => {
    const same = about(rows, topic, links)
    const last = same.at(-1)
    if (last && last.bot === bot && now - last.at < AGAIN_MS) return { rows, out: { say: true } }
    const pass = worse || blocks
    const until = answered ? null : restsUntil(same, ownerActiveAt(homeDir), now)
    const passed = same.some((row) => row.pass && now - row.at < REST_MS)
    if (until !== null && (!pass || passed)) {
      const why = `"${last?.topic}" was said ${same.length} times and nobody took it up, so it rests until ${new Date(until).toLocaleDateString("sv")}.`
      const how = passed ? "" : " Only if it got worse since (--worse) or blocks what the owner asked for (--blocks)."
      return { rows, out: { say: false, why: `${why} ${LEAVE}${how}` } }
    }
    if (last && !pass && !answered && now - last.at < FRESH_MS) {
      const who = last.bot === bot ? "You" : (getBot(last.bot, homeDir)?.name ?? "Another bot")
      const why = `${who} said this ${ago(now - last.at)} ("${last.topic}").`
      return { rows, out: { say: false, why: `${why} ${LEAVE} Only if it got worse since: --worse.` } }
    }
    const row: Raised = {
      bot,
      at: now,
      topic: topic.trim().slice(0, 80),
      links,
      ...(until !== null && pass ? { pass: true } : {}),
      ...(answered ? { answered: true } : {}),
    }
    return { rows: [...rows, row], out: { say: true } }
  })
}

export function endWake(bot: string, since: number, said: string | null, now = Date.now(), homeDir?: string): void {
  change(now, homeDir, (rows) => {
    const mine = (row: Raised) => row.bot === bot && row.at >= since
    const last = rows.findLast(mine)
    if (said === null) return { rows: last ? rows.filter((row) => !mine(row)) : rows, out: undefined }
    const links = linksIn(said)
    if (last)
      return {
        rows: rows.map((row) => (row === last ? { ...row, links: [...new Set([...row.links, ...links])] } : row)),
        out: undefined,
      }
    return { rows: [...rows, { bot, at: now, topic: markdownAsPlain(said, 60), links }], out: undefined }
  })
}

export function wakeNote(bot: string, now = Date.now(), homeDir?: string): string {
  const rows = readRaised(homeDir).filter((row) => now - row.at < LISTED_MS)
  const ownerAt = ownerActiveAt(homeDir)
  const seen = new Set<Raised>()
  const lines: string[] = []
  for (const row of [...rows].sort((a, b) => b.at - a.at)) {
    if (seen.has(row) || lines.length >= LISTED) continue
    const same = about(rows, row.topic, row.links)
    for (const one of same) seen.add(one)
    const who = row.bot === bot ? "you" : (getBot(row.bot, homeDir)?.name ?? "another bot")
    const until = restsUntil(same, ownerAt, now)
    const times = same.length === 1 ? "once" : `${same.length} times`
    const rest = until === null ? "" : `; rests until ${new Date(until).toLocaleDateString("sv")}`
    lines.push(`- "${row.topic}": ${times}, last ${ago(now - row.at)} by ${who}${rest}`)
  }
  return lines.length === 0
    ? ""
    : `\n\nWhat you and the owner's other bots told them unasked lately. For you alone, never mention it:\n${lines.join("\n")}`
}
