import { afterAll, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { BridgeClient } from "../src/bridge.ts"
import { locale } from "../src/i18n/index.ts"
import { lastReply, remember } from "../src/lib/remembered.ts"
import { AppModel } from "../src/model.ts"
import { PageNav } from "../src/mods/pages-host.tsx"
import { createStore } from "../src/store.ts"

const before = globalThis.localStorage
afterAll(() => void Object.assign(globalThis, { localStorage: before }))

const leaked = Reflect.get(globalThis, "window")
Reflect.deleteProperty(globalThis, "window")
const { UsageChips } = await import("../src/usage/usage-view.tsx")
if (leaked !== undefined) Reflect.set(globalThis, "window", leaked)

const stored = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  },
})

const offline = () =>
  ({
    conn: createStore({ state: "connecting", hello: null, failures: 0 }),
    onOpen: () => () => {},
    on: () => () => {},
    request: () => new Promise(() => {}),
  }) as unknown as BridgeClient

test("after a reload the rail paints the last mods and quota before the bridge answers", () => {
  const earlier = offline()
  remember(earlier, "builtinMods.list", undefined, { mods: [{ id: "kanban", installed: true }] })
  remember(
    earlier,
    "usage.get",
    {},
    {
      usage: [{ vendor: "claude", name: "Claude", windows: [{ kind: "week", label: "7d", percent: 81 }] }],
    },
  )
  remember(earlier, "diff.file", { path: "a" }, "big")

  locale.set("en")
  const model = new AppModel(offline())
  const rail = renderToStaticMarkup(
    <>
      <PageNav model={model} />
      <UsageChips model={model} />
    </>,
  )
  expect(rail).toContain("Kanban")
  expect(rail).toContain("Claude")
  expect(rail).toContain('aria-busy="true"')
  expect(lastReply(model, "diff.file", { path: "a" })).toBeUndefined()
})
