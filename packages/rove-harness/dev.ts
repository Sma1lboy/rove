
import { mkdirSync } from "node:fs"
import { homedir, networkInterfaces } from "node:os"
import { resolve } from "node:path"
import { ensureDaemonReachable } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { readRoveEnv, setRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { defaultWebTokenPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { ensureWebToken } from "@sma1lboy/rove-daemon/daemon/runtime/web-token.ts"

const WEB_PORT = readRoveEnv("WEB_PORT") ?? "5173"
const PTY_PORT = readRoveEnv("PTY_PORT") ?? "5175"

const rawHome = readRoveEnv("HOME_DIR")
const homeDir = rawHome ? resolve(rawHome) : null
if (homeDir) mkdirSync(homeDir, { recursive: true })
if (homeDir) setRoveEnv("HOME_DIR", homeDir)
setRoveEnv("WEB_PORT", WEB_PORT)
setRoveEnv("PTY_PORT", PTY_PORT)
if (!process.env.ROVE_PTY_DEV_COMMAND) {
  process.env.ROVE_PTY_DEV_CWD = resolve(import.meta.dirname, "../rove")
  const env = `ROVE_TASK_ID= ROVE_TAB_ID=${homeDir ? ` ROVE_SANDBOX_HOME_DIR=${homeDir}` : ""}`
  process.env.ROVE_PTY_DEV_COMMAND = `${env} bun run ${homeDir ? "dev:sandbox" : "dev"}`
}
const lan = process.argv.includes("--lan")
if (lan) process.env.ROVE_HARNESS_LAN = "1"
const childEnv = { ...process.env }

const sandboxed = homeDir !== null
console.log(
  `\x1b[1m[rove harness dev]\x1b[0m ${sandboxed ? "\x1b[33msandbox\x1b[0m" : "\x1b[31mPRODUCTION\x1b[0m"} · home: ${homeDir ?? `${homedir()}/.rove (production)`}`,
)
console.log(`  web :${WEB_PORT}  pty :${PTY_PORT}`)
const lanHosts = lan
  ? Object.values(networkInterfaces()).flatMap((list) => (list ?? []).filter((a) => a.family === "IPv4" && !a.internal).map((a) => a.address))
  : []
for (const host of ["localhost", ...lanHosts]) console.log(`  http://${host}:${WEB_PORT}/harness`)

await ensureDaemonReachable()

const webToken = ensureWebToken(defaultWebTokenPath())

const pty = Bun.spawn(["node", "pty-server.mjs"], {
  stdio: ["pipe", "inherit", "inherit"],
  env: { ...childEnv, ROVE_PTY_PORT: PTY_PORT, ROVE_PTY_PARENT_PIPE: "1" },
})

const vite = Bun.spawn(["bun", "run", "vite", "dev", "--port", WEB_PORT, "--strictPort", ...(lan ? ["--host"] : [])], {
  stdio: ["inherit", "inherit", "inherit"],
  env: {
    ...childEnv,
    ROVE_PTY_PORT: PTY_PORT,
    VITE_ROVE_WEB_TOKEN: webToken,
  },
})

let stopping = false
const shutdown = (): void => {
  if (stopping) return
  stopping = true
  pty.stdin.end()
  vite.kill()
}
process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
process.on("exit", shutdown)

void Promise.race([pty.exited, vite.exited]).then(async () => {
  shutdown()
  await pty.exited
  process.exit(0)
})
