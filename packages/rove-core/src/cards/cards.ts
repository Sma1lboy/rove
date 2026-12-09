import { parsePartialJson } from "./partial-json.ts"

export const CARD_FENCE = "rove-"
const MAX_ROWS = 500
const MAX_SERIES = 6
const MAX_STEPS = 20
const MAX_VARIANTS = 3

export type ChartCard = {
  readonly title: string
  readonly type: "line" | "bar"
  readonly x: string
  readonly unit: string
  readonly series: readonly string[]
  readonly rows: readonly { readonly x: string; readonly values: readonly (number | null)[] }[]
  readonly moreRows: number
  readonly moreSeries: number
}

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "")
const cell = (v: string): string => v.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ")
const table = (head: readonly string[], rows: readonly (readonly string[])[]): string =>
  [head, head.map(() => "---"), ...rows].map((row) => `| ${row.map(cell).join(" | ")} |`).join("\n")

function readChart(raw: unknown): ChartCard | null {
  if (!isObject(raw) || !Array.isArray(raw.rows)) return null
  const all = raw.rows.filter(isObject)
  const rows = all.slice(0, MAX_ROWS)
  const first = rows[0]
  if (!first) return null
  const x = typeof raw.x === "string" && raw.x in first ? raw.x : (Object.keys(first)[0] ?? "")
  const series: string[] = []
  const named = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (key === x || typeof row[key] !== "number" || named.has(key)) continue
      named.add(key)
      if (series.length < MAX_SERIES) series.push(key)
    }
  }
  if (series.length === 0) return null
  return {
    title: str(raw.title),
    type: raw.type === "bar" ? "bar" : "line",
    x,
    unit: str(raw.unit),
    series,
    moreRows: all.length - rows.length,
    moreSeries: named.size - series.length,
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

export type StepsCard = {
  readonly title: string
  readonly steps: readonly { readonly title: string; readonly text: string }[]
  readonly more: number
}

function readSteps(raw: unknown): StepsCard | null {
  if (!isObject(raw) || !Array.isArray(raw.steps)) return null
  const all = raw.steps.filter(isObject)
  const steps = all
    .slice(0, MAX_STEPS)
    .map((step) => ({ title: str(step.title), text: str(step.text) }))
    .filter((step) => step.title !== "" || step.text !== "")
  return steps.length > 0 ? { title: str(raw.title), steps, more: all.length - Math.min(all.length, MAX_STEPS) } : null
}

function stepsText(card: StepsCard): string {
  const body = card.steps
    .map((step, i) => {
      const text = step.text.replace(/\n/g, "\n   ")
      return `${i + 1}. ${step.title ? `**${step.title}**${text ? "\n   " : ""}` : ""}${text}`
    })
    .join("\n")
  return card.title ? `**${card.title}**\n\n${body}` : body
}

export const DRAFT_VIAS = ["lark", "weixin", "github"] as const
export type DraftVia = (typeof DRAFT_VIAS)[number]

export type DraftCard = {
  readonly title: string
  readonly variants: readonly { readonly label: string; readonly subject: string; readonly text: string }[]
  readonly send: { readonly via: DraftVia; readonly to: string } | null
  readonly more: number
}

function readDraft(raw: unknown): DraftCard | null {
  if (!isObject(raw) || !Array.isArray(raw.variants)) return null
  const all = raw.variants.filter(isObject)
  const variants = all
    .slice(0, MAX_VARIANTS)
    .map((v) => ({ label: str(v.label), subject: str(v.subject), text: str(v.text) }))
    .filter((v) => v.text !== "")
  if (variants.length === 0) return null
  const via = isObject(raw.send) ? DRAFT_VIAS.find((id) => id === (raw.send as Json).via) : undefined
  const to = isObject(raw.send) ? str(raw.send.to) : ""
  return {
    title: str(raw.title),
    variants,
    send: via && to ? { via, to } : null,
    more: all.length - Math.min(all.length, MAX_VARIANTS),
  }
}

function draftText(card: DraftCard): string {
  const body = card.variants
    .map((v, i) => {
      const head = card.variants.length > 1 ? `**${v.label || String.fromCharCode(65 + i)}**\n\n` : ""
      return `${head}${v.subject ? `Subject: ${v.subject}\n\n` : ""}${v.text.replace(/^/gm, "> ")}`
    })
    .join("\n\n")
  return card.title ? `**${card.title}**\n\n${body}` : body
}

export interface DiagramBox {
  readonly title: string
  readonly text: string
}
export interface DiagramCard {
  readonly title: string
  readonly arrows: boolean
  readonly layers: readonly (DiagramBox | { readonly items: readonly DiagramBox[] })[]
}

function readBox(raw: unknown): DiagramBox | null {
  if (!isObject(raw)) return null
  const box = { title: str(raw.title), text: str(raw.text) }
  return box.title !== "" || box.text !== "" ? box : null
}

function readDiagram(raw: unknown): DiagramCard | null {
  if (!isObject(raw) || !Array.isArray(raw.layers)) return null
  const layers: DiagramCard["layers"][number][] = []
  for (const layer of raw.layers) {
    if (isObject(layer) && Array.isArray(layer.items)) {
      const items = layer.items.flatMap((item) => readBox(item) ?? [])
      if (items.length > 0) layers.push({ items })
    } else {
      const box = readBox(layer)
      if (box) layers.push(box)
    }
  }
  return layers.length > 0 ? { title: str(raw.title), arrows: raw.arrows !== false, layers } : null
}

const boxLine = (box: DiagramBox): string => [box.title, box.text].filter(Boolean).join(": ")

function diagramText(card: DiagramCard): string {
  const body = card.layers
    .map((layer, i) =>
      "items" in layer
        ? `${i + 1}.\n${layer.items.map((item) => `   - ${boxLine(item)}`).join("\n")}`
        : `${i + 1}. ${boxLine(layer)}`,
    )
    .join("\n")
  return card.title ? `**${card.title}**\n\n${body}` : body
}

export const MAX_WIDGET_SOURCE = 16_000

export const WIDGET_BLOCKS = {
  "rove-title": "The widget's heading. Text inside the tag.",
  "rove-row": "Lays its children side by side; they wrap on a narrow screen.",
  "rove-slider": "Input. `name`, `label`, `min`, `max`, `step`, `value`, `unit`.",
  "rove-select": 'Input, one of a few. `name`, `label`, `value`, with `<option value="…">Label</option>` inside.',
  "rove-value": "Output, one number or short text. `name`, `label`, `unit`.",
  "rove-chart": "Output, a small chart of an array of numbers. `name`, `label`, `type` (`line` or `bar`), `unit`.",
  "rove-send":
    "A button under the widget, drawn by Rove. `label`. The owner's click sends the output named `send` into the chat as their message.",
} as const

export interface WidgetCard {
  readonly source: string
}

function readWidget(raw: unknown): WidgetCard | null {
  if (typeof raw !== "string" || raw.length > MAX_WIDGET_SOURCE) return null
  return /<rove-[a-z]+[\s>]/.test(raw) ? { source: raw } : null
}

const attr = (tag: string, name: string): string => new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1] ?? ""

