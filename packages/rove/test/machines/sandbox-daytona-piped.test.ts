import { spawn } from "node:child_process"
import { type IncomingMessage, type ServerResponse, createServer } from "node:http"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { type WebSocket, WebSocketServer } from "ws"

const ROVE_DIR = fileURLToPath(new URL("../..", import.meta.url))
const EXIT_MARKER = /__ROVE_EXIT_[0-9a-f]+__/

interface RecordedRequest {
  readonly method: string
  readonly url: string
  readonly body?: unknown
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString("utf8")
}

function respond(res: ServerResponse, status: number, body: unknown = {}) {
  res.writeHead(status, { "Content-Type": "application/json" })
  res.end(JSON.stringify(body))
}

async function startFakeToolbox(
  mode: "binary" | "inputFailure" | "inputGone" | "dropped" | "unsure" | "silent" | "stopped",
) {
  const requests: RecordedRequest[] = []
  const markers = new Map<string, string>()
  const inputs: string[] = []
  let expectedStdout = Buffer.alloc(0)
  let sendAfterInput: (() => void) | null = null
  let inputGoneRejected = false
  let connections = 0
  let asked = 0
  const sendBinary = (ws: WebSocket, marker: string, frameCount?: number) => {
    const markerBytes = Buffer.from(marker, "ascii")
    const high = Buffer.from(Array.from({ length: 256 }, (_, index) => index))
    const fakeMarker = Buffer.from(`${marker}not-digits\n`, "ascii")
    expectedStdout = Buffer.concat([high, fakeMarker])
    const stderrBytes = Buffer.from([0x00, 0x01, 0x02, 0x02, 0x80, 0xff, 0x0a])
    const frames = [
      Buffer.from([0x01]),
      Buffer.from([0x01, 0x01]),
      high.subarray(0, 87),
      Buffer.from([0x02, 0x02]),
      Buffer.from([0x02]),
      stderrBytes.subarray(0, 3),
      stderrBytes.subarray(3),
      Buffer.from([0x01]),
      Buffer.from([0x01, 0x01]),
      high.subarray(87),
      fakeMarker.subarray(0, 23),
      fakeMarker.subarray(23),
      markerBytes.subarray(0, 9),
      markerBytes.subarray(9),
      Buffer.from("7\n", "ascii"),
    ]
    for (const frame of frames.slice(0, frameCount)) ws.send(frame)
  }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    const method = req.method ?? "GET"
    const raw = await readBody(req)
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined
    requests.push({ method, url: `${url.pathname}${url.search}`, ...(body ? { body } : {}) })
    const parts = url.pathname.split("/")
    const sessionId = decodeURIComponent(parts[3] ?? "")
    if (method === "POST" && url.pathname === "/process/session") {
      respond(res, 200)
      return
    }
    if (method === "POST" && url.pathname.endsWith("/exec")) {
      const command = typeof body?.command === "string" ? body.command : ""
      const marker = EXIT_MARKER.exec(command)?.[0]
      if (marker) markers.set(sessionId, marker)
      respond(res, 200, { cmdId: "cmd-1" })
      return
    }
    if (method === "POST" && url.pathname.endsWith("/input")) {
      const data = typeof body?.data === "string" ? body.data : ""
      inputs.push(Buffer.from(data.trim(), "base64").toString("utf8"))
      if (mode === "inputFailure") {
        respond(res, 500, { message: "injected input failure" })
        return
      }
      if (mode === "inputGone") {
        inputGoneRejected = true
        respond(res, 500, {
          message:
            "internal server error: failed to open input pipe: open /home/daytona/.daytona/sessions/s/input.pipe: no such file or directory",
        })
        sendAfterInput?.()
        sendAfterInput = null
        return
      }
      respond(res, 200)
      return
    }
    if (method === "DELETE" && url.pathname.startsWith("/process/session/")) {
      respond(res, 200)
      return
    }
    if (method === "GET" && url.pathname.endsWith("/command/cmd-1") && mode !== "stopped") {
      if (mode === "unsure" && ++asked === 1) return respond(res, 503, { message: "try again" })
      respond(res, 200, { id: "cmd-1", ...(mode === "silent" ? { exitCode: 7 } : {}) })
      return
    }
    if (mode === "stopped") return respond(res, 400, { message: "no IP address found. Is the Sandbox started?" })
    respond(res, 404, { message: "not found" })
  })
  const wss = new WebSocketServer({ noServer: true })
  server.on("upgrade", (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req)
    })
  })
  wss.on("connection", (ws, req) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    const parts = url.pathname.split("/")
    const sessionId = decodeURIComponent(parts[3] ?? "")
    const marker = markers.get(sessionId)
    if (!marker) {
      ws.close()
      return
    }
    connections++
    if (mode === "inputFailure") return
    if (mode === "stopped") return ws.close()
    if (mode === "silent" && connections === 1) return void req.socket.pause()
    if ((mode === "dropped" || mode === "unsure") && connections < 3) {
      sendBinary(ws, marker, connections === 1 ? 5 : 11)
      ws.close()
      return
    }
    if (mode === "inputGone") {
      if (inputGoneRejected) sendBinary(ws, marker)
      else sendAfterInput = () => sendBinary(ws, marker)
      return
    }
    sendBinary(ws, marker)
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("fake toolbox did not bind a port")
  const expectedStderr = Buffer.from([0x00, 0x01, 0x02, 0x02, 0x80, 0xff, 0x0a])
  return {
    base: `http://127.0.0.1:${address.port}`,
    requests,
    inputs,
    get expectedStdout() {
      return expectedStdout
    },
    expectedStderr,
    async close() {
      for (const client of wss.clients) client.terminate()
      wss.close()
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

function runChild(base: string, stdin: Buffer | "open", opts: { resume?: boolean; pingMs?: number } = {}) {
  const script = `
import { runPiped } from "@sma1lboy/rove-core/machines/sandboxes/daytona-exec.ts"
runPiped("test-key", process.env.ROVE_TEST_BASE, "0-1", "cat", ${JSON.stringify(opts)}).then(
  (code) => { process.exitCode = code },
  (err) => {
    process.stderr.write("ERR:" + (err instanceof Error ? err.message : String(err)))
    process.exitCode = 2
  },
)`
  const child = spawn("bun", ["--conditions=browser", "-e", script], {
    cwd: ROVE_DIR,
    env: { ...process.env, ROVE_TEST_BASE: base },
    stdio: ["pipe", "pipe", "pipe"],
  })
  const stdout: Buffer[] = []
  const stderr: Buffer[] = []
  child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk))
  child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk))
  if (stdin === "open") child.stdin.write("line-one\n")
  else child.stdin.end(stdin)
  const result = new Promise<{ code: number | null; stdout: Buffer; stderr: Buffer }>((resolve, reject) => {
    child.on("error", reject)
    child.on("close", (code) => resolve({ code, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr) }))
  })
  return { child, result }
}

