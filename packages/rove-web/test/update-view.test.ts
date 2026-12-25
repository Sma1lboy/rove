import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { BridgeClient } from "../src/bridge.ts"
import { installStep, maybeShowWhatsNew, notesVersion } from "../src/desktop/update-view.tsx"

test("the install steps follow the lines the installer prints", () => {
  const script = readFileSync(join(import.meta.dir, "../../../scripts/update.sh"), "utf8")
  expect(script).toContain("'%bUpdating %s")
  expect(script).toContain("'%b✓ %s")
  expect(installStep("banner\n")).toBe(0)
  expect(installStep("banner\nUpdating @sma1lboy/rove via npm...\n")).toBe(1)
  expect(installStep("Updating @sma1lboy/rove via npm...\n✓ 0.9.314 -> 0.9.319\n")).toBe(2)
})

test("a reconnect onto a newer build leaves what's new for the page that reloads onto it", () => {
  const saved = new Map<string, string>([["rove.whatsNewSeenVersion", "0.9.314"]])
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) },
  })
  const client = { request: () => new Promise(() => {}) } as unknown as BridgeClient
  maybeShowWhatsNew(client, "0.9.314")
  maybeShowWhatsNew(client, "0.9.319")
  Object.defineProperty(globalThis, "localStorage", before ?? { configurable: true, value: undefined })
  expect(saved.get("rove.whatsNewSeenVersion")).toBe("0.9.314")
})

test("a next build shows its own notes, since its stable release is not out yet; other builds show their release's", () => {
  expect(notesVersion("0.9.348-next.2012")).toBe("0.9.348-next.2012")
  expect(notesVersion("0.9.348")).toBe("0.9.348")
  expect(notesVersion("0.9.348-nightly.20261224")).toBe("0.9.348")
})
