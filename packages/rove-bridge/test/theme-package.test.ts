import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveThemeSlotHex } from "@sma1lboy/rove-core/theme/hex.ts"
import { loadUserThemes, scanUserThemes } from "@sma1lboy/rove-core/theme/loader.ts"
import { loadThemePackage } from "@sma1lboy/rove-core/theme/package/loader.ts"
import { prefsOps } from "../src/ops/prefs.ts"
import { type ThemePackagesReply, createThemePackageOps } from "../src/ops/theme-packages.ts"
import type { Args, BridgeApi, OpTable } from "../src/ops/types.ts"
import { bundleThemePackage, clearThemeBundleCache, serveThemeBundle } from "../src/theme-bundle.ts"

const api: BridgeApi = { verb: async () => ({}) as never, rpc: async () => ({}) as never }
const call = (table: OpTable, op: string, args: Args = {}) =>
  (table[op] as NonNullable<OpTable[string]>).run(args, { api })

function withTempDir(fn: (dir: string) => Promise<void> | void): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "rove-bridge-theme-"))
  return Promise.resolve(fn(dir)).finally(() => rmSync(dir, { recursive: true, force: true }))
}

afterEach(() => clearThemeBundleCache())

describe("theme package bundling & ops", () => {
  test("bundles custom TSX component with host React shim and serves it over HTTP", async () => {
    await withTempDir(async (root) => {
      const packDir = join(root, "ticket-pack")
      mkdirSync(join(packDir, "components"), { recursive: true })
      writeFileSync(
        join(packDir, "components", "Row.tsx"),
        `import { useState } from "react"
import { ui } from "@rove/theme"
export default function Row(props: { data: { title: string } }) {
  const [n] = useState(1)
  return <div data-n={n} data-has-btn={Boolean(ui.Button)}>{props.data.title}</div>
}
`,
      )
      writeFileSync(
        join(packDir, "theme.json"),
        JSON.stringify({
          theme: { background: "#111110" },
          slots: { "rail.row": { component: "components/Row.tsx" } },
        }),
      )

      const loaded = loadThemePackage(packDir, "ticket-pack")
      expect(loaded.ok).toBe(true)
      if (!loaded.ok) return

      const built = await bundleThemePackage(loaded.pack)
      expect(built.ok).toBe(true)
      if (!built.ok) return
      expect(built.code).toContain("__ROVE_THEME_HOST__")
      expect(built.code).toContain("rail.row")

      const res = await serveThemeBundle(new Request("http://127.0.0.1/themes/ticket-pack/bundle.js"), root)
      expect(res?.status).toBe(200)
      expect(res?.headers.get("Content-Type")).toContain("application/javascript")
      expect(res?.headers.get("Cache-Control")).toBe("no-store")
      const js = await res?.text()
      expect(js).toContain("rail.row")
    })
  })

  test("reports syntax errors in custom components and validation errors in theme.packages", async () => {
    await withTempDir(async (root) => {
      const brokenComp = join(root, "broken-tsx")
      mkdirSync(join(brokenComp, "components"), { recursive: true })
      writeFileSync(join(brokenComp, "components", "Bad.tsx"), "export default function Bad( { return <div /> }\n")
      writeFileSync(
        join(brokenComp, "theme.json"),
        JSON.stringify({
          theme: { background: "#111110" },
          slots: { "rail.row": { component: "components/Bad.tsx" } },
        }),
      )

      const badManifest = join(root, "bad-manifest")
      mkdirSync(badManifest, { recursive: true })
      writeFileSync(join(badManifest, "theme.json"), JSON.stringify({ theme: {}, unknownKey: 123 }))

      const ops = createThemePackageOps({
        loadState: () => ({ activeTheme: "bad-manifest" }),
        scan: () => scanUserThemes(root),
      })

      const listed = (await call(ops, "theme.packages")) as ThemePackagesReply
      // The stored name comes back even though that theme did not load, so the client can say why.
      expect(listed.active).toBe("bad-manifest")
      expect(listed.packs).toHaveLength(1)
      expect(listed.packs[0]?.id).toBe("broken-tsx")
      expect(listed.packs[0]?.bundleUrl).toBeNull()
      expect(listed.packs[0]?.bundleError?.file).toContain("Bad.tsx")
      expect(listed.errors).toHaveLength(1)
      expect(listed.errors[0]?.id).toBe("bad-manifest")
      expect(listed.errors[0]?.message).toContain('unknown key "unknownKey"')

      // HTTP endpoint returns 422 on bundle failure and 404 on unknown pack
      const badRes = await serveThemeBundle(new Request("http://127.0.0.1/themes/broken-tsx/bundle.js"), root)
      expect(badRes?.status).toBe(422)
      const missingRes = await serveThemeBundle(new Request("http://127.0.0.1/themes/no-such-pack/bundle.js"), root)
      expect(missingRes?.status).toBe(404)
    })
  })

  test("a package's palette reaches both clients; a broken one and a plain one sit beside it", async () => {
    const before = process.env.ROVE_HOME_DIR
    await withTempDir(async (home) => {
      process.env.ROVE_HOME_DIR = home
      const themes = join(home, ".rove", "themes")
      mkdirSync(join(themes, "cards"), { recursive: true })
      mkdirSync(join(themes, "broken"), { recursive: true })
      const palette = { theme: { background: { dark: "#0f1012", light: "#fafafa" } } }
      writeFileSync(join(themes, "cards", "theme.json"), JSON.stringify({ ...palette, layout: { frame: "cards" } }))
      writeFileSync(join(themes, "broken", "theme.json"), JSON.stringify({ ...palette, layout: { frame: "round" } }))
      writeFileSync(join(themes, "plain.json"), JSON.stringify({ theme: { background: "#222222" } }))

      // What the TUI registers at boot.
      const tui = Object.fromEntries(loadUserThemes().map((t) => [t.name, t.theme]))
      expect(Object.keys(tui).sort()).toEqual(["cards", "plain"])
      expect(resolveThemeSlotHex(tui.cards as never, "background", "light")).toBe("#fafafa")

      // What the web client paints from.
      const reply = (await call(prefsOps, "prefs.get")) as {
        themes: { name: string; dark: Record<string, string> }[]
      }
      const web = Object.fromEntries(reply.themes.map((t) => [t.name, t.dark.background]))
      expect(web.cards).toBe("#0f1012")
      expect(web.plain).toBe("#222222")
      expect(web.broken).toBeUndefined()
    }).finally(() => {
      if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
      else process.env.ROVE_HOME_DIR = before
    })
  })
})