function widgetText(card: WidgetCard): string {
  const title = /<rove-title[^>]*>([^<]*)</.exec(card.source)?.[1]?.trim()
  const lines: string[] = []
  for (const hit of card.source.matchAll(/<rove-(slider|select|value|chart)\b[^>]*>/g)) {
    const label = attr(hit[0], "label") || attr(hit[0], "name")
    const input = hit[1] === "slider" || hit[1] === "select"
    const value = [attr(hit[0], "value"), attr(hit[0], "unit")].filter(Boolean).join(" ")
    lines.push(input ? `- ${label}: ${value}` : `- ${label}: (worked out in the Rove chat)`)
  }
  return [title ? `**${title}**` : "", lines.join("\n")].filter(Boolean).join("\n\n")
}

const WIDGET_EXAMPLE = `<rove-title>Loan repayment</rove-title>
<rove-row>
  <rove-slider name="amount" label="Amount" min="10000" max="500000" step="10000" value="200000" unit="$"></rove-slider>
  <rove-slider name="years" label="Years" min="1" max="30" step="1" value="10"></rove-slider>
</rove-row>
<rove-slider name="rate" label="Rate" min="0" max="12" step="0.1" value="4.5" unit="%"></rove-slider>
<rove-row>
  <rove-value name="monthly" label="Monthly" unit="$"></rove-value>
  <rove-value name="interest" label="Total interest" unit="$"></rove-value>
</rove-row>
<rove-chart name="balance" label="Balance by year" type="line" unit="$"></rove-chart>
<rove-send label="Use these numbers"></rove-send>
<script>
rove.compute((v) => {
  const r = v.rate / 1200
  const n = v.years * 12
  const monthly = r === 0 ? v.amount / n : (v.amount * r) / (1 - (1 + r) ** -n)
  const balance = []
  let left = v.amount
  for (let m = 1; m <= n; m++) {
    left = left * (1 + r) - monthly
    if (m % 12 === 0) balance.push(Math.max(0, Math.round(left)))
  }
  return {
    monthly: Math.round(monthly),
    interest: Math.round(monthly * n - v.amount),
    balance,
    send: "Go with $" + v.amount + " over " + v.years + " years at " + v.rate + "%: $" + Math.round(monthly) + " a month.",
  }
})
</script>`

