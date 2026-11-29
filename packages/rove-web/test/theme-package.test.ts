import { afterEach, describe, expect, test } from "bun:test"
import type { ThemePackageManifest } from "@sma1lboy/rove-core/theme/package/index.ts"
import type { BridgeClient } from "../src/bridge.ts"
import { applyThemePackage, engineColorForPack } from "../src/theme-package/apply.ts"
import { SlotErrorBoundary, ThemePackageBoundary } from "../src/theme-package/boundaries.tsx"
import {
  type ThemePackagesReply,
  disableThemePackageAfterCrash,
  loadThemePackages,
  reportSlotCrash,
  themePackageStore,
} from "../src/theme-package/runtime.ts"

function fakeRoot(): {
  styleMap: Map<string, string>
  dataset: Record<string, string>
  el: HTMLElement
} {
  const styleMap = new Map<string, string>()
  const dataset: Record<string, string> = {}
  const el = {
    style: {
      setProperty: (k: string, v: string) => styleMap.set(k, v),
      removeProperty: (k: string) => styleMap.delete(k),
    },
    dataset,
  } as unknown as HTMLElement
  return { styleMap, dataset, el }
}

function fakeClient(replies: Record<string, (args?: Record<string, unknown>) => unknown>): BridgeClient {
  return {
    request: async (op: string, args?: Record<string, unknown>) => {
      const fn = replies[op]
      if (!fn) throw new Error(`unexpected op ${op}`)
      return fn(args)
    },
  } as unknown as BridgeClient
}

afterEach(() => {
  themePackageStore.set({
    loaded: false,
    dir: "",
    activeId: null,
    activePack: null,
    packs: [],
    loadErrors: [],
    slotComponents: {},
    runtimeErrors: [],
    disabledByCrash: false,
  })
})

