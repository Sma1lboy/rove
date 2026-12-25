import { type BridgeClient, BridgeRequestError } from "../../bridge.ts"
import { createStore } from "../../store.ts"
import { onceKey } from "../../unsent/log.ts"

const SEND_LATE_WITHIN_MS = 20_000
const SHOWN_MAX = 48
const REATTACH_MAX = 2
const MACHINE_MADE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw terminal reports is the point
  /\x1b\[[?>=]?[0-9;]*(?:[cnRtIO]|\$y)|\x1b\[<[0-9;]+[Mm]|\x1b\[\?[0-9;]*u|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[P_][^\x1b]*\x1b\\/g
const NAMED: Readonly<Record<string, string>> = { "\r": "⏎", "\n": "⏎", "\t": "⇥", "\x7f": "⌫", "\x1b": "⎋" }

interface Key {
  readonly seq: number
  readonly data: string
  at: number
  state: "new" | "flying" | "unsure"
}

export interface HeldKeys {
  readonly text: string
  send(): void
  drop(): void
}

export const heldKeys = createStore<Readonly<Record<string, HeldKeys>>>({})

export function shownKeys(data: string): string {
  const plain = Array.from(
    data,
    (ch) => NAMED[ch] ?? (ch < " " ? `^${String.fromCharCode(ch.charCodeAt(0) + 64)}` : ch),
  ).join("")
  return plain.length > SHOWN_MAX ? `${plain.slice(0, SHOWN_MAX)}…` : plain
}

export interface KeysOut {
  send(data: string): void
  flush(): void
  clear(): void
}

export function createKeysOut(d: {
  readonly client: Pick<BridgeClient, "request" | "conn">
  readonly name: string
  readonly getStream: () => string | null
  readonly isAlive: () => boolean
  readonly reattach: () => void
}): KeysOut {
  const from = onceKey()
  let seq = 0
  let queue: Key[] = []
  let parked = false
  let reattached = 0

  const publish = () => {
    const { [d.name]: mine, ...rest } = heldKeys.get()
    const waiting = queue.filter((key) => key.state !== "flying")
    if (!parked || waiting.length === 0) {
      parked = false
      if (mine) heldKeys.set(rest)
      return
    }
    heldKeys.set({
      ...rest,
      [d.name]: {
        text: shownKeys(waiting.map((key) => key.data).join("")),
        send() {
          parked = false
          for (const key of queue) {
            if (key.state === "flying") continue
            key.state = "new"
            key.at = Date.now()
          }
          publish()
          pump()
        },
        drop() {
          queue = queue.filter((key) => key.state === "flying")
          publish()
        },
      },
    })
  }

  const park = () => {
    parked = true
    publish()
  }

  const settle = (key: Key, err: unknown) => {
    if (!queue.includes(key)) return
    const code = err instanceof BridgeRequestError ? err.code : ""
    if (code === "NOT_CONNECTED") {
      key.state = err instanceof BridgeRequestError && err.detail?.sent === true ? "unsure" : "new"
      return
    }
    if (code === "NOT_ATTACHED" && reattached < REATTACH_MAX) {
      key.state = "new"
      if (queue.every((other) => other.state !== "flying")) {
        reattached++
        d.reattach()
      }
      return
    }
    key.state = code === "NOT_ATTACHED" ? "new" : "unsure"
    park()
  }

  const pump = () => {
    if (parked) return
    const stream = d.getStream()
    if (stream && !d.isAlive()) {
      queue = []
      return publish()
    }
    if (!stream || d.client.conn.get().state !== "open") return
    for (const key of queue) {
      if (key.state === "flying") continue
      const again = key.state === "unsure"
      if (Date.now() - key.at > SEND_LATE_WITHIN_MS || (again && !d.client.conn.get().hello?.inputOnce)) return park()
      key.state = "flying"
      d.client.request("term.input", { stream, data: key.data, from, seq: key.seq, ...(again ? { again } : {}) }).then(
        () => {
          queue = queue.filter((other) => other !== key)
          reattached = 0
        },
        (err: unknown) => settle(key, err),
      )
    }
  }

  return {
    send(data) {
      const stream = d.getStream()
      if (stream && !d.isAlive()) return
      const waits =
        !stream || parked || d.client.conn.get().state !== "open" || queue.some((key) => key.state !== "flying")
      if (waits && data.replace(MACHINE_MADE, "") === "") return
      queue.push({ seq: ++seq, data, at: Date.now(), state: "new" })
      if (parked) publish()
      else pump()
    },
    flush: pump,
    clear() {
      queue = []
      publish()
    },
  }
}
