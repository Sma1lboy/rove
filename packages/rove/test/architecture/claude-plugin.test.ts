import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { CLAUDE_HOOK_EVENT_MAP } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/hook-adapter.ts"
import { describe, expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const PLUGIN = join(ROOT, "claude-plugin")

const GATED_VERBS = new Set(["tool-pre", "tool-post", "tool-failed"])

interface HookGroup {
  matcher?: string
  hooks: Array<{ type: string; command: string }>
}

function pluginHooks(): Record<string, HookGroup[]> {
  const parsed = JSON.parse(readFileSync(join(PLUGIN, "hooks", "hooks.json"), "utf8")) as {
    hooks: Record<string, HookGroup[]>
  }
  return parsed.hooks
}

describe("claude-plugin hooks.json mirrors the Claude hook adapter", () => {
  test.each(CLAUDE_HOOK_EVENT_MAP.filter((spec) => !GATED_VERBS.has(spec.verb)))(
    "$event $matcher has exactly one matching plugin hook group",
    (spec) => {
      const groups = (pluginHooks()[spec.event] ?? []).filter((g) => (g.matcher ?? undefined) === spec.matcher)
      expect(groups.map((g) => g.hooks.map((h) => h.command))).toEqual([
        [`"\${CLAUDE_PLUGIN_ROOT}/bin/rove" hook ${spec.verb} --engine claude`],
      ])
    },
  )

  test("the retired worktree-watch observer is NOT shipped", () => {
    expect(JSON.stringify(pluginHooks())).not.toContain("worktree-created")
  })

  test("no extra events beyond the adapter's map", () => {
    const known = new Set(CLAUDE_HOOK_EVENT_MAP.map((s) => s.event))
    expect(Object.keys(pluginHooks()).filter((event) => !known.has(event))).toEqual([])
  })

  test.each([...GATED_VERBS])("gated verb %s stays OUT of the static hooks.json", (verb) => {
    expect(JSON.stringify(pluginHooks())).not.toContain(`hook ${verb}`)
  })
})

describe("claude-plugin bundle integrity", () => {
  test("the bundled skill is byte-identical to the canonical one, file for file", () => {
    const filesOf = (dir: string) =>
      Object.fromEntries(
        readdirSync(dir, { withFileTypes: true, recursive: true })
          .filter((entry) => entry.isFile())
          .map((entry) => join(entry.parentPath, entry.name))
          .map((path) => [relative(dir, path), readFileSync(path, "utf8")]),
      )
    expect(filesOf(join(PLUGIN, "skills", "rove"))).toEqual(filesOf(join(ROOT, ".agents", "skills", "rove")))
  })

  test("plugin.json points at hooks.json and names the plugin rove", () => {
    const manifest = JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8")) as {
      name: string
      hooks: string
    }
    expect(manifest.name).toBe("rove")
    expect(manifest.hooks).toBe("./hooks/hooks.json")
  })

  test("marketplace.json exposes the plugin from ./claude-plugin", () => {
    const market = JSON.parse(readFileSync(join(ROOT, ".claude-plugin", "marketplace.json"), "utf8")) as {
      name: string
      plugins: Array<{ name: string; source: string }>
    }
    expect(market.plugins.some((p) => p.name === "rove" && p.source === "./claude-plugin")).toBe(true)
  })

  test("bin/rove wrapper is executable", () => {
    const mode = statSync(join(PLUGIN, "bin", "rove")).mode
    expect(mode & 0o111, "bin/rove must keep its executable bit").not.toBe(0)
  })
})