describe("Daytona piped execution", () => {
  test("passes binary stdout and stderr through byte-for-byte and finds the split exit marker", async () => {
    const toolbox = await startFakeToolbox("binary")
    try {
      const { result } = runChild(toolbox.base, Buffer.from("hello\n"))
      const { code, stdout, stderr } = await result
      expect(code).toBe(7)
      expect(stdout.equals(toolbox.expectedStdout)).toBe(true)
      expect(stderr.equals(toolbox.expectedStderr)).toBe(true)
      const exec = toolbox.requests.find((request) => request.method === "POST" && request.url.endsWith("/exec"))
      const command = (exec?.body as { command?: string } | undefined)?.command ?? ""
      expect(command).toContain('mkdir -p "$HOME/.rove/tmp"')
      expect(command).toContain('export TMPDIR="$HOME/.rove/tmp"')
      expect(toolbox.requests.some((request) => request.method === "DELETE")).toBe(true)
    } finally {
      await toolbox.close()
    }
  })

  test("a connection the provider drops is opened again, and nothing is lost, repeated or stopped", async () => {
    const toolbox = await startFakeToolbox("dropped")
    try {
      const { code, stdout, stderr } = await runChild(toolbox.base, Buffer.from("hello\n")).result
      expect(code).toBe(7)
      expect(stdout.equals(toolbox.expectedStdout)).toBe(true)
      expect(stderr.equals(toolbox.expectedStderr)).toBe(true)
      expect(toolbox.requests.filter((request) => request.url.endsWith("/exec"))).toHaveLength(1)
    } finally {
      await toolbox.close()
    }
  })

  test("a provider that answers 503 while a dropped connection is checked does not end the command", async () => {
    const toolbox = await startFakeToolbox("unsure")
    try {
      const { code, stdout } = await runChild(toolbox.base, Buffer.from("hello\n")).result
      expect(code).toBe(7)
      expect(stdout.equals(toolbox.expectedStdout)).toBe(true)
    } finally {
      await toolbox.close()
    }
  })

  test("a connection that goes dead without closing is noticed, and the command still reports its result", async () => {
    const toolbox = await startFakeToolbox("silent")
    try {
      const { code, stdout } = await runChild(toolbox.base, Buffer.from("hello\n"), { pingMs: 100 }).result
      expect(code).toBe(7)
      expect(stdout.equals(toolbox.expectedStdout)).toBe(true)
    } finally {
      await toolbox.close()
    }
  })

  test("Rove's own connection ends when dropped, so it is opened afresh instead of reading everything again", async () => {
    const toolbox = await startFakeToolbox("dropped")
    try {
      const { code } = await runChild(toolbox.base, Buffer.from("hello\n"), { resume: false }).result
      expect(code).toBe(2)
      expect(toolbox.requests.some((request) => request.method === "DELETE")).toBe(true)
    } finally {
      await toolbox.close()
    }
  })

  test("a command whose sandbox stopped ends at once instead of trying again", async () => {
    const toolbox = await startFakeToolbox("stopped")
    try {
      const { code, stderr } = await runChild(toolbox.base, Buffer.from("hello\n")).result
      expect(code).toBe(2)
      expect(stderr.toString()).toMatch(/ended without reporting its exit code/)
    } finally {
      await toolbox.close()
    }
  })

  test("fails the whole command when posting stdin fails, without retrying the failed chunk", async () => {
    const toolbox = await startFakeToolbox("inputFailure")
    try {
      const { result } = runChild(toolbox.base, "open")
      const { code, stderr } = await result
      const text = stderr.toString("utf8")
      expect(code).toBe(2)
      expect(text).toContain("ERR:sending input to the sandbox failed")
      expect(text).toContain("injected input failure")
      const inputRequests = toolbox.requests.filter(
        (request) => request.method === "POST" && request.url.endsWith("/input"),
      )
      expect(inputRequests.length).toBe(1)
      expect(toolbox.requests.some((request) => request.method === "DELETE")).toBe(true)
    } finally {
      await toolbox.close()
    }
  })

  test("keeps the exit code when the input pipe is gone because the command already finished", async () => {
    const toolbox = await startFakeToolbox("inputGone")
    try {
      const { result } = runChild(toolbox.base, "open")
      const { code, stdout, stderr } = await result
      expect(code).toBe(7)
      expect(stdout.equals(toolbox.expectedStdout)).toBe(true)
      expect(stderr.equals(toolbox.expectedStderr)).toBe(true)
      expect(toolbox.requests.some((request) => request.method === "POST" && request.url.endsWith("/input"))).toBe(true)
      expect(toolbox.requests.some((request) => request.method === "DELETE")).toBe(true)
    } finally {
      await toolbox.close()
    }
  })
})
