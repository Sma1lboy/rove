import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { type Server, connect, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { forwardLoopback, portFailure } from "@sma1lboy/rove-core/machines/port-forward.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const REFUSED = "Stdio forwarding request failed: Session open refused by peer"

it.each([
  ["channel 0: open failed: connect failed: Connection refused\nstdio forwarding failed", 255, "closed"],
  [REFUSED, 255, "closed"],
  ["", 0, "closed"],
  ["channel 0: open failed: administratively prohibited: open failed\nstdio forwarding failed", 255, "denied"],
  ["ssh: connect to host deck port 22: Connection refused", 255, "away"],
  ["", null, "away"],
] as const)("%j with exit %s is %s", (said, code, failure) => {
  expect(portFailure(code, said)).toBe(failure)
})

let dir: string
let echo: Server
let port: number

const SSH = `#!/usr/bin/env node
const { connect } = require("node:net")
const { existsSync } = require("node:fs")
const args = process.argv.slice(2)
const say = (text) => { process.stderr.write(text + "\\n"); process.exit(255) }
if (existsSync(__dirname + "/away")) say("ssh: connect to host deck port 22: Connection refused")
if (existsSync(__dirname + "/denied"))
  say(args.some((a) => a.startsWith("ControlPath=")) ? "${REFUSED}" : "channel 0: open failed: administratively prohibited: open failed")
const [, host, port] = /^\\[?([^\\]]+)\\]?:(\\d+)$/.exec(args[args.indexOf("-W") + 1])
const to = connect(Number(port), host)
to.on("error", () => say("${REFUSED}"))
to.on("close", () => process.exit(0))
process.stdin.pipe(to).pipe(process.stdout)
`

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "rove-pf-"))
  writeFileSync(join(dir, "ssh"), SSH)
  chmodSync(join(dir, "ssh"), 0o755)
  mkdirSync(join(dir, ".config/rove"), { recursive: true })
  writeFileSync(
    join(dir, ".config/rove/state.json"),
    JSON.stringify({ machines: { deck: { host: "deck", auth: { kind: "key" } } } }),
  )
  vi.stubEnv("PATH", `${dir}:${process.env.PATH}`)
  vi.stubEnv("ROVE_HOME_DIR", dir)
  echo = createServer((conn) => conn.on("error", () => {}).pipe(conn))
  await new Promise<void>((ready) => echo.listen(0, "127.0.0.1", ready))
  port = (echo.address() as { port: number }).port
})

afterEach(() => {
  echo.close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

const say = (path: string, text: string) =>
  new Promise<string>((resolve) => {
    let got = ""
    const conn = connect(path, () => conn.write(text))
    conn.on("data", (chunk) => {
      got += chunk
      if (got.length >= text.length) conn.end()
    })
    conn.on("close", () => resolve(got))
    conn.on("error", () => {})
  })

it("carries a connection to the other computer's loopback, and tells why one failed", async () => {
  const way = await forwardLoopback("deck", port, "127.0.0.1", () => {}, dir)
  expect(await say(way.path, "hello")).toBe("hello")
  expect(way.failure()).toBeNull()

  writeFileSync(join(dir, "away"), "")
  expect(await say(way.path, "hello")).toBe("")
  expect(way.failure()).toBe("away")
  rmSync(join(dir, "away"))
  expect(await say(way.path, "again")).toBe("again")
  expect(way.failure()).toBeNull()

  const v6 = await forwardLoopback("deck", port, "::1", () => {}, dir)
  expect(await say(v6.path, "hello")).toBe("")
  expect(v6.failure()).toBe("closed")
  expect(existsSync(way.path)).toBe(true)
})

it("finds out that forwarding is not allowed even when the shared connection hides the reason", async () => {
  writeFileSync(join(dir, "denied"), "")
  const state = join(dir, ".config/rove/state.json")
  writeFileSync(state, JSON.stringify({ machines: { strict: { host: "strict", auth: { kind: "key" } } } }))
  const way = await forwardLoopback("strict", port, "127.0.0.1", () => {}, dir)
  expect(await say(way.path, "hello")).toBe("")
  expect(way.failure()).toBe("denied")
})
