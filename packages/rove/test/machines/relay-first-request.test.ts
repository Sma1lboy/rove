import { spawn } from "node:child_process"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

const CHILD = `
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { connect, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { forwardLoopback } from "@sma1lboy/rove-core/machines/port-forward.ts"
import { startMachineRelayHost } from "@sma1lboy/rove-core/machines/relay/host.ts"
import { ensureRelayForwards } from "@sma1lboy/rove-core/machines/relay/link.ts"
import { newPairingId, saveHostPairing, saveLink } from "@sma1lboy/rove-core/machines/relay/store.ts"
import { startRelay } from "./test/machines/relay-fixture.ts"

const root = mkdtempSync(join(tmpdir(), "rf-"))
process.once("exit", () => rmSync(root, { recursive: true, force: true }))
const [far, hub] = [join(root, "f"), join(root, "h")]
mkdirSync(far)
mkdirSync(join(hub, ".config", "rove"), { recursive: true })
process.env.ROVE_HOME_DIR = hub
const relay = await startRelay()
const [id, secret] = [newPairingId(), "s".repeat(43)]
const daemon = createServer((conn) => conn.on("data", (chunk) => {
  const { id, name } = JSON.parse(String(chunk))
  conn.write(JSON.stringify({ type: "response", id, name, payload: {} }) + "\\n")
}))
await new Promise((done) => daemon.listen(join(far, "d.sock"), done))
const site = createServer((conn) => conn.on("data", (chunk) => conn.write("site:" + chunk)))
await new Promise((done) => site.listen(0, "127.0.0.1", done))
saveHostPairing(id, { secret, server: relay.url, peerName: "laptop", createdAt: "" }, far)
await new Promise((registered) => startMachineRelayHost({
  daemonSocket: join(far, "d.sock"),
  ptySocket: join(far, "p.sock"),
  authorize: () => null,
  home: far,
  log: (line) => line.includes("waiting on the relay") && registered(),
}))
saveLink(id, { secret, server: relay.url, hostName: "deck" }, hub)
const deck = { host: "deck", auth: { kind: "key" }, relay: { id, server: relay.url, hostName: "deck" } }
writeFileSync(join(hub, ".config", "rove", "state.json"), JSON.stringify({ machines: { deck } }))
if (process.argv[1] === "daemon") console.log(await ensureRelayForwards("deck", deck, hub))
else {
  const { path } = await forwardLoopback("deck", site.address().port, "127.0.0.1", () => {}, hub)
  const conn = connect(path, () => conn.write("hi"))
  conn.on("data", (chunk) => {
    console.log(String(chunk))
    process.exit()
  })
  await new Promise((late) => setTimeout(late, 5000))
  console.log("nothing")
}
process.exit()
`

function firstAnswer(what: "daemon" | "port"): Promise<string> {
  const { promise, resolve: done, reject } = Promise.withResolvers<string>()
  const child = spawn("bun", ["--conditions=browser", "-e", CHILD, what], {
    cwd: resolve(dirname(fileURLToPath(import.meta.url)), "../.."),
    env: { ...process.env, ROVE_RPC_TIMEOUT_MS: "5000" },
    stdio: ["ignore", "pipe", "pipe"],
  })
  let said = ""
  let stderr = ""
  child.stdout.on("data", (chunk) => {
    said += String(chunk)
  })
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk)
  })
  child.on("error", reject)
  child.on("close", (code) =>
    code === 0 ? done(said.trim()) : reject(new Error(`child exited ${code}: ${stderr.slice(-600)}`)),
  )
  return promise
}

it("the first request over a new relay link is answered, not dropped while the link opens", async () => {
  expect(await firstAnswer("daemon")).toBe("true")
  expect(await firstAnswer("port")).toBe("site:hi")
}, 30_000)
