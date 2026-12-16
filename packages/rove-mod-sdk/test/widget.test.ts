import { describe, expect, it } from "vitest"
import {
  type WidgetField,
  type WidgetLayoutFile,
  readWidgetOutput,
  validateWidgetLayout,
  widgetFace,
} from "../src/contract.ts"

const FIELDS: WidgetField[] = [
  { name: "left", type: "number", visibility: "lock" },
  { name: "total", type: "number", visibility: "home" },
  { name: "items", type: "list", visibility: "ask" },
  { name: "due", type: "date", visibility: "lock" },
]
const COLORS = { background: "#1a3fc4", text: "#ffffff", accent: "#ffd54a" }
const metric = { type: "metric", value: "left" }
const stack = (...children: unknown[]) => ({ type: "stack", children })
const refusal = (layout: unknown): string => {
  const read = validateWidgetLayout(layout, FIELDS)
  return read.ok ? "accepted" : read.error
}
const layoutOf = (raw: unknown): WidgetLayoutFile => {
  const read = validateWidgetLayout(raw, FIELDS)
  if (!read.ok) throw new Error(read.error)
  return read.value
}

describe("validateWidgetLayout", () => {
  it.each([
    ["no Home Screen size", { lock: metric }, /needs `small` or `medium`/],
    ["an unknown size", { small: metric, huge: metric }, /unknown key "huge"/],
    [
      "text too close to its background",
      { colors: { ...COLORS, text: "#2a4fd4" }, small: metric },
      /colors\.text: too close/,
    ],
    ["a colour that is not one", { colors: { ...COLORS, accent: "red" }, small: metric }, /colors\.accent/],
    ["a red that may vanish on its own background", { colors: COLORS, small: { ...metric, tone: "error" } }, /tone/],
    ["a swapped panel with no colours to swap", { small: { ...stack(metric), fill: "solid" } }, /fill/],
    [
      "more rows than the size holds",
      { small: stack(metric, { type: "list", value: "items", max: 4 }) },
      /from 1 to 3/,
    ],
    ["an unknown piece", { small: { type: "html", text: "x" } }, /unknown piece "html"/],
    ["a link", { small: { ...metric, url: "https://example.com" } }, /unknown key "url"/],
    ["an undeclared field", { small: { type: "metric", value: "secret" } }, /"secret" is not a declared field/],
    ["a field of the wrong type", { small: { type: "metric", value: "items" } }, /needs a number field/],
    ["more than 24 pieces", { small: stack(...Array(24).fill(metric)) }, /more than 24 pieces/],
    ["five levels", { small: stack(stack(stack(stack(metric)))) }, /deeper than 4/],
    ["a Home Screen field on the Lock Screen", { small: metric, lock: { type: "metric", value: "total" } }, /"lock"/],
    ["three Lock Screen lines", { small: metric, lock: stack(metric, metric, metric) }, /fits 2 lines/],
    ["a size that only holds what starts switched off", { small: { type: "list", value: "items" } }, /nothing is left/],
    [
      "a Lock Screen empty state decided by a title",
      { small: metric, lock: metric, empty: { when: "items", lock: metric } },
      /empty\.lock/,
    ],
  ])("refuses %s", (_name, layout, reason) => {
    expect(refusal(layout)).toMatch(reason)
  })
})

describe("readWidgetOutput", () => {
  const out = (over: object) => JSON.stringify({ left: 1, total: 2, items: [], due: "2027-05-01", ...over })

  it("keeps a row's note, and reads a row without one as plain text", () => {
    const read = readWidgetOutput(
      out({
        items: [
          { text: "QA", note: "To do" },
          { text: "Docs", note: "" },
        ],
      }),
      FIELDS,
    )
    expect(read.ok && read.value.items).toEqual([{ text: "QA", note: "To do" }, "Docs"])
    expect(readWidgetOutput(out({ items: [{ text: "QA", url: "x" }] }), FIELDS)).toMatchObject({ ok: false })
  })

  it("cuts long titles and lists, and reads a bare date as that day here", () => {
    const read = readWidgetOutput(out({ items: ["a\tb\n c", "长".repeat(60), ...Array(7).fill("x")] }), FIELDS)
    expect(read).toEqual({
      ok: true,
      value: {
        left: 1,
        total: 2,
        items: ["a b c", `${"长".repeat(47)}…`, ...Array(6).fill("x")],
        due: new Date(2027, 4, 1).getTime(),
      },
    })
  })

  it.each([
    ["something that is not JSON", "3 left", /not one JSON object/],
    ["an undeclared field", out({ path: "/Users/me" }), /`path` is not a declared field/],
    ["a missing field", JSON.stringify({ left: 1 }), /`total` is missing/],
    ["a wrong type", out({ left: "1" }), /`left`: must be a number/],
    ["more than 4 KiB", out({ items: ["x".repeat(5000)] }), /more than 4096 bytes/],
  ])("refuses %s", (_name, text, reason) => {
    const read = readWidgetOutput(text, FIELDS)
    expect(read.ok ? "accepted" : read.error).toMatch(reason)
  })
})

describe("widgetFace", () => {
  const file = layoutOf({
    medium: stack({
      type: "stack",
      direction: "row",
      children: [metric, { type: "divider" }, { type: "list", value: "items" }],
    }),
    lock: metric,
    empty: { when: "left", medium: { type: "text", text: "All done" } },
  })
  const values = { left: 2, total: 5, items: ["Pick up parcel"], due: 0 }

  it("gives the Lock Screen no colours", () => {
    const file = layoutOf({ colors: COLORS, small: metric, lock: metric })
    expect(widgetFace(file, { left: 1 }, ["small"], new Set(["left"])).colors).toEqual(COLORS)
    expect(widgetFace(file, { left: 1 }, ["lock"], new Set(["left"])).colors).toBeUndefined()
  })

  it("leaves a field that is not allowed out of both the layout and the values", () => {
    const face = widgetFace(file, values, ["small", "medium"], new Set(["left", "total", "due"]))
    expect(JSON.stringify(face)).not.toMatch(/items|parcel|divider/)
    expect(face.values).toEqual({ left: 2 })
    expect(face.layouts.medium).toEqual(stack({ type: "stack", direction: "row", children: [metric] }))
  })

  it("swaps in the empty layout per size, and keeps the normal one where there is none", () => {
    const all = new Set(FIELDS.map((f) => f.name))
    const face = widgetFace(file, { ...values, left: 0 }, ["medium", "lock"], all)
    expect(face.layouts).toEqual({ medium: { type: "text", text: "All done" }, lock: metric })
  })
})