describe("theme package layout & runtime", () => {
  test("applyThemePackage sets layout only, never colours, and clears it for a plain theme", () => {
    const { el, styleMap, dataset } = fakeRoot()
    const vars = { "--paper": "#141413", "--accent": "#cc785c" }
    const manifest: ThemePackageManifest = {
      defs: { warm: "#cc785c" },
      theme: { background: "#0f1012" },
      engineColors: { claude: "warm", default: "#778899" },
      layout: {
        frame: "cards",
        paneGap: 12,
        shellPadding: 10,
        radius: 14,
        density: "spacious",
        borderStyle: "none",
      },
    }

    applyThemePackage(el, { id: "card-pack", manifest }, vars)
    expect(Object.fromEntries(styleMap)).toEqual({
      "--radius": "14px",
      "--tp-pane-gap": "12px",
      "--tp-shell-pad": "10px",
      "--hairline": "0px",
    })
    expect(dataset).toEqual({ tpFrame: "cards", tpDensity: "spacious", tpPack: "card-pack" })
    expect(engineColorForPack(manifest, "claude", "dark")).toBe("#cc785c")
    expect(engineColorForPack(manifest, "other", "dark")).toBe("#778899")
    // A preset of a built-in engine takes that engine's tint.
    expect(engineColorForPack(manifest, { id: "claude-work", protocol: "claude" }, "dark")).toBe("#cc785c")

    applyThemePackage(el, null, vars)
    expect(styleMap.size).toBe(0)
    expect(dataset).toEqual({})
  })

  test("loadThemePackages falls back to default and surfaces exact error for broken active pack", async () => {
    const reply: ThemePackagesReply = {
      dir: "/home/u/.rove/themes",
      active: "broken-pack",
      packs: [],
      errors: [
        {
          id: "broken-pack",
          dir: "/home/u/.rove/themes/broken-pack",
          file: "theme.json",
          kind: "manifest",
          message: 'unknown key "bogus"',
          issues: [{ path: "bogus", message: 'unknown key "bogus"' }],
        },
      ],
    }
    let active = "broken-pack"
    const client = fakeClient({ "theme.packages": () => ({ ...reply, active }) })

    await loadThemePackages(client)
    const state = themePackageStore.get()
    expect(state.activePack).toBeNull()
    expect(state.runtimeErrors).toHaveLength(1)
    expect(state.runtimeErrors[0]?.packId).toBe("broken-pack")
    expect(state.runtimeErrors[0]?.phase).toBe("manifest")
    expect(state.runtimeErrors[0]?.message).toContain('unknown key "bogus"')

    // Picking a plain theme leaves the broken one behind; it stays listed as not loading.
    active = "claude"
    await loadThemePackages(client)
    expect(themePackageStore.get().runtimeErrors).toEqual([])
    expect(themePackageStore.get().loadErrors).toHaveLength(1)
  })

  test("a component that does not compile keeps the built-in UI and records the bundle error", async () => {
    const client = fakeClient({
      "theme.packages": () =>
        ({
          dir: "/home/u/.rove/themes",
          active: "bad-tsx",
          packs: [
            {
              id: "bad-tsx",
              manifest: { theme: {} },
              fingerprint: "abc",
              hasComponents: true,
              bundleUrl: null,
              bundleError: {
                id: "bad-tsx",
                file: "components/Row.tsx",
                slot: "rail.row",
                line: 4,
                message: "Unexpected token",
              },
            },
          ],
          errors: [],
        }) satisfies ThemePackagesReply,
    })

    await loadThemePackages(client)
    const state = themePackageStore.get()
    expect(state.activePack).toBeNull()
    expect(state.runtimeErrors[0]).toMatchObject({
      packId: "bad-tsx",
      phase: "bundle",
      slot: "rail.row",
      file: "components/Row.tsx:4",
      message: "Unexpected token",
    })
  })

  test("slot and outer error boundaries isolate crashes and record diagnostics", () => {
    themePackageStore.set({
      ...themePackageStore.get(),
      activeId: "ticket-cards",
      activePack: {
        id: "ticket-cards",
        manifest: { theme: {} },
        fingerprint: "123",
        hasComponents: true,
        bundleUrl: null,
      },
    })

    // Per-slot boundary catches render throw and falls back only that slot
    expect(SlotErrorBoundary.getDerivedStateFromError()).toEqual({ crashed: true })
    reportSlotCrash("ticket-cards", "rail.row", "components/Row.tsx", new Error("boom in row"))
    reportSlotCrash("ticket-cards", "rail.row", "components/Row.tsx", new Error("boom in row"))
    expect(themePackageStore.get().runtimeErrors).toHaveLength(1)
    expect(themePackageStore.get().runtimeErrors[0]).toMatchObject({
      packId: "ticket-cards",
      phase: "render",
      slot: "rail.row",
      file: "components/Row.tsx",
      message: "boom in row",
    })

    // Outer boundary disables pack on shell-level crash so default UI recovers
    expect(ThemePackageBoundary.getDerivedStateFromError(new Error("shell boom"))).toEqual({ tripped: true })
    disableThemePackageAfterCrash(new Error("shell boom"))
    expect(themePackageStore.get().disabledByCrash).toBe(true)
    expect(themePackageStore.get().activePack).toBeNull()
  })

  test("loadThemePackages preserves render errors for the same pack fingerprint when Settings refreshes", async () => {
    const reply: ThemePackagesReply = {
      dir: "/home/u/.rove/themes",
      active: "throwing-slot",
      packs: [
        {
          id: "throwing-slot",
          manifest: { theme: {} },
          fingerprint: "fp1",
          hasComponents: false,
          bundleUrl: null,
        },
      ],
      errors: [],
    }
    const client = fakeClient({ "theme.packages": () => reply })
    await loadThemePackages(client)
    reportSlotCrash("throwing-slot", "rail.row", "components/CrashRow.tsx", new Error("boom"))
    await loadThemePackages(client)
    expect(themePackageStore.get().runtimeErrors).toHaveLength(1)
    expect(themePackageStore.get().runtimeErrors[0]?.message).toBe("boom")
  })
})
