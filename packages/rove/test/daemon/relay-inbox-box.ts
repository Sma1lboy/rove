import { INBOX_HANDLERS } from "@sma1lboy/rove-daemon/daemon/handlers/inbox/handlers-inbox.ts"
import { encryptEnvelope } from "@sma1lboy/rove-daemon/daemon/stores/inbox/relay-inbox.ts"
import { fakeDeps, link, tempStore } from "./automation-runner-fixtures.ts"

const handler = (name: string) => INBOX_HANDLERS.find((h) => h.name === name)!

interface Bot {
  name: string
  createdAt: string
  taskId?: string
  paused?: boolean
}

export async function box() {
  const bots: Record<string, Bot> = { scout: { name: "Scout", createdAt: "2026-12-01T00:00:00Z", taskId: "bot-task" } }
  const sent: { bot: { id: string; createdAt: string }; prompt: string; source: { marker: string } }[] = []
  let fail: Error | null = null
  let gate: Promise<void> | null = null
  let waiting = false
  const store = await tempStore(Date.now)
  const f = fakeDeps({ store })
  const opened: unknown[] = []
  const withTabs = new Set<string>()
  const ctx = {
    ...f.deps,
    orch: {
      ...f.deps.orch,
      getTask: (id: string) => ({ id, connector: "inbox" }),
      setTitle: async () => {},
      setConnector: async () => {},
      openDirectoryTask: async (input: unknown) => {
        opened.push(input)
        return { id: `row-${opened.length}` }
      },
    },
    runtime: {
      ...f.deps.runtime,
      botInfo: (id: string) => bots[id] ?? null,
      deliverToBot: async (_s: string, bot: { id: string; createdAt: string }, prompt: string, source: never) => {
        if (gate) {
          waiting = true
          await gate
          waiting = false
        }
        if (fail) throw fail
        sent.push({ bot, prompt, source })
        return { taskId: "bot-task" }
      },
    },
    inbox: { ...f.deps.inbox, record: async () => {} },
    tabs: { get: (id: string) => ({ state: withTabs.has(id) ? { tabs: [{ id: "tab-1" }] } : null }) },
    daemon: { socketPath: "/tmp/none" },
    automations: store,
    selfLink: link,
  } as never
  const call = <T>(name: string, payload: Record<string, unknown>) => handler(name).handle(payload, ctx) as Promise<T>
  const send = async (token: string, recipient: string, text = "Build 41 passed.") =>
    call<{ status: number; reason: string }>("inbox.deliver", {
      body: Buffer.from(
        await encryptEnvelope(recipient, {
          token,
          ts: Math.floor(Date.now() / 1000),
          nonce: crypto.randomUUID(),
          text,
        }),
      ).toString("base64"),
    })
  const status = () =>
    call<{
      features: string[]
      tokens: {
        id: string
        createdAt: string
        pending: boolean
        claim?: string
        issuedAt: string | null
        bot: { id: string; createdAt: string; ready: boolean } | null
        recent: { reason: string; accepted: boolean }[]
      }[]
    }>("inbox.status", {})
  return {
    bots,
    sent,
    opened,
    withTabs,
    call,
    send,
    status,
    prompts: f.prompts,
    waiting: () => waiting,
    routines: store,
    failWith: (err: Error | null) => {
      fail = err
    },
    hold: () => {
      let release = () => {}
      gate = new Promise<void>((r) => {
        release = () => {
          gate = null
          r()
        }
      })
      return release
    },
  }
}

export type Made = { id: string; token: string; recipient: string; bot: { id: string } | null; claim?: string }
