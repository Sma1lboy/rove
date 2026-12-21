import { createInterface } from "node:readline"
import { type DaemonSession, openDaemonSession } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { McpMode } from "@sma1lboy/rove-daemon/mcp/types.ts"
import { errorEnvelope, executeVerb, isDaemonUnreachable } from "../api/runtime/invoke.ts"
import { REMOTE_CALLER } from "../api/verbs/types.ts"
import { findVerb } from "../api/verbs/verbs.ts"
import { type McpVerbInvoker, handleMcpPayload } from "./server.ts"

export interface McpStdioOptions {
  readonly mode: McpMode
  readonly input?: NodeJS.ReadableStream
  readonly output?: Pick<typeof process.stdout, "write">
  readonly errorOutput?: Pick<typeof process.stderr, "write">
  readonly invoke?: McpVerbInvoker
}

function createDaemonVerbInvoker(): {
  readonly invoke: McpVerbInvoker
  readonly close: () => void
} {
  let session: DaemonSession | null = null

  const dropSession = () => {
    try {
      session?.close()
    } catch {}
    session = null
  }

  const ensureSession = async (): Promise<DaemonSession> => {
    if (session) return session
    session = await openDaemonSession()
    return session
  }

  const invoke: McpVerbInvoker = async (verb: string, params: ApiParams, machine?: string): Promise<ApiEnvelope> => {
    const spec = findVerb(verb)
    if (spec?.offline && !machine) {
      return executeVerb(verb, { params }, { client: null, caller: REMOTE_CALLER })
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const active = await ensureSession()
        return await active.client.request<ApiEnvelope>("api.invoke", {
          verb,
          params,
          ...(machine ? { machine } : {}),
        })
      } catch (err) {
        dropSession()
        if (attempt === 0 && isDaemonUnreachable(err)) continue
        return errorEnvelope(err)
      }
    }
    return errorEnvelope(new Error("daemon unreachable"))
  }

  return { invoke, close: dropSession }
}

export async function runMcpStdio(opts: McpStdioOptions): Promise<void> {
  const input = opts.input ?? process.stdin
  const output = opts.output ?? process.stdout
  const errOut = opts.errorOutput ?? process.stderr
  const owned = opts.invoke ? null : createDaemonVerbInvoker()
  const invoke = opts.invoke ?? owned!.invoke

  const rl = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY })
  let closed = false
  const onOutputError = (err: NodeJS.ErrnoException): void => {
    if (err.code === "EPIPE") {
      closed = true
      rl.close()
    }
  }
  const emitter = output as unknown as {
    on?: (event: string, listener: (err: NodeJS.ErrnoException) => void) => void
    off?: (event: string, listener: (err: NodeJS.ErrnoException) => void) => void
  }
  emitter.on?.("error", onOutputError)

  const writeLine = (payload: unknown): void => {
    if (closed) return
    try {
      output.write(`${JSON.stringify(payload)}\n`)
    } catch (err) {
      if ((err as NodeJS.ErrnoException | null)?.code === "EPIPE") {
        closed = true
        rl.close()
        return
      }
      throw err
    }
  }

  let pending: Promise<void> = Promise.resolve()

  const processLine = async (rawLine: string): Promise<void> => {
    const line = rawLine.trim()
    if (!line) return
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      writeLine({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })
      return
    }
    const response = await handleMcpPayload(parsed, {
      mode: opts.mode,
      invoke,
      transportLabel: "stdio",
      onAudit: (entry) => errOut.write(`${entry}\n`),
    })
    if (response !== null) writeLine(response)
  }

  await new Promise<void>((resolve) => {
    rl.on("line", (line) => {
      pending = pending
        .then(() => processLine(line))
        .catch((err) => {
          errOut.write(`[rove-mcp] internal error: ${err instanceof Error ? err.message : String(err)}\n`)
        })
    })
    rl.on("close", () => {
      void pending.finally(() => {
        emitter.off?.("error", onOutputError)
        owned?.close()
        resolve()
      })
    })
  })
}
