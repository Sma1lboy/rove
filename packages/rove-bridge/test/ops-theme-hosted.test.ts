import { describe, expect, test } from "bun:test"
import { BUNDLED_THEME_JSONS } from "@sma1lboy/rove-core/theme/bundled.ts"
import { type HostedThemeDeps, createHostedThemeOps } from "../src/ops/theme/theme-hosted.ts"
import type { Args, BridgeApi, OpTable } from "../src/ops/types.ts"

const api: BridgeApi = { verb: async () => ({}) as never, rpc: async () => ({}) as never }
const call = (table: OpTable, op: string, args: Args = {}) =>
  (table[op] as NonNullable<OpTable[string]>).run(args, { api })

function hosted(opts: { serve?: (url: string) => string; installed?: string[] } = {}) {
  const fetched: string[] = []
  const written: string[] = []
  const installed = [...(opts.installed ?? [])]
  const deps: HostedThemeDeps = {
    async fetchText(url) {
      fetched.push(url)
      if (!opts.serve) throw new Error("offline")
      return opts.serve(url)
    },
    installed: () => installed,
    write: (name) => {
      written.push(name)
      installed.push(name)
    },
    writePackage: (name, bundle) => {
      written.push(`${name}: ${Object.keys(bundle.files).join(" ")}`)
      installed.push(name)
    },
  }
  return { ops: createHostedThemeOps(deps), fetched, written }
}

const claudeJson = JSON.stringify(BUNDLED_THEME_JSONS.claude)
const bundle = (files: Record<string, string>) =>
  JSON.stringify({
    rovePackage: 1,
    name: "zen",
    theme: {
      ...BUNDLED_THEME_JSONS.claude,
      description: "calm",
      slots: { "rail.row": { component: "components/Row.tsx" } },
    },
    files,
  })
const serveZen = (files: Record<string, string>) => (url: string) =>
  url === "https://rove.run/themes/zen.package.json" ? bundle(files) : claudeJson

describe("theme.install", () => {
  test("installs a catalogue theme fetched from rove.run, once", async () => {
    const h = hosted({ serve: () => claudeJson })
    expect(await call(h.ops, "theme.install", { name: "nord" })).toEqual({ name: "nord", installed: true })
    expect(h.fetched).toEqual(["https://rove.run/themes/nord.json"])
    expect(await call(h.ops, "theme.install", { name: "nord" })).toEqual({ name: "nord", installed: false })
    expect(h.written).toEqual(["nord"])
  })

  test.each(["../../etc/x", "https://evil.example/t.json", "claude"])(
    "a name outside the catalogue (%p) is refused before anything is fetched",
    async (name) => {
      const h = hosted({ serve: () => claudeJson })
      await expect(call(h.ops, "theme.install", { name })).rejects.toMatchObject({ code: "BAD_ARGS" })
      expect(h.fetched).toEqual([])
    },
  )

  test("installs a catalogue package from its bundle", async () => {
    const h = hosted({ serve: serveZen({ "components/Row.tsx": "export default () => null" }) })
    expect(await call(h.ops, "theme.install", { name: "zen" })).toEqual({ name: "zen", installed: true })
    expect(h.written).toEqual(["zen: components/Row.tsx"])
  })

  test.each(["../Row.tsx", "components/../../Row.tsx", "/tmp/Row.tsx", "theme.json", "components/run.sh"])(
    "a bundle carrying the file %p is not written",
    async (path) => {
      const h = hosted({ serve: serveZen({ [path]: "x" }) })
      await expect(call(h.ops, "theme.install", { name: "zen" })).rejects.toMatchObject({ code: "UNAVAILABLE" })
      expect(h.written).toEqual([])
    },
  )

  test("a file that is not a theme is not written", async () => {
    const h = hosted({ serve: () => "<html>not found</html>" })
    await expect(call(h.ops, "theme.install", { name: "dracula" })).rejects.toMatchObject({ code: "UNAVAILABLE" })
    expect(h.written).toEqual([])
  })
})

describe("theme.hosted", () => {
  test("offline, every theme is listed as unavailable instead of failing the call", async () => {
    const reply = (await call(hosted().ops, "theme.hosted")) as { themes: unknown[]; unavailable: string[] }
    expect(reply.themes).toEqual([])
    expect(reply.unavailable).toContain("gruvbox")
  })

  test("each theme comes resolved for both modes, marked installed when it is", async () => {
    const reply = (await call(hosted({ serve: () => claudeJson, installed: ["nord"] }).ops, "theme.hosted")) as {
      themes: { name: string; installed: boolean; dark: Record<string, string> }[]
    }
    const nord = reply.themes.find((t) => t.name === "nord")
    expect(nord?.installed).toBe(true)
    expect(reply.themes.find((t) => t.name === "gruvbox")?.installed).toBe(false)
    expect(nord?.dark.background).toMatch(/^#[0-9a-f]{6}$/)
  })

  test("a package is listed as one, with its description and its own colours", async () => {
    const reply = (await call(hosted({ serve: serveZen({}) }).ops, "theme.hosted")) as {
      themes: { name: string; package?: boolean; description?: string; dark: Record<string, string> }[]
    }
    const zen = reply.themes.find((t) => t.name === "zen")
    expect(zen).toMatchObject({ package: true, description: "calm" })
    expect(zen?.dark.background).toMatch(/^#[0-9a-f]{6}$/)
    expect(reply.themes.find((t) => t.name === "nord")?.package).toBeUndefined()
  })
})