export type LocationCard = { readonly reason: string }

const LOCATION_NOTE =
  "Sharing a location needs Rove's web page or app. Open this chat there and choose Allow or Don't allow."

function readLocation(raw: unknown): LocationCard | null {
  return isObject(raw) ? { reason: str(raw.reason) } : null
}

function locationText(card: LocationCard, note = LOCATION_NOTE): string {
  return card.reason ? `${card.reason}\n\n${note}` : note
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
      '`rows` (required): one object per point, e.g. `{"day": "Mon", "builds": 12, "failures": 2}`. Every numeric key except the x key is drawn as its own series (at most 6; the rest are left out and the card says how many). At most 500 rows (the rest are left out and the card says how many).',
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
  steps: {
    use: "A procedure the owner follows one step at a time: a tutorial, a how-to, a release checklist. Three steps or more.",
    fields: [
      "`steps` (required): an array, in order, of `{ title, text }`. `title` is a few words. `text` is what to do, in Markdown (inline code, a short code block, a link). At most 20 steps (the rest are left out and the card says how many).",
      "`title`: one short line naming the whole procedure.",
    ],
    example: {
      title: "Ship a hotfix",
      steps: [
        { title: "Branch from the release tag", text: "Run `git switch -c hotfix/login v1.4.2`." },
        { title: "Fix and test", text: "Make the change, then run `bun test`. Every test must pass." },
        { title: "Open the pull request", text: "Push the branch and open a pull request against `release/1.4`." },
      ],
    },
    read: readSteps,
    text: stepsText,
  } satisfies CardSpec<StepsCard>,
  draft: {
    use: "Text the owner will send somewhere themselves: a message, an email, a pull request description, an issue. The owner reads it, picks a version, and copies or sends it.",
    fields: [
      "`variants` (required): one to three versions of the text (a fourth and beyond are left out and the card says so), each `{ label, subject, text }`. `text` is the exact text to send, with real line breaks written as `\\n`. `label` names the version in a couple of words (needed when there are two or more). `subject` only for something that has a subject line or a title.",
      "`title`: what this is a draft of, e.g. `Reply to Dana`.",
      '`send`: `{ "via": "lark" | "weixin" | "github", "to": "<who or where, in words the owner would recognise>" }`. Add it only when you could send this yourself through that connector and it is connected. The owner then gets a Send button; pressing it sends you a message asking you to send that version, and only then do you send it. Never send a draft before that message arrives.',
    ],
    example: {
      title: "Reply to Dana",
      variants: [
        { label: "Short", text: "Hi Dana,\nFriday works. I will send the agenda tomorrow.\nJackson" },
        {
          label: "With the plan",
          text: "Hi Dana,\nFriday works. I will send the agenda tomorrow; the draft covers pricing first, then the rollout dates.\nJackson",
        },
      ],
      send: { via: "lark", to: "Dana Lee" },
    },
    read: readDraft,
    text: draftText,
  } satisfies CardSpec<DraftCard>,
  diagram: {
    use: "A picture of how something is put together, read top to bottom: the layers of a system, the stages of a flow, what a thing is made of.",
    fields: [
      "`layers` (required): an array, top to bottom. Each one is either a single box `{ title, text }`, or a group of small items side by side `{ items: [{ title, text }, …] }`. `title` is a few words; `text` is one short line. Keep it to about 12 layers and 12 items in a group so it reads at a glance.",
      "`title`: one short line naming the diagram.",
      "`arrows`: `false` to leave out the arrow drawn between one layer and the next.",
      "That is all there is: no connecting lines, branches, nesting, icons or colours.",
    ],
    example: {
      title: "How a request is answered",
      layers: [
        { title: "Model", text: "Reasoning · Planning" },
        { title: "Harness", text: "Context · Tools · Permissions" },
        {
          items: [
            { title: "Execution", text: "Shell · Browser" },
            { title: "Retrieval", text: "Web · Files" },
            { title: "Memory", text: "Notes · Preferences" },
            { title: "Integrations", text: "GitHub · Lark" },
          ],
        },
        { title: "Output", text: "Text · Cards · Files" },
      ],
    },
    read: readDiagram,
    text: diagramText,
  } satisfies CardSpec<DiagramCard>,
  widget: {
    use: "A small calculator or what-if the owner plays with: they move a slider or pick an option and the numbers and chart follow. Only when the answer depends on inputs the owner will want to change; a fixed result is a chart or a sentence.",
    fields: [
      "This card is the one exception to JSON: the block holds a short HTML fragment made only of the tags below, plus one `<script>`. Any other tag, attribute, style or event handler is dropped.",
      ...Object.entries(WIDGET_BLOCKS).map(([tag, what]) => `\`<${tag}>\`: ${what}`),
      "`<script>`: one call, `rove.compute((v) => ({ … }))`. `v` holds every input by `name` (a number for a slider, the option's value for a select). Return an object with every output by `name`, plus `send` when there is a `<rove-send>`. It runs again on every change.",
      "The script is plain calculation: no page, no network, no storage, no timers. It must return within a second.",
      "Write the tags in the order the owner should read them, script last: each block is drawn as it arrives, and the script starts when the block is complete.",
      `At most ${MAX_WIDGET_SOURCE} characters.`,
      "Say the headline result in a sentence beside the widget: outside this chat only the inputs and their starting values are shown.",
    ],
    example: WIDGET_EXAMPLE,
    read: readWidget,
    text: widgetText,
  } satisfies CardSpec<WidgetCard>,
  location: {
    use: "Asking the owner where they are right now: the owner sees a card with Allow and Don't allow, and you learn nothing until they press one. This card is the only way to get their location; you cannot read it yourself. Ask only when the answer really depends on where they are (something nearby, the weather, their time zone, getting somewhere) and this conversation has not already told you. Never ask just in case.",
    fields: [
      "`reason`: one short sentence, in the owner's language, saying what you will use it for.",
      "End your turn after the card. The answer arrives as the owner's next message: latitude, longitude, accuracy and time zone, or a line saying it was not shared. That message is all you get; nothing is stored.",
      "With a location: answer what they asked, then add one or two suggestions that fit the place. Look up places or weather with the tools you already have.",
      "Without one: carry on as someone who does not know where they are, and do not ask again in this conversation unless they bring it up.",
      "Outside this chat (a connector such as Lark or WeChat, or a terminal) the card cannot be pressed. Say in one line that sharing a location needs Rove's web page or app, and continue without it.",
    ],
    example: { reason: "To find coffee shops within walking distance of you." },
    read: readLocation,
    text: locationText,
  } satisfies CardSpec<LocationCard>,
} as const

