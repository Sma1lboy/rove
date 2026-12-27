import { randomUUID } from "node:crypto"
import WebSocket from "ws"
import { quoteShellArg } from "../../lib/pure/shell-command.ts"
import {
  DAYTONA_SDK_VERSION,
  DaytonaApiError,
  SANDBOX_TMP_SETUP,
  errorText,
  toBytes,
  toolbox,
  wsUrl,
} from "./daytona-http.ts"

async function postInput(apiKey: string, base: string, sessionId: string, commandId: string, data: string) {
  await toolbox(
    apiKey,
    `${base}/process/session/${encodeURIComponent(sessionId)}/command/${encodeURIComponent(commandId)}/input`,
    { method: "POST", body: JSON.stringify({ data }) },
  )
}

const RECONNECT_WAITS_MS = [500, 1000, 2000, 5000, 10_000, 20_000]
const STEADY_MS = 60_000

function findMarker(buf: Buffer, from: number): { readonly kind: 1 | 2; readonly index: number } | null {
  for (let i = from; i + 2 < buf.length; i++) {
    const a = buf[i]
    if (a !== 0x01 && a !== 0x02) continue
    if (buf[i + 1] === a && buf[i + 2] === a) return { kind: a === 0x01 ? 1 : 2, index: i }
  }
  return null
}

function holdFrom(buf: Buffer, from: number): number {
  const last = buf[buf.length - 1]
  if (last !== 0x01 && last !== 0x02) return Math.max(from, buf.length)
  const prefix = buf.length - from >= 2 && buf[buf.length - 2] === last ? 2 : 1
  return Math.max(from, buf.length - prefix)
}

