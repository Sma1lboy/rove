import { type WidgetLayoutFile, widgetFace } from "@sma1lboy/rove-mod-sdk/contract"
import type { WidgetRow, WidgetsPayload } from "rove-bridge/protocol"

const LAYOUT: WidgetLayoutFile = {
  medium: {
    type: "stack",
    gap: 2,
    children: [
      {
        type: "stack",
        direction: "row",
        children: [
          { type: "text", text: "Garden", bold: true, tone: "accent" },
          { type: "spacer" },
          { type: "metric", value: "done", unit: "watered", size: "small", tone: "accent" },
        ],
      },
      {
        type: "stack",
        direction: "row",
        gap: 3,
        children: [
          { type: "progress", shape: "ring", value: "done", max: "total", label: "left", unit: "to go" },
          { type: "divider" },
          { type: "list", value: "plants" },
        ],
      },
    ],
  },
  small: {
    type: "stack",
    gap: 2,
    children: [
      { type: "symbol", name: "leaf", size: "title", tone: "accent" },
      { type: "metric", value: "left", unit: "to water", size: "large" },
      { type: "progress", value: "done", max: "total" },
    ],
  },
  lock: { type: "metric", value: "left", unit: "plants to water" },
}
const VALUES = { total: 5, done: 2, left: 3, plants: ["Mint", "Basil", "Lemon tree"] }
const OPEN = ["total", "done", "left"]

let kept: { ask: readonly string[]; lock: boolean } | null = null
let app = false
let readAt = Date.now()

function rows(): WidgetRow[] {
  const allowed = app ? (kept?.ask ?? []) : ["plants"]
  return [
    {
      widget: "demo.garden.today",
      mod: "Garden",
      title: "Plants today",
      scope: "demo",
      state: kept ? "on" : "off",
      ...(kept ? { id: "demo-garden" } : {}),
      ask: [{ name: "plants", label: "plant names" }],
      allowed,
      lockOn: kept?.lock ?? false,
      at: readAt,
      expiresAt: readAt + 3_600_000,
      home: widgetFace(LAYOUT, VALUES, ["small", "medium"], new Set([...OPEN, ...allowed])),
      lock: widgetFace(LAYOUT, VALUES, ["lock"], new Set(OPEN)),
    },
  ]
}

export function demoWidgets(op: string, args: Readonly<Record<string, unknown>>): WidgetsPayload | object {
  if (op === "widgets.subscribe") {
    app = args.app === true
    return { widgets: rows().filter((row) => args.preview === true || row.id) }
  }
  if (op === "widgets.allow") kept = { ask: args.ask as string[], lock: args.lock === true }
  if (op === "widgets.stop") kept = null
  if (op === "widgets.refresh") readAt = Date.now()
  const demo = Reflect.get(globalThis, "__roveDemo") as { push(event: string, data: unknown): void } | undefined
  if (op !== "widgets.unsubscribe") demo?.push("widgets", { widgets: rows() })
  return {}
}
