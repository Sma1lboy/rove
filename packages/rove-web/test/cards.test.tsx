import { describe, expect, test } from "bun:test"
import { MAX_WIDGET_SOURCE, cardTextStream, cardsAsText, readCard } from "@sma1lboy/rove-core/cards/cards.ts"
import { parsePartialJson } from "@sma1lboy/rove-core/cards/partial-json.ts"
import { renderToStaticMarkup } from "react-dom/server"
import { chartScale, xLabels } from "../src/cards/chart-card.tsx"
import { WIDGET_MAX_HEIGHT, widgetSaid } from "../src/cards/widget-card.tsx"
import { MarkdownView } from "../src/transcript/markdown-view.tsx"

const body = JSON.stringify({
  title: "Builds",
  type: "bar",
  x: "day",
  rows: [
    { day: "Mon", builds: 12, failures: 2 },
    { day: "Tue", builds: 15, failures: 1 },
  ],
})
const reply = `Here it is.\n\n\`\`\`rove-chart\n${body}\n\`\`\`\n\nDone.`
const html = (source: string): string => renderToStaticMarkup(<MarkdownView cards source={source} />)

describe("chat cards", () => {
  test("every prefix of a card's JSON reads as the values that have arrived, never as an error", () => {
    let rows = 0
    for (let cut = 1; cut <= body.length; cut++) {
      const value = parsePartialJson(body.slice(0, cut)) as { rows?: unknown[] } | undefined
      expect(value === undefined || typeof value === "object").toBe(true)
      const seen = value?.rows?.length ?? 0
      expect(seen).toBeGreaterThanOrEqual(rows)
      rows = seen
    }
    expect(rows).toBe(2)
    expect(parsePartialJson('{"title":"Bui')).toEqual({ title: "Bui" })
    expect(parsePartialJson('{"rows":[{"a":1},{"a":2,"b')).toEqual({ rows: [{ a: 1 }, { a: 2 }] })
  })

  test("a chart block in a reply is drawn as a card with its series, and copies as a table", () => {
    const out = html(reply)
    expect(out).toContain('data-card="chart"')
    expect(out).toContain("Builds")
    expect(out).not.toContain("rove-chart")
    expect(out).not.toContain("&quot;rows&quot;")
    expect(cardsAsText(reply)).toBe(
      "Here it is.\n\n**Builds**\n\n| day | builds | failures |\n| --- | --- | --- |\n| Mon | 12 | 2 |\n| Tue | 15 | 1 |\n\nDone.",
    )
  })

  test("while the block is still being written the card's frame is up from the opener on, with no raw JSON", () => {
    const start = reply.indexOf("```")
    const end = reply.lastIndexOf("```")
    for (let cut = start + 1; cut < end; cut++) {
      const out = html(reply.slice(0, cut))
      expect(out).not.toContain("<pre")
      if (cut >= start + "```rove-chart".length) expect(out).toContain("data-card-live")
    }
    expect(html(reply.slice(0, start + 5))).toBe(html("Here it is."))
  })

  test("a closed block with bad data is shown as written with one line saying why, and other code is untouched", () => {
    for (const bad of ['{"rows": [', '{"title": "no rows"}', '{"rows": [{"day": "Mon"}]}']) {
      const out = html(`\`\`\`rove-chart\n${bad}\n\`\`\``)
      expect(out).toContain("<pre")
      expect(out).not.toContain("data-card")
      expect(cardsAsText(`\`\`\`rove-chart\n${bad}\n\`\`\``)).toContain(bad)
    }
    expect(html("```ts\nconst a = 1\n```")).toContain("<pre")
    const asUser = renderToStaticMarkup(<MarkdownView source={reply} />)
    expect(asUser).toContain("<pre")
    expect(asUser).not.toContain("data-card")
    expect(readCard("chart", '{"rows":[{"d":"a","v":1}', true)).toMatchObject({ card: { rows: [{ x: "a" }] } })
    expect(readCard("chart", '{"rows":[{"d":"a","v":1}')).toBeNull()
  })

  test("a terminal gets the card as a table once its fence closes, and everything else as it arrives", () => {
    for (const size of [1, 7, 4096]) {
      const seen: string[] = []
      const stream = cardTextStream((text) => seen.push(text))
      const text = `Hi \`x\`\n\`\`\`ts\ncode\n\`\`\`\n${reply}`
      for (let at = 0; at < text.length; at += size) stream.push(text.slice(at, at + size))
      stream.end()
      expect(seen.join("")).toBe(`Hi \`x\`\n\`\`\`ts\ncode\n\`\`\`\n${cardsAsText(reply)}`)
    }
    const seen: string[] = []
    const stream = cardTextStream((text) => seen.push(text))
    stream.push('```rove-chart\n{"rows": [')
    expect(seen).toEqual([])
    stream.end()
    expect(seen.join("")).toBe('```rove-chart\n{"rows": [')
  })

  test("steps and a draft are drawn from their data, fill in while streaming, and read as text elsewhere", () => {
    const steps = JSON.stringify({
      title: "Ship",
      steps: [
        { title: "Branch", text: "Run `git switch -c x`." },
        { title: "Test", text: "bun test" },
      ],
    })
    const draft = JSON.stringify({
      title: "Reply",
      variants: [
        { label: "Short", subject: "Friday", text: "Hi,\nOK." },
        { label: "Long", text: "Hi,\nOK then." },
      ],
      send: { via: "lark", to: "Dana" },
    })
    const stepsHtml = html(`\`\`\`rove-steps\n${steps}\n\`\`\``)
    expect(stepsHtml).toContain('data-card="steps"')
    expect(stepsHtml).toContain("Branch")
    expect(stepsHtml).toContain("<code")
    const draftHtml = html(`\`\`\`rove-draft\n${draft}\n\`\`\``)
    expect(draftHtml).toContain('data-card="draft"')
    expect(draftHtml).toContain("Friday")
    expect(draftHtml).not.toContain("Dana")
    for (const [kind, body] of [
      ["steps", steps],
      ["draft", draft],
    ] as const) {
      for (let cut = 0; cut < body.length; cut++) {
        const out = html(`\`\`\`rove-${kind}\n${body.slice(0, cut)}`)
        expect(out).toContain("data-card-live")
        expect(out).not.toContain("<pre")
      }
      expect(html(`\`\`\`rove-${kind}\n{"title": "nothing in it"}\n\`\`\``)).toContain("<pre")
    }
    expect(cardsAsText(`\`\`\`rove-steps\n${steps}\n\`\`\``)).toBe(
      "**Ship**\n\n1. **Branch**\n   Run `git switch -c x`.\n2. **Test**\n   bun test",
    )
    expect(cardsAsText(`\`\`\`rove-draft\n${draft}\n\`\`\``)).toBe(
      "**Reply**\n\n**Short**\n\nSubject: Friday\n\n> Hi,\n> OK.\n\n**Long**\n\n> Hi,\n> OK then.",
    )
    expect(readCard("draft", '{"variants":[{"text":"x"}],"send":{"via":"email","to":"a"}}')).toMatchObject({
      card: { send: null },
    })
  })

  test("a widget is a sandboxed frame from its first tag, and what the frame says back is capped", async () => {
    const source =
      '<rove-title>Loan</rove-title>\n<rove-slider name="a" label="Amount" value="5" unit="$"></rove-slider>\n<rove-value name="m" label="Monthly"></rove-value>\n<script>rove.compute((v) => ({ m: v.a }))</script>'
    const out = html(`\`\`\`rove-widget\n${source}\n\`\`\``)
    expect(out).toContain('sandbox="allow-scripts"')
    expect(out).toContain('src="/widget-frame.html"')
    expect(out).not.toContain("rove-slider")
    expect(out).not.toContain("<button")
    for (let cut = 0; cut < source.length; cut += 3) {
      const live = html(`\`\`\`rove-widget\n${source.slice(0, cut)}`)
      expect(live).toContain("data-card-live")
      expect(live).not.toContain("<pre")
    }
    expect(html('```rove-widget\n<div onclick="x()">no blocks</div>\n```')).toContain("<pre")
    expect(html(`\`\`\`rove-widget\n<rove-title>${"x".repeat(MAX_WIDGET_SOURCE)}</rove-title>\n\`\`\``)).toContain(
      "<pre",
    )
    expect(cardsAsText(`\`\`\`rove-widget\n${source}\n\`\`\``)).toBe(
      "**Loan**\n\n- Amount: 5 $\n- Monthly: (worked out in the Rove chat)",
    )
    const frame = await Bun.file(new URL("../public/widget-frame.html", import.meta.url)).text()
    expect(frame).toContain(`content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:;`)
    expect(widgetSaid({ rove: "other" })).toBeNull()
    expect(widgetSaid("x")).toBeNull()
    const said = widgetSaid({
      rove: "widget",
      height: 99_999,
      send: { label: "L".repeat(500), text: "T".repeat(9000) },
    })
    expect(said?.height).toBe(WIDGET_MAX_HEIGHT)
    expect(said?.send?.label.length).toBe(60)
    expect(said?.send?.text.length).toBe(2000)
    expect(widgetSaid({ rove: "widget", height: -5, send: { label: "Go", text: " " } })).toMatchObject({
      height: 0,
      send: null,
    })
  })

  test("a card that cannot be drawn says why", () => {
    expect(html('```rove-draft\n{"title":"x","versions":[{"name":"a","text":"b"}]}\n```')).toContain(
      "`variants` is missing",
    )
    expect(html('```rove-chart\n{"rows":[{"day":"Mon"}]}\n```')).toContain("nothing in `rows` has the fields it needs")
    expect(html('```rove-chart\n{"rows":[]}\n```')).toContain("`rows` is empty")
    expect(html("```rove-steps\n{oops\n```")).toContain("not valid JSON")
    expect(html("```rove-widget\n<p>hi</p>\n```")).toContain("no widget blocks")
  })

  test("a location request is a card that asks, and reads as one line of text where it cannot be pressed", () => {
    const block = '```rove-location\n{"reason": "To find coffee near you."}\n```'
    const out = html(block)
    expect(out).toContain('data-card="location"')
    expect(out).toContain("To find coffee near you.")
    expect(cardsAsText(block)).toMatch(
      /^To find coffee near you\.\n\nSharing a location needs Rove's web page or app\./,
    )
    expect(cardsAsText(block, "去网页里允许")).toBe("To find coffee near you.\n\n去网页里允许")
    expect(html("```rove-location\n[]\n```")).toContain("<pre")
  })

  test("a diagram grows layer by layer, reads as an outline elsewhere, and says what is missing", () => {
    const body = JSON.stringify({
      title: "Stack",
      layers: [
        { title: "Model", text: "Thinks" },
        { items: [{ title: "Run", text: "Shell" }, { title: "Find" }] },
        { title: "Output" },
      ],
    })
    const out = html(`\`\`\`rove-diagram\n${body}\n\`\`\``)
    expect(out).toContain('data-card="diagram"')
    for (const word of ["Model", "Thinks", "Run", "Find", "Output"]) expect(out).toContain(word)
    let seen = 0
    for (let cut = 0; cut < body.length; cut++) {
      const live = html(`\`\`\`rove-diagram\n${body.slice(0, cut)}`)
      expect(live).toContain("data-card-live")
      expect(live).not.toContain("<pre")
      const now = ["Model", "Run", "Output"].filter((word) => live.includes(word)).length
      expect(now).toBeGreaterThanOrEqual(seen)
      seen = now
    }
    expect(cardsAsText(`\`\`\`rove-diagram\n${body}\n\`\`\``)).toBe(
      "**Stack**\n\n1. Model: Thinks\n2.\n   - Run: Shell\n   - Find\n3. Output",
    )
    expect(html('```rove-diagram\n{"title":"x","boxes":[]}\n```')).toContain("`layers` is missing")
    const tall = { layers: Array.from({ length: 13 }, (_, i) => ({ title: `Layer ${i + 1}` })) }
    expect(html(`\`\`\`rove-diagram\n${JSON.stringify(tall)}\n\`\`\``)).toContain("Layer 13")
  })

  test("a chart, steps or draft over its limit says how much it left out", () => {
    const row = (i: number) =>
      Object.fromEntries([["x", `r${i}`], ...Array.from({ length: 8 }, (_, k) => [`s${k}`, i])])
    const chart = { rows: Array.from({ length: 503 }, (_, i) => row(i)) }
    const out = html(`\`\`\`rove-chart\n${JSON.stringify(chart)}\n\`\`\``)
    expect(out).toContain("Rows not shown: 3")
    expect(out).toContain("Series not shown: 2")
    const steps = { steps: Array.from({ length: 23 }, (_, i) => ({ title: `Step ${i + 1}` })) }
    expect(html(`\`\`\`rove-steps\n${JSON.stringify(steps)}\n\`\`\``)).toContain("Steps not shown: 3")
    const draft = { variants: Array.from({ length: 5 }, (_, i) => ({ label: `V${i}`, text: "hi" })) }
    expect(html(`\`\`\`rove-draft\n${JSON.stringify(draft)}\n\`\`\``)).toContain("Versions not shown: 2")
    expect(html('```rove-steps\n{"steps":[{"title":"a"}]}\n```')).not.toContain("not shown")
  })

  test("the scale always includes zero and lands on round steps", () => {
    expect(chartScale([3, 1024])).toEqual({ min: 0, max: 1500, ticks: [0, 500, 1000, 1500] })
    expect(chartScale([-4, 9]).min).toBe(-5)
    expect(chartScale([]).max).toBeGreaterThan(0)
  })

  test("x labels never touch, keep the first and last, and stay inside the plot", () => {
    for (const n of [1, 2, 8, 40, 500]) {
      for (const width of [220, 270, 700]) {
        const picks = xLabels(n, width, 40)
        expect(picks[0]?.i).toBe(0)
        expect(picks.at(-1)?.i).toBe(n - 1)
        for (const [k, pick] of picks.entries()) {
          expect(pick.at).toBeGreaterThanOrEqual(20)
          expect(pick.at).toBeLessThanOrEqual(width - 20)
          if (k) expect(pick.at - (picks[k - 1]?.at ?? 0)).toBeGreaterThanOrEqual(48)
        }
      }
    }
  })
})
