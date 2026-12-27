import { spawn } from "node:child_process"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"
import { WebSocketServer } from "ws"

const ROVE_DIR = fileURLToPath(new URL("../..", import.meta.url))
const CONNECTED = JSON.stringify({ type: "control", status: "connected" })

async function openTerminal(goneAfterDrop: boolean) {
  const paths: string[] = []
  const typed: string[] = []
  let asked = 0
  const server = createServer((req, res) => {
    const looks = req.method === "GET"
    const status = looks && goneAfterDrop ? 404 : looks && ++asked === 1 ? 503 : 200
    req.resume()
    res.writeHead(status, { "Content-Type": "application/json" }).end("{}")
  })
  const wss = new WebSocketServer({ server })
  wss.on("connection", (ws, req) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname
    paths.push(path)
    ws.send(CONNECTED)
    if (path.endsWith("/create-connect")) {
      ws.once("message", () => {
        ws.send(Buffer.from("before "))
        setTimeout(() => ws.terminate(), 50)
      })
      return
    }
    ws.on("message", (data) => typed.push(String(data)))
    ws.send(Buffer.from("after"))
    setTimeout(() => ws.close(1000, JSON.stringify({ exitCode: 5 })), 200)
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const script = `
import { runTty } from "@sma1lboy/rove-core/machines/sandboxes/daytona-exec.ts"
runTty("test-key", process.env.ROVE_TEST_BASE, "0-1", "sh").then(
  (code) => { process.exitCode = code },
  (err) => { process.stderr.write("ERR:" + err.message); process.exitCode = 2 },
)`
  const child = spawn("bun", ["--conditions=browser", "-e", script], {
    cwd: ROVE_DIR,
    env: { ...process.env, ROVE_TEST_BASE: base },
    stdio: ["pipe", "pipe", "pipe"],
  })
  let stdout = ""
  let stderr = ""
  child.stdout.on("data", (chunk) => {
    stdout += chunk
    if (stdout === "before ") setTimeout(() => child.stdin.write("typed while away"), 200)
  })
  child.stderr.on("data", (chunk) => {
    stderr += chunk
  })
  const code = await new Promise((resolve) => child.on("close", resolve))
  for (const client of wss.clients) client.terminate()
  wss.close()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return { code, stdout, stderr, paths, typed }
}

test("a terminal whose connection drops goes on in the same shell, with what was typed meanwhile", async () => {
  const { code, stdout, paths, typed } = await openTerminal(false)
  expect(stdout).toBe("before after")
  expect(code).toBe(5)
  expect(typed.join("")).toBe("typed while away")
  expect(paths).toHaveLength(2)
  expect(paths[1]).toMatch(/^\/process\/pty\/rove-[^/]+\/connect$/)
})

test("a terminal whose shell is gone ends at once", async () => {
  const { code, stderr, paths } = await openTerminal(true)
  expect(code).toBe(2)
  expect(stderr).toMatch(/PTY closed/)
  expect(paths).toHaveLength(1)
})
