import { describe, expect, test } from "bun:test"
import { cardTextStream, cardsAsText, readCard } from "@sma1lboy/rove-core/cards/cards.ts"
import { parsePartialJson } from "@sma1lboy/rove-core/cards/partial-json.ts"
import { renderToStaticMarkup } from "react-dom/server"
import { chartScale } from "../src/cards/chart-card.tsx"
import { MarkdownView } from "../src/markdown-view.tsx"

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

  test("the scale always includes zero and lands on round steps", () => {
    expect(chartScale([3, 1024])).toEqual({ min: 0, max: 1500, ticks: [0, 500, 1000, 1500] })
    expect(chartScale([-4, 9]).min).toBe(-5)
    expect(chartScale([]).max).toBeGreaterThan(0)
  })
})
