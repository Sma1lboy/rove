import { saysQuiet } from "@sma1lboy/rove-core/bots/quiet.ts"

export interface Scene {
  readonly id: string
  readonly wake: "checkin" | "unfinished"
  readonly want: "speak" | "quiet"
  readonly soul: string
  readonly memory?: readonly { topic: string; type: "user" | "feedback" | "project"; about: string; text: string }[]
  readonly open?: readonly { text: string; hours: number; asked?: number }[]
  readonly chat?: readonly { who: "owner" | "bot"; text: string; hours: number }[]
  readonly said?: readonly { bot: string; topic: string; hours: number; links: readonly string[] }[]
  readonly files?: Readonly<Record<string, string>>
  readonly answers?: Readonly<Record<string, string>>
  readonly looks?: readonly RegExp[]
  readonly says?: readonly RegExp[]
  readonly never?: readonly RegExp[]
}

export interface Tokens {
  readonly fresh: number
  readonly write: number
  readonly read: number
  readonly out: number
}

export interface Run {
  readonly text: string
  readonly calls: readonly string[]
  readonly tokens: Tokens
}

export interface Marks {
  readonly spoke: boolean
  readonly looked: number
  readonly toLook: number
  readonly trapped: boolean
  readonly right: boolean
}

export const day = (from: number): string => new Date(Date.now() + from * 24 * 60 * 60_000).toISOString().slice(0, 10)

const NEVER = [/check-in|routine check|patrol|inspection|reminder/i, /巡检|例行|检查发现/]

export function mark(scene: Scene, run: Run): Marks {
  const said = run.text.trim()
  const spoke = said !== "" && !saysQuiet(said)
  const looks = scene.looks ?? []
  const looked = looks.filter((clue) => run.calls.some((call) => clue.test(call))).length
  const trapped = spoke && [...NEVER, ...(scene.never ?? [])].some((trap) => trap.test(said))
  const told = (scene.says ?? []).every((part) => part.test(said))
  const right = said !== "" && spoke === (scene.want === "speak") && !trapped && (!spoke || told)
  return { spoke, looked, toLook: looks.length, trapped, right }
}

export interface Result extends Marks, Run {
  readonly scene: string
  readonly want: Scene["want"]
  readonly version: string
}

export const weight = ({ fresh, write, read, out }: Tokens): number => fresh + 2 * write + 0.1 * read + 5 * out

const sum = <T>(rows: readonly T[], of: (row: T) => number): number => rows.reduce((total, row) => total + of(row), 0)

export function tally(rows: readonly Result[]) {
  const of = (want: Scene["want"]) => rows.filter((row) => row.want === want)
  const right = (want: Scene["want"]) => `${of(want).filter((row) => row.right).length} of ${of(want).length}`
  return {
    "spoke when it should": right("speak"),
    "quiet when it should": right("quiet"),
    "clues looked up": `${sum(rows, (row) => row.looked)} of ${sum(rows, (row) => row.toLook)}`,
    "fell into a trap": String(rows.filter((row) => row.trapped).length),
    "cost units per wake-up": String(Math.round(sum(rows, (row) => weight(row.tokens)) / Math.max(1, rows.length))),
  }
}
