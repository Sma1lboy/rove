import { expect, spyOn, test } from "bun:test"
import * as React from "react"
import type { ReactElement, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { BridgeClient } from "../src/bridge.ts"
import { AboutSection } from "../src/settings/settings-about.tsx"
import { DevSection } from "../src/settings/settings-dev.tsx"
import { createStore } from "../src/store.ts"

function recordingClient() {
  const sent: string[] = []
  const request = (op: string) => {
    sent.push(op)
    return Promise.withResolvers<never>().promise
  }
  return { client: { request, conn: createStore({}) } as unknown as BridgeClient, sent }
}

test("opening About checks for updates without a press", () => {
  const { client, sent } = recordingClient()
  const effects: React.EffectCallback[] = []
  Object.assign(globalThis, { window: { location: { hostname: "localhost" } } })
  const spy = spyOn(React, "useEffect").mockImplementation((effect) => void effects.push(effect))
  try {
    renderToStaticMarkup(<AboutSection client={client} />)
  } finally {
    spy.mockRestore()
    Reflect.deleteProperty(globalThis, "window")
  }
  for (const effect of effects)
    try {
      effect()
    } catch {}
  expect(sent.filter((op) => op === "update.check")).toHaveLength(1)
})

type Node = ReactElement<{ children?: ReactNode; settingId?: string; onClick?: () => void }>

function find(node: ReactNode, match: (el: Node) => boolean): Node | undefined {
  for (const child of React.Children.toArray(node)) {
    if (!React.isValidElement(child)) continue
    const el = child as Node
    const hit = match(el) ? el : find(el.props.children, match)
    if (hit) return hit
  }
}

test("one press on Restart restarts the daemon, with no confirm", () => {
  const { client, sent } = recordingClient()
  let tree: ReactNode
  function Page() {
    tree = DevSection({ client })
    return null
  }
  renderToStaticMarkup(<Page />)
  const row = find(tree, (el) => el.props.settingId === "dev.restart")
  find(row?.props.children, (el) => el.props.onClick !== undefined)?.props.onClick?.()
  expect(sent).toEqual(["daemon.restart"])
})
