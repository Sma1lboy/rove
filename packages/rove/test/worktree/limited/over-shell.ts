import { spawn } from "node:child_process"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"

const run: ExecHost["run"] = (argv, opts) =>
  new Promise((resolve) => {
    const child = spawn(argv[0] as string, argv.slice(1), { cwd: opts?.cwd, stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => {
      stdout += chunk
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk
    })
    child.on("close", (code) => resolve({ stdout, stderr, exitCode: code ?? -1 }))
  })

export const here: ExecHost = new LocalExecHost()
export const overShell: ExecHost = new Proxy(here, {
  get: (host, key) => (key === "isRemote" ? true : key === "run" ? run : Reflect.get(host, key)),
})
