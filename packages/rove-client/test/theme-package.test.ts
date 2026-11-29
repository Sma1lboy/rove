import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { scanUserThemes } from "@sma1lboy/rove-core/theme/loader.ts"
import {
  THEME_PACKAGE_FILE,
  THEME_SLOTS,
  interpolateSlotTemplate,
  resolveEngineColors,
  validateThemePackage,
} from "@sma1lboy/rove-core/theme/package/index.ts"
import { loadThemePackage } from "@sma1lboy/rove-core/theme/package/loader.ts"

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "rove-theme-package-test-"))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const PALETTE = { defs: { warm: "#cc785c" }, theme: { background: "#111110", primary: "warm" } }

describe("validateThemePackage", () => {
  test("accepts a palette with layout, fields, tree, and component slots", () => {
    const res = validateThemePackage({
      description: "Card layout with engine-tinted task rows",
      author: "Rove",
      fontFamily: "Fira Code",
      defs: { warm: "#cc785c", cool: "rgb(97, 170, 242)" },
      theme: { background: { dark: "#111110", light: "#faf9f5" }, primary: "warm", info: "cool" },
      engineColors: { claude: { dark: "warm", light: "#b95d3e" }, codex: "cool" },
      layout: {
        frame: "cards",
        paneGap: 10,
        shellPadding: 10,
        radius: 12,
        radiusSm: 8,
        radiusXs: 4,
        density: "comfortable",
        railWidth: 280,
        borderStyle: "hairline",
        statusBar: "always",
      },
      slots: {
        "rail.row": {
          fields: ["title", "pr", "status"],
          secondaryFields: ["branch", "engine", "age"],
          surface: "engineTint",
          variant: "card",
        },
        "rail.footer": {
          tree: {
            type: "box",
            direction: "row",
            gap: 1,
            children: [{ type: "text", text: "Usage: {{usageSummary}}", tone: "muted" }],
          },
        },
        "panel.section": {
          component: "components/InspectorSection.tsx",
          export: "InspectorSection",
        },
        "status.bar": {
          hidden: true,
        },
      },
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.manifest.theme.primary).toBe("warm")
    expect(res.manifest.fontFamily).toBe("Fira Code")
    expect(res.manifest.layout?.frame).toBe("cards")
    expect(res.manifest.slots?.["rail.row"]?.secondaryFields).toEqual(["branch", "engine", "age"])
    expect(res.manifest.slots?.["panel.section"]?.export).toBe("InspectorSection")
  })

  test("rejects unknown keys at top-level, layout and slots with exact paths", () => {
    const res = validateThemePackage({
      ...PALETTE,
      colors: { tokens: { paper: "#000000" } },
      layout: { frame: "cards", unknownGap: 8 },
      slots: {
        "rail.row": { fields: ["title"], bogusProp: 1 },
        "rail.unknown": { hidden: true },
      },
    })

    expect(res.ok).toBe(false)
    if (res.ok) return
    expect(res.issues.map((i) => i.path).sort()).toEqual([
      "colors",
      "layout.unknownGap",
      "slots.rail.row.bogusProp",
      "slots.rail.unknown",
    ])
  })

  test("rejects a bad palette, out-of-range layout values, and bad slot specs", () => {
    const res = validateThemePackage({
      theme: { background: "rgb(300, 0, 0)" },
      engineColors: { claude: "missingDef" },
      layout: { paneGap: 99, density: "huge", railWidth: 100.5 },
      slots: {
        "rail.row": { fields: ["title", "nonexistent", "title"], component: "../escape.tsx" },
        "panel.tabs": { tree: { type: "script", text: "nope" } },
      },
    })

    expect(res.ok).toBe(false)
    if (res.ok) return
    const has = (path: string, text: string) => res.issues.some((i) => i.path === path && i.message.includes(text))
    expect(has("theme", "rgb()")).toBe(true)
    expect(has("engineColors.claude", "missingDef")).toBe(true)
    expect(has("layout.paneGap", "0 and 32")).toBe(true)
    expect(has("layout.density", "")).toBe(true)
    expect(has("layout.railWidth", "")).toBe(true)
    expect(has("slots.rail.row.fields[1]", "nonexistent")).toBe(true)
    expect(has("slots.rail.row.fields[2]", "duplicate")).toBe(true)
    expect(has("slots.rail.row.component", "components/")).toBe(true)
    expect(has("slots.panel.tabs.tree", "unknown element")).toBe(true)
  })

  test("a package has one palette: its own, or the theme it extends", () => {
    const base = (name: string) => (name === "claude" ? PALETTE : undefined)
    const extended = validateThemePackage({ extends: "claude", layout: { frame: "cards" } }, base)
    expect(extended.ok && extended.manifest.theme).toEqual(PALETTE.theme)

    const both = validateThemePackage({ extends: "claude", ...PALETTE }, base)
    expect(!both.ok && both.issues.map((i) => i.path)).toEqual(["extends"])

    const unknown = validateThemePackage({ extends: "nope" }, base)
    expect(!unknown.ok && unknown.summary).toContain('"nope"')

    const neither = validateThemePackage({ layout: { frame: "cards" } }, base)
    expect(!neither.ok && neither.issues.map((i) => i.path)).toEqual(["theme"])
  })

  test("rejects contradictory slot configurations", () => {
    const res = validateThemePackage({
      ...PALETTE,
      slots: {
        "rail.row": {
          component: "components/Row.tsx",
          tree: { type: "text", text: "hi" },
        },
        "rail.footer": {
          hidden: true,
          tree: { type: "text", text: "hi" },
        },
        "status.bar": {
          export: "Bar",
        },
      },
    })
    expect(res.ok).toBe(false)
    if (res.ok) return
    expect(res.issues.some((i) => i.path === "slots.rail.row" && i.message.includes("both"))).toBe(true)
    expect(res.issues.some((i) => i.path === "slots.rail.footer" && i.message.includes("hidden"))).toBe(true)
    expect(res.issues.some((i) => i.path === "slots.status.bar.export" && i.message.includes("requires"))).toBe(true)
  })

  test("accepts the page-level slots, a panel width and a slot's data kinds", () => {
    const res = validateThemePackage({
      ...PALETTE,
      layout: { panelWidth: 460 },
      slots: {
        "shell.topBar": { component: "components/Top.tsx", data: ["usage", "activity"] },
        "rail.header": { component: "components/Head.tsx" },
        "session.body": { component: "components/Body.tsx", data: ["transcript", "transcript"] },
        "session.footer": { hidden: true },
        "phone.row": { component: "components/PhoneRow.tsx" },
        "phone.tabs": { component: "components/PhoneTabs.tsx", data: ["decisions"] },
        "panel.frame": {
          component: "components/Panel.tsx",
          data: ["sessions", "commits", "files", "checks", "context"],
        },
      },
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.manifest.layout).toEqual({ panelWidth: 460 })
    expect(res.manifest.slots?.["session.body"]?.data).toEqual(["transcript"])
  })

  test("rejects an unknown data kind, and data on a slot with no component to read it", () => {
    const res = validateThemePackage({
      ...PALETTE,
      slots: {
        "panel.frame": { component: "components/Panel.tsx", data: ["cost"] },
        "rail.row": { fields: ["title"], data: ["sessions"] },
      },
    })
    expect(res.ok).toBe(false)
    if (res.ok) return
    expect(res.issues.map((i) => i.path)).toEqual(["slots.panel.frame.data", "slots.rail.row.data"])
  })

  test("resolves mode-aware engine colors and template interpolation", () => {
    const manifest = { defs: { brand: "#cc785c" }, engineColors: { claude: { dark: "brand", light: "#a94c2c" } } }
    expect(resolveEngineColors(manifest, "dark")).toEqual({ claude: "#cc785c" })
    expect(resolveEngineColors(manifest, "light")).toEqual({ claude: "#a94c2c" })
    expect(interpolateSlotTemplate("{{branch}} · {{missing}} ({{count}})", { branch: "main", count: 3 })).toBe(
      "main ·  (3)",
    )
    expect(THEME_SLOTS).toContain("rail.row")
    expect(THEME_SLOTS).toContain("panel.section")
  })
})

describe("scanUserThemes", () => {
  test("a missing themes dir is empty, not an error", () => {
    withTempDir((root) => {
      expect(scanUserThemes(join(root, "themes"))).toEqual({ dir: join(root, "themes"), themes: [], errors: [] })
    })
  })

  test("loads plain themes and packages in one name space and reports broken ones without throwing", () => {
    withTempDir((dir) => {
      const pkg = (name: string, manifest: unknown) => {
        mkdirSync(join(dir, name, "components"), { recursive: true })
        writeFileSync(
          join(dir, name, THEME_PACKAGE_FILE),
          typeof manifest === "string" ? manifest : JSON.stringify(manifest),
        )
      }
      writeFileSync(join(dir, "plain.json"), JSON.stringify(PALETTE))
      writeFileSync(join(dir, "broken-plain.json"), JSON.stringify({ defs: {} }))
      // A package wins over a plain file of the same name.
      writeFileSync(join(dir, "ticket-cards.json"), JSON.stringify(PALETTE))
      pkg("ticket-cards", { ...PALETTE, slots: { "rail.row": { component: "components/Row.tsx" } } })
      const compPath = join(dir, "ticket-cards", "components", "Row.tsx")
      writeFileSync(compPath, "export default function Row() { return null }\n")
      pkg("on-plain", { extends: "plain", layout: { frame: "cards" } })
      pkg("on-bundled", { extends: "claude", layout: { density: "compact" } })
      pkg("bad-json", "{ not json")
      pkg("missing-comp", { ...PALETTE, slots: { "rail.row": { component: "components/DoesNotExist.tsx" } } })
      pkg("bad-layout", { ...PALETTE, layout: { frame: "round" } })

      const first = scanUserThemes(dir)
      expect(first.themes.map((t) => `${t.name}:${t.package ? "package" : "plain"}`).sort()).toEqual([
        "on-bundled:package",
        "on-plain:package",
        "plain:plain",
        "ticket-cards:package",
      ])
      const byName = Object.fromEntries(first.themes.map((t) => [t.name, t]))
      expect(byName["on-plain"]?.theme.theme).toEqual(PALETTE.theme)
      expect(byName["on-bundled"]?.theme.theme.primary).toBeDefined()
      expect(byName["ticket-cards"]?.package?.components.map((c) => c.slot)).toEqual(["rail.row"])
      expect(first.errors.map((e) => `${e.id}:${e.kind}`).sort()).toEqual([
        "bad-json:json",
        "bad-layout:manifest",
        "broken-plain:manifest",
        "missing-comp:component",
      ])
      expect(first.errors.find((e) => e.id === "missing-comp")?.slot).toBe("rail.row")

      // Editing a component changes the fingerprint so a hard refresh reloads it.
      const bumped = new Date(Date.now() + 2000)
      utimesSync(compPath, bumped, bumped)
      const second = scanUserThemes(dir).themes.find((t) => t.name === "ticket-cards")
      expect(second?.package?.fingerprint).not.toBe(byName["ticket-cards"]?.package?.fingerprint)
    })
  })

  test("rejects component symlinks that point outside the package directory", () => {
    withTempDir((root) => {
      const outside = join(root, "outside.tsx")
      writeFileSync(outside, "export default () => null\n")
      const packDir = join(root, "escape-pack")
      mkdirSync(join(packDir, "components"), { recursive: true })
      symlinkSync(outside, join(packDir, "components", "Evil.tsx"))
      writeFileSync(
        join(packDir, THEME_PACKAGE_FILE),
        JSON.stringify({ ...PALETTE, slots: { "rail.row": { component: "components/Evil.tsx" } } }),
      )
      const res = loadThemePackage(packDir, "escape-pack")
      expect(!res.ok && res.error.kind).toBe("component")
      expect(!res.ok && res.error.message).toContain("outside the package directory")
    })
  })

  test("rejects a package that builds its own text field, in a slot file or a file it imports, and says where", () => {
    withTempDir((root) => {
      const pack = (name: string, files: Record<string, string>) => {
        const dir = join(root, name)
        mkdirSync(join(dir, "components"), { recursive: true })
        for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, "components", file), text)
        writeFileSync(
          join(dir, THEME_PACKAGE_FILE),
          JSON.stringify({ ...PALETTE, slots: { "session.body": { component: "components/Body.tsx" } } }),
        )
        return loadThemePackage(dir, name)
      }
      const own = pack("own-field", {
        "Body.tsx": 'import { Box } from "./box.tsx"\nexport default () => <Box />\n',
        "box.tsx": "export const Box = () => (\n  <form>\n    <textarea rows={1} />\n  </form>\n)\n",
      })
      expect(!own.ok && own.error.kind).toBe("component")
      expect(!own.ok && own.error.message).toContain("components/box.tsx:3 draws its own <textarea>")
      expect(!own.ok && own.error.message).toContain("ui.Composer")
      const editable = pack("editable", { "Body.tsx": "export default () => <div contentEditable />\n" })
      expect(!editable.ok && editable.error.message).toContain("contenteditable")
      const host = pack("host-field", {
        "Body.tsx":
          'import { ui } from "@rove/theme"\n// never an <input> of our own\nexport default ({ data }) => <ui.Composer taskId={data.taskId} />\n',
      })
      expect(host.ok).toBe(true)
    })
  })
})
