import { preRenameStateDir } from "@sma1lboy/rove-daemon/daemon/infra/pre-rename-runtime.ts"

import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { beforeAll, describe, expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const read = (path: string) => readFileSync(join(ROOT, path), "utf8")
const json = <T>(path: string): T => JSON.parse(read(path)) as T
const SYNC_SCRIPT = "packages/rove-docs/scripts/sync-docs.mjs"
const MODIFIED_MAP = "packages/rove-docs/lib/last-modified.json"

describe("Rove package distribution", () => {
  describe("docs sync output", () => {
    beforeAll(() => {
      execFileSync("bun", [SYNC_SCRIPT], { cwd: ROOT, stdio: "pipe" })
    })

    test.each([
      ["rove/tui/pages.mdx", "kanban"],
      ["rove/routines/index.mdx", "routines"],
    ])("the docs build embeds the %s page's %s video from its own static asset tree", (page, video) => {
      const generated = readFileSync(join(ROOT, "packages/rove-docs/content/docs", page), "utf8")
      expect(generated).toContain("<video controls playsInline")
      expect(generated).toContain(`poster="/docs-assets/${video}.png"`)
      expect(generated).toContain(`src="/docs-assets/${video}.mp4"`)
      expect(generated).toContain(`](/docs-assets/${video}.mp4)`)
      expect(existsSync(join(ROOT, `packages/rove-docs/public/docs-assets/${video}.mp4`))).toBe(true)
    })

    test("the docs freshness map carries a real date per page, or no date at all", () => {
      const dates = json<Record<string, string>>(MODIFIED_MAP)
      expect(Object.keys(dates).length).toBeGreaterThan(10)
      expect(
        Object.entries(dates).filter(
          ([path, date]) => !/^\/[a-z0-9/-]*$/.test(path) || !/^\d{4}-\d{2}-\d{2}$/.test(date),
        ),
      ).toEqual([])
    })
  })

  test("the workspace package is canonical Rove while both CLI names remain available", () => {
    const pkg = json<{ name: string; bin: Record<string, string> }>("packages/rove/package.json")

    expect(pkg.name).toBe("@sma1lboy/rove")
    expect(pkg.bin).toEqual({ rove: "dist/cli/rove.js" })
  })

  test("the bin is a node launcher, so npm/npx installs run", () => {
    const launcher = read("packages/rove/src/cli/launcher.ts")

    expect(launcher.startsWith("#!/usr/bin/env node")).toBe(true)
    expect(launcher).not.toMatch(/from "\.\/(?!bun-runtime)/)
  })

  test("the published package runs no script at install time", () => {
    const pkg = json<{ scripts: Record<string, string> }>("packages/rove/package.json")

    for (const hook of ["preinstall", "install", "postinstall"]) {
      expect(pkg.scripts[hook], `${hook} would run on every user's install`).toBeUndefined()
    }
  })

  test.each([".github/workflows/ci.yml", ".github/workflows/release.yml"])(
    "%s builds the Rove artifacts before the visual journey",
    (path) => {
      const workflow = read(path)
      const start = workflow.indexOf("\n  visual-ground-truth:")
      expect(start, `${path} has no visual-ground-truth job`).toBeGreaterThanOrEqual(0)
      const nextJob = /\n {2}[a-z][a-z0-9-]*:\n/.exec(workflow.slice(start + 1))
      const job = nextJob ? workflow.slice(start, start + 1 + nextJob.index) : workflow.slice(start)
      const build = job.indexOf("name: Build canonical Rove artifacts")
      const visual = job.indexOf("name: Visual journey (browser → PTY → real OpenTUI)")

      expect(build, `${path} does not build dist/ before visual tests`).toBeGreaterThanOrEqual(0)
      expect(visual, `${path} has no visual journey step`).toBeGreaterThan(build)
    },
  )

  test("workspace commands address the canonical package name", () => {
    const root = json<{ scripts: Record<string, string> }>("package.json")
    const commands = Object.values(root.scripts)

    expect(commands.some((command) => command.includes("--filter @sma1lboy/rove"))).toBe(true)
    expect(root.scripts.postinstall).toMatch(/bun --filter @sma1lboy\/rove-mod-sdk build$/)
    expect(root.scripts.build).toMatch(/^bun --filter @sma1lboy\/rove-mod-sdk build && /)
  })

  test("the published package pulls node-pty in through the Windows-only wrapper, never directly", () => {
    const pkg = json<{ dependencies: Record<string, string>; optionalDependencies?: Record<string, string> }>(
      "packages/rove/package.json",
    )
    const knip = json<{ ignoreDependencies?: string[] }>("packages/rove/knip.json")

    const wrapper = json<{ version: string; os: string[]; dependencies: Record<string, string> }>(
      "packages/rove-pty-win32/package.json",
    )

    expect(pkg.optionalDependencies?.["@sma1lboy/rove-pty-win32"]).toBe(wrapper.version)
    expect(pkg.optionalDependencies?.["node-pty"]).toBeUndefined()
    expect(pkg.dependencies["node-pty"]).toBeUndefined()
    expect(wrapper.os).toEqual(["win32"])
    expect(wrapper.dependencies["node-pty"]).toBe(wrapper.version)
    expect(knip.ignoreDependencies).toContain("@sma1lboy/rove-pty-win32")
  })

  test("daemon typechecking does not rely on the renamed package's hoisted dependencies", () => {
    const daemon = json<{ devDependencies: Record<string, string> }>("packages/rove-daemon/package.json")
    const rove = json<{ devDependencies: Record<string, string> }>("packages/rove/package.json")

    expect(daemon.devDependencies["@types/node"]).toBeDefined()
    expect(daemon.devDependencies["@types/node"]).toBe(rove.devDependencies["@types/node"])
  })

  test("the mod SDK workspace and daemon dependency use the canonical Rove package", () => {
    const sdk = json<{
      name: string
      exports: Record<string, { types: string; default: string }>
    }>("packages/rove-mod-sdk/package.json")
    const daemon = json<{ dependencies: Record<string, string> }>("packages/rove-daemon/package.json")

    expect(sdk.name).toBe("@sma1lboy/rove-mod-sdk")
    expect(sdk.exports["./contract"]).toEqual({
      types: "./dist/contract.d.ts",
      default: "./dist/contract.js",
    })
    expect(daemon.dependencies["@sma1lboy/rove-mod-sdk"]).toBe("workspace:*")
  })

  test("release publishes only the canonical mod SDK", () => {
    const workflow = read(".github/workflows/release.yml")
    const publish = workflow.indexOf("Publish canonical mod SDK")
    expect(publish).toBeGreaterThanOrEqual(0)
    expect(workflow.indexOf("Create GitHub release")).toBeGreaterThan(publish)
    expect(workflow).not.toContain("Publish mod SDK compatibility alias")
  })

  test("pending changesets version the canonical package", () => {
    const retired = preRenameStateDir("").slice(1)
    const files = readdirSync(join(ROOT, ".changeset")).filter((name) => name.endsWith(".md") && name !== "README.md")
    expect(files.filter((file) => read(join(".changeset", file)).toLowerCase().includes(retired))).toEqual([])
  })

  test.each([
    "README.md",
    "docs/CLI.md",
    "docs/QUICKSTART.md",
    "docs/RELEASING.md",
    "packages/rove/README.md",
    "packages/rove-landing/index.html",
    "packages/rove-landing/changelog.html",
    "packages/rove-landing/mods.html",
    "packages/rove-landing/themes.html",
  ])("install surface %s points new users at Rove", (path) => {
    expect(read(path).toLowerCase()).not.toContain(preRenameStateDir("").slice(1))
  })

  test.each([
    ".claude/skills/changelog-generator/SKILL.md",
    "CONTRIBUTING.md",
    "README.md",
    "docs/themes.md",
    "packages/rove-mod-sdk/README.md",
    "packages/rove-mod-sdk/package.json",
    "packages/rove-docs/lib/layout.shared.tsx",
    "packages/rove-docs/scripts/sync-docs.mjs",
    "packages/rove-landing/TODOS.md",
    "packages/rove-landing/changelog.html",
    "packages/rove-landing/index.html",
    "packages/rove-landing/index.js",
    "packages/rove-landing/mods.html",
    "packages/rove-landing/themes.html",
    "packages/rove-landing/themes/catppuccin.json",
    "packages/rove-landing/themes/everforest.json",
    "packages/rove-landing/themes/gruvbox.json",
    "packages/rove-landing/themes/kanagawa.json",
    "packages/rove-landing/themes/rose-pine.json",
    "packages/rove-landing/themes/solarized.json",
    "packages/rove/scripts/build.ts",
    "packages/rove/src/cli/theme.ts",
    "packages/rove/src/tui/context/theme/theme.schema.json",
    "scripts/release.sh",
  ])("%s links the canonical Rove repository", (path) => {
    expect(read(path)).toMatch(/sma1lboy\/rove/i)
  })

  test("landing pages load their extracted static assets", () => {
    const home = read("packages/rove-landing/index.html")
    const themes = read("packages/rove-landing/themes.html")

    expect(home).toMatch(/<script[^>]+src="\/index\.js"/)
    expect(themes).toContain('<link rel="stylesheet" href="/themes.css">')
    expect(themes).toMatch(/<script[^>]+src="\/themes\.js"/)
  })

  test("the published PTY sidecar copies every relative module pty-server.mjs imports", () => {
    const buildSrc = read("packages/rove/scripts/build.ts")
    const match = buildSrc.match(/const WEB_PTY_SIDE_CAR_FILES = \[([\s\S]*?)\]/)
    expect(match, "WEB_PTY_SIDE_CAR_FILES missing from build.ts").not.toBeNull()
    const packaged = new Set(Array.from(match?.[1].matchAll(/"([^"]+)"/g) ?? [], (m) => m[1]))

    const needed = new Set<string>()
    const queue = ["pty-server.mjs"]
    while (queue.length > 0) {
      const file = queue.shift() as string
      if (needed.has(file)) continue
      needed.add(file)
      const src = read(`packages/rove-harness/${file}`)
      for (const dep of src.matchAll(/(?:from|import)\s*\(?["']\.\/([^"']+\.mjs)["']/g)) {
        const next = dep[1]
        if (next && !needed.has(next)) queue.push(next)
      }
    }

    const missing = [...needed].filter((file) => !packaged.has(file)).sort()
    expect(missing).toEqual([])
  })
})
