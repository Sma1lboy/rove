import { parsePartialJson } from "./partial-json.ts"

export const CARD_FENCE = "rove-"
const MAX_ROWS = 500
const MAX_SERIES = 6

export type ChartCard = {
  readonly title: string
  readonly type: "line" | "bar"
  readonly x: string
  readonly unit: string
  readonly series: readonly string[]
  readonly rows: readonly { readonly x: string; readonly values: readonly (number | null)[] }[]
}

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "")
const cell = (v: string): string => v.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ")
const table = (head: readonly string[], rows: readonly (readonly string[])[]): string =>
  [head, head.map(() => "---"), ...rows].map((row) => `| ${row.map(cell).join(" | ")} |`).join("\n")

function readChart(raw: unknown): ChartCard | null {
  if (!isObject(raw) || !Array.isArray(raw.rows)) return null
  const rows = raw.rows.filter(isObject).slice(0, MAX_ROWS)
  const first = rows[0]
  if (!first) return null
  const x = typeof raw.x === "string" && raw.x in first ? raw.x : (Object.keys(first)[0] ?? "")
  const series: string[] = []
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (key !== x && typeof row[key] === "number" && !series.includes(key) && series.length < MAX_SERIES) {
        series.push(key)
      }
    }
  }
  if (series.length === 0) return null
  return {
    title: str(raw.title),
    type: raw.type === "bar" ? "bar" : "line",
    x,
    unit: str(raw.unit),
    series,
    rows: rows.map((row) => ({
      x: str(row[x]),
      values: series.map((key) => {
        const v = row[key]
        return typeof v === "number" && Number.isFinite(v) ? v : null
      }),
    })),
  }
}

function chartText(card: ChartCard): string {
  const body = table(
    [card.x, ...card.series.map((name) => (card.unit ? `${name} (${card.unit})` : name))],
    card.rows.map((row) => [row.x, ...row.values.map((v) => (v === null ? "" : String(v)))]),
  )
  return card.title ? `**${card.title}**\n\n${body}` : body
}

type CardSpec<T> = {
  readonly use: string
  readonly fields: readonly string[]
  readonly example: unknown
  readonly read: (raw: unknown) => T | null
  readonly text: (card: T) => string
}

export const CARDS = {
  chart: {
    use: "Numbers over time or across categories: a trend, a comparison, a breakdown.",
    fields: [
      '`rows` (required): one object per point, e.g. `{"day": "Mon", "builds": 12, "failures": 2}`. Every numeric key except the x key is drawn as its own series (at most 6). At most 500 rows.',
      "`x`: the key that labels each point. Defaults to the first key of the first row.",
      '`type`: `"line"` (default) or `"bar"`.',
      "`title`: one short line above the chart.",
      '`unit`: what the numbers are, e.g. `"ms"` or `"$"`.',
    ],
    example: {
      title: "Builds this week",
      type: "bar",
      x: "day",
      rows: [
        { day: "Mon", builds: 12, failures: 2 },
        { day: "Tue", builds: 15, failures: 1 },
        { day: "Wed", builds: 9, failures: 0 },
      ],
    },
    read: readChart,
    text: chartText,
  } satisfies CardSpec<ChartCard>,
} as const

export type CardKind = keyof typeof CARDS
export type CardData = { readonly kind: "chart"; readonly card: ChartCard }

export const CARD_KINDS = Object.keys(CARDS) as CardKind[]

export function cardKind(lang: string): CardKind | null {
  const name = lang.startsWith(CARD_FENCE) ? lang.slice(CARD_FENCE.length) : ""
  return name in CARDS ? (name as CardKind) : null
}

export function cardLangPending(lang: string): boolean {
  return CARD_KINDS.some((kind) => `${CARD_FENCE}${kind}`.startsWith(lang))
}

export function readCard(kind: CardKind, body: string, partial = false): CardData | null {
  let raw: unknown
  if (partial) raw = parsePartialJson(body.replace(/\n\s*`{1,2}\s*$/, ""))
  else {
    try {
      raw = JSON.parse(body)
    } catch {
      return null
    }
  }
  const card = CARDS[kind].read(raw)
  return card ? { kind, card } : null
}

export function cardText(data: CardData): string {
  return CARDS[data.kind].text(data.card)
}

const FENCED = new RegExp(`^(\`{3,})(${CARD_FENCE}[\\w-]+)[ \\t]*\\n([\\s\\S]*?)\\n\\1[ \\t]*$`, "gm")

export function cardsAsText(markdown: string): string {
  return markdown.replace(FENCED, (whole, _ticks: string, lang: string, body: string) => {
    const kind = cardKind(lang)
    const data = kind ? readCard(kind, body) : null
    return data ? cardText(data) : whole
  })
}

export function cardTextStream(write: (text: string) => void): { push: (delta: string) => void; end: () => void } {
  const opener = `\`\`\`${CARD_FENCE}`
  let held = ""
  let lineStart = true
  const drain = (final: boolean): void => {
    while (held !== "") {
      const maybeCard = lineStart && (opener.startsWith(held.slice(0, opener.length)) || held.startsWith(opener))
      if (!maybeCard) {
        const nl = held.indexOf("\n")
        const out = nl < 0 ? held : held.slice(0, nl + 1)
        held = held.slice(out.length)
        lineStart = nl >= 0
        write(out)
        continue
      }
      const closed = /\n`{3,}[ \t]*(\n|$)/.exec(held)
      const done = closed && (closed[1] === "\n" || final)
      if (!done) {
        if (!final) return
        write(held)
        held = ""
        return
      }
      const end = (closed?.index ?? 0) + (closed?.[0].length ?? 0)
      const block = held.slice(0, end)
      held = held.slice(end)
      const text = cardsAsText(block.trimEnd())
      write(block.endsWith("\n") ? `${text}\n` : text)
      lineStart = block.endsWith("\n")
    }
  }
  return {
    push: (delta) => {
      held += delta
      drain(false)
    },
    end: () => {
      drain(true)
      lineStart = true
    },
  }
}
