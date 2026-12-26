import { existsSync } from "node:fs"
import { rememberMagpieSession } from "@sma1lboy/rove-core/engine/core/magpie-sessions.ts"

const [client, count, gate] = process.argv.slice(2) as [string, string, string]

while (!existsSync(gate)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1)

for (let i = 0; i < Number(count); i++) rememberMagpieSession({ id: "probe" }, `${client}.${i}`)
