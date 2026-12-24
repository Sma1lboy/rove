import { existsSync } from "node:fs"
import { updateModRegistry } from "@sma1lboy/rove-core/state/integrations/mod-registry.ts"
import { upsertModEntry } from "@sma1lboy/rove-daemon/mods/registry.ts"

const [home, client, count, gate] = process.argv.slice(2) as [string, string, string, string]

while (!existsSync(gate)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1)

for (let i = 0; i < Number(count); i++) {
  updateModRegistry(
    (registry) =>
      upsertModEntry(registry, {
        id: `${client}.${i}`,
        source: { kind: "link" },
        root: "/x",
        enabled: true,
        version: "1.0.0",
        installedAt: 1,
      }),
    home,
  )
}
