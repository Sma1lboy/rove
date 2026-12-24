import type { CellPixelSize } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"

export type { CellPixelSize }

const QUERY = "\x1b[16t\x1b[c"

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching a raw ESC-prefixed terminal reply is the whole point
const REPLY = /\x1b\[6;(\d+);(\d+)t/

// biome-ignore lint/suspicious/noControlCharactersInRegex: same — raw DA1 escape reply
const DA1 = /\x1b\[\?[\d;]*c/

export function parseCellPixelReply(text: string): CellPixelSize | null {
  const match = REPLY.exec(text)
  if (!match) return null
  const height = Number(match[1])
  const width = Number(match[2])
  if (!(width > 0 && height > 0)) return null
  return { width, height }
}

export interface CellQueryInput {
  isTTY?: boolean
  isRaw?: boolean
  setRawMode?(mode: boolean): unknown
  resume(): unknown
  pause(): unknown
  isPaused(): boolean
  on(event: "data", listener: (chunk: Buffer | string) => void): unknown
  off(event: "data", listener: (chunk: Buffer | string) => void): unknown
}

export interface CellQueryOutput {
  isTTY?: boolean
  write(chunk: string): unknown
}

export async function queryCellPixelSize(opts: {
  readonly stdin: CellQueryInput
  readonly stdout: CellQueryOutput
  readonly timeoutMs?: number
}): Promise<CellPixelSize | null> {
  const { stdin, stdout } = opts
  const setRawMode = stdin.setRawMode
  if (!stdin.isTTY || !stdout.isTTY || typeof setRawMode !== "function") return null

  const wasRaw = stdin.isRaw === true
  const wasPaused = stdin.isPaused()
  return await new Promise<CellPixelSize | null>((resolve) => {
    let seen = ""
    let settled = false
    const onData = (chunk: Buffer | string): void => {
      seen += typeof chunk === "string" ? chunk : chunk.toString("latin1")
      const parsed = parseCellPixelReply(seen)
      if (parsed || REPLY.test(seen) || DA1.test(seen)) finish(parsed)
    }
    const finish = (result: CellPixelSize | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      stdin.off("data", onData)
      try {
        setRawMode.call(stdin, wasRaw)
      } catch {}
      if (wasPaused) stdin.pause()
      resolve(result)
    }
    const timer = setTimeout(() => finish(null), opts.timeoutMs ?? 120)
    if (typeof timer === "object" && "unref" in timer) timer.unref()

    stdin.on("data", onData)
    try {
      setRawMode.call(stdin, true)
    } catch {
      finish(null)
      return
    }
    stdin.resume()
    stdout.write(QUERY)
  })
}

let primedCellPixelSize: Promise<CellPixelSize | null> | null = null

export function primeCellPixelSize(opts: {
  readonly stdin: CellQueryInput
  readonly stdout: CellQueryOutput
  readonly timeoutMs?: number
}): void {
  primedCellPixelSize ??= queryCellPixelSize(opts)
}

export function takePrimedCellPixelSize(): Promise<CellPixelSize | null> | null {
  const pending = primedCellPixelSize
  primedCellPixelSize = null
  return pending
}