export type CardKind = keyof typeof CARDS
export type CardData =
  | { readonly kind: "chart"; readonly card: ChartCard }
  | { readonly kind: "steps"; readonly card: StepsCard }
  | { readonly kind: "draft"; readonly card: DraftCard }
  | { readonly kind: "diagram"; readonly card: DiagramCard }
  | { readonly kind: "widget"; readonly card: WidgetCard }
  | { readonly kind: "location"; readonly card: LocationCard }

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
  if (kind === "widget") raw = partial ? body.replace(/\n\s*`{1,2}\s*$/, "") : body
  else if (partial) raw = parsePartialJson(body.replace(/\n\s*`{1,2}\s*$/, ""))
  else {
    try {
      raw = JSON.parse(body)
    } catch {
      return null
    }
  }
  const card = CARDS[kind].read(raw)
  return card ? ({ kind, card } as CardData) : null
}

export type CardProblem =
  | { readonly why: "json" | "long" | "blocks" }
  | { readonly why: "missing" | "empty" | "unusable"; readonly field: string }

const NEEDS = { chart: "rows", steps: "steps", draft: "variants", diagram: "layers" } as const

export function cardProblem(kind: CardKind, body: string): CardProblem {
  if (kind === "widget") return { why: body.length > MAX_WIDGET_SOURCE ? "long" : "blocks" }
  let raw: unknown
  try {
    raw = JSON.parse(body)
  } catch {
    return { why: "json" }
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { why: "json" }
  if (kind === "location") return { why: "json" }
  const field = NEEDS[kind]
  const list = (raw as Record<string, unknown>)[field]
  return { why: !Array.isArray(list) ? "missing" : list.length > 0 ? "unusable" : "empty", field }
}

export function cardText(data: CardData, locationNote?: string): string {
  if (data.kind === "chart") return chartText(data.card)
  if (data.kind === "steps") return stepsText(data.card)
  if (data.kind === "widget") return widgetText(data.card)
  if (data.kind === "location") return locationText(data.card, locationNote)
  if (data.kind === "diagram") return diagramText(data.card)
  return draftText(data.card)
}

const FENCED = new RegExp(`^(\`{3,})(${CARD_FENCE}[\\w-]+)[ \\t]*\\n([\\s\\S]*?)\\n\\1[ \\t]*$`, "gm")

export function cardsAsText(markdown: string, locationNote?: string): string {
  return markdown.replace(FENCED, (whole, _ticks: string, lang: string, body: string) => {
    const kind = cardKind(lang)
    const data = kind ? readCard(kind, body) : null
    return data ? cardText(data, locationNote) : whole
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