export async function runPiped(apiKey: string, base: string, affinity: string, command: string): Promise<number> {
  const sessionId = `rove-${randomUUID()}`
  const eof = `__ROVE_EOF_${randomUUID().replaceAll("-", "")}__`
  const marker = `__ROVE_EXIT_${randomUUID().replaceAll("-", "")}__`
  const fifo = `/tmp/rove-in-${randomUUID().replaceAll("-", "")}`
  await toolbox(apiKey, `${base}/process/session`, {
    method: "POST",
    body: JSON.stringify({ sessionId }),
  })
  const script = [
    'mkdir -p "$HOME/.rove/tmp"',
    'export TMPDIR="$HOME/.rove/tmp"',
    `mkfifo ${quoteShellArg(fifo)} 2>/dev/null || true`,
    `(while IFS= read -r l; do if [ "$l" = ${quoteShellArg(eof)} ]; then break; fi; printf '%s' "$l" | base64 -d; done > ${quoteShellArg(fifo)} 2>/dev/null) &`,
    "feed=$!",
    `taskset -c ${quoteShellArg(affinity)} sh -c ${quoteShellArg(command)} < ${quoteShellArg(fifo)}`,
    "rc=$?",
    "kill $feed 2>/dev/null || true",
    `rm -f ${quoteShellArg(fifo)}`,
    `printf '%s%s\\n' ${quoteShellArg(marker)} "$rc"`,
  ].join("; ")
  const started = await toolbox<{ cmdId: string }>(
    apiKey,
    `${base}/process/session/${encodeURIComponent(sessionId)}/exec`,
    {
      method: "POST",
      body: JSON.stringify({ command: script, runAsync: true, suppressInputEcho: true }),
    },
  )
  const commandId = started.cmdId
  const markerBytes = Buffer.from(marker, "ascii")
  const holdMarkerPrefix = (bytes: Buffer): number => {
    for (let n = Math.min(markerBytes.length - 1, bytes.length); n > 0; n--) {
      if (bytes.subarray(bytes.length - n).equals(markerBytes.subarray(0, n))) return n
    }
    return 0
  }
  let pending: Buffer = Buffer.alloc(0)
  let settled = false
  let inputFailed = false
  let sending = Promise.resolve()
  let raw: Buffer = Buffer.alloc(0)
  let current: 0 | 1 | 2 = 0
  const deleteSession = () =>
    toolbox(apiKey, `${base}/process/session/${encodeURIComponent(sessionId)}`, { method: "DELETE" }).catch(
      () => undefined,
    )
  const follow = () =>
    new WebSocket(
      wsUrl(
        base,
        `/process/session/${encodeURIComponent(sessionId)}/command/${encodeURIComponent(commandId)}/logs?follow=true`,
      ),
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "X-Daytona-SDK-Version": DAYTONA_SDK_VERSION,
        },
      },
    )
  let ws = follow()
  let received = 0
  let drops = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  return await new Promise<number>((resolve, reject) => {
    const cleanup = () => {
      process.stdin.off("data", onData)
      process.stdin.off("end", onEnd)
      process.off("SIGTERM", onSignal)
      process.off("SIGINT", onSignal)
      process.off("SIGHUP", onSignal)
      clearTimeout(retry)
      ws.terminate()
    }
    const finish = async (code: number) => {
      if (settled) return
      settled = true
      cleanup()
      await deleteSession()
      process.stdin.destroy()
      resolve(code)
    }
    const fail = async (err: Error) => {
      if (settled) return
      settled = true
      cleanup()
      await deleteSession()
      process.stdin.destroy()
      reject(err)
    }
    const onSignal = () => {
      if (settled) return
      settled = true
      cleanup()
      void deleteSession().finally(() => process.exit(143))
    }
    const emit = (bytes: Buffer) => {
      if (bytes.length > 0) process.stdout.write(bytes)
    }
    const consume = (bytes: Buffer): boolean => {
      if (settled) return true
      pending = pending.length > 0 ? Buffer.concat([pending, bytes]) : bytes
      let searchFrom = 0
      for (;;) {
        const at = pending.indexOf(markerBytes, searchFrom)
        if (at < 0) {
          const cut = pending.length - holdMarkerPrefix(pending)
          if (cut > 0) {
            emit(pending.subarray(0, cut))
            pending = pending.subarray(cut)
          }
          return false
        }
        const lineEnd = pending.indexOf(0x0a, at + markerBytes.length)
        if (lineEnd < 0) {
          if (at > 0) {
            emit(pending.subarray(0, at))
            pending = pending.subarray(at)
          }
          return false
        }
        const digits = pending.subarray(at + markerBytes.length, lineEnd)
        if (digits.length > 0 && digits.every((byte) => byte >= 0x30 && byte <= 0x39)) {
          emit(pending.subarray(0, at))
          const code = Number(digits.toString("ascii"))
          pending = Buffer.alloc(0)
          void finish(code)
          return true
        }
        searchFrom = at + 1
      }
    }
    const feed = (stream: 1 | 2, bytes: Buffer): boolean => {
      if (settled) return true
      if (stream === 1) return consume(bytes)
      if (bytes.length > 0) process.stderr.write(bytes)
      return false
    }
    const take = (chunk: Buffer): boolean => {
      raw = raw.length ? Buffer.concat([raw, chunk]) : chunk
      let pos = 0
      for (;;) {
        if (settled) return true
        if (current === 0) {
          const found = findMarker(raw, pos)
          if (!found) {
            raw = raw.subarray(holdFrom(raw, pos))
            return false
          }
          current = found.kind
          pos = found.index + 3
          continue
        }
        const found = findMarker(raw, pos)
        if (!found) {
          const safe = holdFrom(raw, pos)
          const done = safe > pos && feed(current, raw.subarray(pos, safe))
          raw = raw.subarray(safe)
          return done
        }
        if (found.index > pos && feed(current, raw.subarray(pos, found.index))) return true
        current = found.kind
        pos = found.index + 3
      }
    }
    const sendLine = async (line: string) => {
      if (inputFailed || settled) return
      try {
        await postInput(apiKey, base, sessionId, commandId, line)
      } catch (err) {
        if (settled) return
        if (
          err instanceof DaytonaApiError &&
          (err.status === 404 || err.status === 410 || /failed to open input pipe/i.test(err.message))
        )
          return
        inputFailed = true
        void fail(new Error(`sending input to the sandbox failed: ${errorText(err)}`))
      }
    }
    const queue = (line: string) => {
      sending = sending.then(() => sendLine(line))
    }
    const onData = (chunk: Buffer | string) => {
      const data = Buffer.from(chunk).toString("base64")
      queue(`${data}\n`)
    }
    const onEnd = () => {
      queue(`${eof}\n`)
    }
    const listen = () => {
      let replayed = received
      let openedAt = 0
      const lost = async (why: string) => {
        if (settled) return
        if (openedAt > 0 && Date.now() - openedAt > STEADY_MS) drops = 0
        const gone = await toolbox(
          apiKey,
          `${base}/process/session/${encodeURIComponent(sessionId)}/command/${encodeURIComponent(commandId)}`,
        ).then(
          () => false,
          (err) => err instanceof DaytonaApiError,
        )
        if (settled) return
        if (gone) return void fail(new Error(why))
        const wait = RECONNECT_WAITS_MS[drops++]
        if (wait === undefined) return void fail(new Error(why))
        retry = setTimeout(() => {
          ws = follow()
          listen()
        }, wait)
      }
      ws.on("open", () => {
        openedAt = Date.now()
      })
      ws.on("message", (data) => {
        if (settled) return
        const bytes = toBytes(data)
        const fresh = bytes.subarray(Math.min(replayed, bytes.length))
        replayed -= bytes.length - fresh.length
        if (fresh.length === 0) return
        received += fresh.length
        drops = 0
        take(fresh)
      })
      ws.on("close", () => void lost("the command in the sandbox ended without reporting its exit code"))
      ws.on("error", (err) => {
        if (openedAt === 0 && received === 0 && drops === 0)
          void fail(new Error(`sandbox connection failed: ${errorText(err)}`))
      })
    }
    listen()
    process.stdin.on("data", onData)
    process.stdin.on("end", onEnd)
    process.once("SIGTERM", onSignal)
    process.once("SIGINT", onSignal)
    process.once("SIGHUP", onSignal)
  })
}

