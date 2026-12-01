import { existsSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { readPluginManifest } from "@sma1lboy/rove-daemon/plugins/manifest"
import { describe, expect, it } from "vitest"

const EXAMPLES_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../rove-plugin-sdk/examples")

const EXAMPLES = readdirSync(EXAMPLES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()

const SCRIPT_ARG_RE = /\.(ts|js|mjs|cjs|sh)$/

function declaredScripts(command: readonly string[]): string[] {
  return command
    .slice(1)
    .map((arg) => arg.replace(/^\$ROVE_PLUGIN_ROOT\//, ""))
    .filter((arg) => SCRIPT_ARG_RE.test(arg))
}

describe("plugin SDK examples", () => {
  it("finds the example directories", () => {
    expect(EXAMPLES.length).toBeGreaterThan(0)
  })

  it.each(EXAMPLES)("%s parses through the real manifest parser", (name) => {
    const { manifest, warnings } = readPluginManifest(join(EXAMPLES_DIR, name))

    expect(manifest.id).toBe(`examples.${name}`)
    expect(warnings.filter((w) => !w.includes("`platforms`"))).toEqual([])
  })

  it.each(EXAMPLES)("%s ships every entrypoint it declares", (name) => {
    const root = join(EXAMPLES_DIR, name)
    const { manifest } = readPluginManifest(root)
    const commands = [
      ...manifest.build,
      ...manifest.startup,
      ...manifest.shutdown,
      ...manifest.actions,
      ...manifest.events,
      ...manifest.panes,
      ...manifest.engines,
      ...(manifest.mod ? [manifest.mod] : []),
    ]

    const missing = commands
      .flatMap((spec) => declaredScripts(spec.command))
      .filter((rel) => !existsSync(join(root, rel)))
    expect(missing).toEqual([])
  })
})
