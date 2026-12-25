import { stripVTControlCharacters } from "node:util"
import type { PtyPeekResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { HostedSessionRpc } from "./hosted-session-host.ts"

export const SUBMIT_DELAY_MS = 150
const LOOK_MS = 15
const TAIL_CHARS = 24
const TELLING_CHARS = 8

export const squash = (text: string): string => stripVTControlCharacters(text).replace(/\s+/g, "")
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function tellingTail(prompt: string): string | null {
  if (/[\r\n]/.test(prompt.trim())) return null
  const tail = Array.from(squash(prompt)).slice(-TAIL_CHARS)
  return tail.length >= TELLING_CHARS ? tail.join("") : null
}

export async function untilTypedTextSeen(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  sinceOffset: number | undefined,
): Promise<void> {
  const deadline = Date.now() + SUBMIT_DELAY_MS
  const tail = sinceOffset === undefined ? null : tellingTail(prompt)
  while (tail !== null && Date.now() + LOOK_MS < deadline) {
    await sleep(LOOK_MS)
    const peek = await rpc.request<PtyPeekResult>("pty.peek", { key, sinceOffset }).catch(() => null)
    if (!peek?.alive || !peek.sinceValid) break
    if (squash(Buffer.from(peek.data, "base64").toString("utf8")).includes(tail)) return
  }
  await sleep(Math.max(0, deadline - Date.now()))
}