export async function runTty(apiKey: string, base: string, affinity: string, command: string): Promise<number> {
  const id = `rove-${randomUUID()}`
  const cols = process.stdout.columns || 80
  const rows = process.stdout.rows || 24
  const query = new URLSearchParams({ id, cols: String(cols), rows: String(rows) })
  const ws = new WebSocket(
    wsUrl(base, `/process/pty/create-connect?${query.toString()}`),
    ["X-Daytona-Pty-Exit-Control"],
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "X-Daytona-SDK-Version": DAYTONA_SDK_VERSION,
      },
    },
  )
  let ready = false
  const buffered: Buffer[] = []
  let settled = false
  const disposers: (() => void)[] = []
  const closePty = () =>
    toolbox(apiKey, `${base}/process/pty/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => undefined)
  const stop = () => {
    for (const off of disposers) off()
    if (process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false)
      } catch {}
    }
    ws.terminate()
  }
  return await new Promise<number>((resolve, reject) => {
    const finish = (code: number) => {
      if (settled) return
      settled = true
      stop()
      void closePty()
      process.stdin.destroy()
      resolve(code)
    }
    const fail = (err: Error) => {
      if (settled) return
      settled = true
      stop()
      void closePty()
      process.stdin.destroy()
      reject(err)
    }
    const onData = (chunk: Buffer | string) => {
      const bytes = Buffer.from(chunk)
      if (!ready) buffered.push(bytes)
      else if (ws.readyState === WebSocket.OPEN) ws.send(bytes)
    }
    const onEnd = () => {
      if (ready && ws.readyState === WebSocket.OPEN) ws.send(Buffer.from([0x04]))
    }
    const onResize = () => {
      void toolbox(apiKey, `${base}/process/pty/${encodeURIComponent(id)}/resize`, {
        method: "POST",
        body: JSON.stringify({ cols: process.stdout.columns || 80, rows: process.stdout.rows || 24 }),
      }).catch(() => undefined)
    }
    ws.on("message", (data, isBinary) => {
      if (settled) return
      const bytes = toBytes(data)
      if (!isBinary) {
        const text = bytes.toString("utf8")
        try {
          const control = JSON.parse(text) as {
            type?: string
            status?: string
            exitCode?: number
            error?: string
          }
          if (control.type === "control") {
            if (control.status === "connected") {
              process.stdin.on("data", onData)
              disposers.push(() => process.stdin.off("data", onData))
              if (process.stdin.isTTY) process.stdin.setRawMode(true)
              else {
                process.stdin.on("end", onEnd)
                disposers.push(() => process.stdin.off("end", onEnd))
              }
              process.stdout.on("resize", onResize)
              disposers.push(() => process.stdout.off("resize", onResize))
              const start = `${SANDBOX_TMP_SETUP}stty -echo; exec taskset -c ${quoteShellArg(affinity)} sh -c ${quoteShellArg(`stty echo; printf '\\033[H\\033[2J'; ${command}`)}\n`
              ws.send(start)
              ready = true
              for (const chunk of buffered.splice(0)) ws.send(chunk)
              return
            }
            if (control.status === "exited") {
              finish(control.exitCode ?? 0)
              return
            }
            if (control.status === "error") {
              fail(new Error(control.error || "Daytona PTY failed"))
              return
            }
          }
        } catch {}
      }
      process.stdout.write(bytes)
    })
    ws.on("close", (code, reason) => {
      if (settled) return
      const text = Buffer.from(reason).toString("utf8")
      try {
        const parsed = JSON.parse(text) as { exitCode?: number; error?: string }
        if (typeof parsed.exitCode === "number") {
          finish(parsed.exitCode)
          return
        }
        if (parsed.error) {
          fail(new Error(parsed.error))
          return
        }
      } catch {}
      if (code === 1000) finish(0)
      else fail(new Error(text ? `PTY closed (${code}): ${text}` : `PTY closed (${code})`))
    })
    ws.on("error", (err) => fail(new Error(`sandbox PTY connection failed: ${errorText(err)}`)))
  })
}
