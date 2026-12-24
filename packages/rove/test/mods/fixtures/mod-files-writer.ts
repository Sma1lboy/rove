import { existsSync } from "node:fs"
import {
  type BuiltinModId,
  isBuiltinModInstalled,
  setBuiltinModInstalled,
} from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { writeModSettings } from "@sma1lboy/rove-daemon/mods/settings-env.ts"

const [home, client, count, gate] = process.argv.slice(2) as [string, BuiltinModId, string, string]

while (!existsSync(gate)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1)

for (let i = 0; i < Number(count); i++) {
  const installed = i % 2 === 0
  setBuiltinModInstalled(client, installed, home)
  if (isBuiltinModInstalled(client, home) !== installed) process.exitCode = 1
  writeModSettings("example.a", { [`${client.toUpperCase()}_${i}`]: "on" }, home)
}
