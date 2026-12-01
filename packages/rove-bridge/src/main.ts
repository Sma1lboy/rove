import { runBridge } from "./run.ts"

await runBridge(process.argv.slice(2), { name: "rove-bridge" })
