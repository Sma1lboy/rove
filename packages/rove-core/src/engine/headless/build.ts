import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"

import { agentsMd } from "../../bots/store.ts"
import { MAGPIE_ENGINE } from "../core/magpie.ts"
import { headlessEngineIds } from "../core/registry.ts"

declare const ROVE_HEADLESS_BUILD: Record<string, string>

export async function headlessBuild(
  engine: string,
  entry = fileURLToPath(new URL("./host.ts", import.meta.url)),
  rules = agentsMd("bot", "rove"),
): Promise<string> {
  const result = await Bun.build({
    entrypoints: [entry],
    target: "bun",
    conditions: ["browser"],
    external: ["node-pty", "@opentui/core-*", "@sma1lboy/opentui-rove-*"],
    minify: true,
    define: {
      "process.env.NODE_ENV": '"production"',
      ROVE_HEADLESS_TARGET: JSON.stringify(engine),
      ROVE_HEADLESS_BUILD: "{}",
    },
    plugins: [
      {
        name: "omit-release-metadata",
        setup(build) {
          build.onLoad({ filter: /[/\\]rove[/\\]package\.json$/ }, () => ({
            contents: "{}",
            loader: "json",
          }))
        },
      },
    ],
  })
  if (!result.success) throw new AggregateError(result.logs, "could not fingerprint the bot runtime")
  const hash = createHash("sha256").update(rules)
  for (const output of result.outputs) hash.update(new Uint8Array(await output.arrayBuffer()))
  return hash.digest("hex")
}

export async function headlessBuilds(): Promise<Record<string, string>> {
  const ids: Record<string, string> = {}
  for (const engine of [...headlessEngineIds(), MAGPIE_ENGINE]) ids[engine] = await headlessBuild(engine)
  return ids
}

const source = new Map<string, Promise<string>>()

export function thisBuild(engine: string): Promise<string> {
  if (typeof ROVE_HEADLESS_BUILD !== "undefined") return Promise.resolve(ROVE_HEADLESS_BUILD[engine])
  const cached = source.get(engine)
  if (cached) return cached
  const result = headlessBuild(engine)
  source.set(engine, result)
  return result
}
