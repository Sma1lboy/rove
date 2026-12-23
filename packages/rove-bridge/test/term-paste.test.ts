import { afterEach, expect, test } from "bun:test"
import type { TaskTabRow } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { type PaneReader, farPaneReader, parseTtyRows, readsTty } from "../src/feeds/agent-pane.ts"
import { AUTH, FakePty, connect, fakeOps, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

const LAUNCH = ["/bin/zsh", "-ilc", "my-agent --fast; exec zsh"]

test.each<[string, string, PaneReader]>([
  ["an agent in front", "10 1 10 11 -zsh\n11 10 11 11 claude --resume x", "agent"],
  ["an agent that is the terminal's own process", "10 1 10 10 node /usr/bin/codex", "agent"],
  ["an agent behind a launch script", "10 1 10 10 /bin/sh /x/start\n11 10 10 10 claude", "agent"],
  ["the command this session was opened with", "10 1 10 11 zsh -ilc\n11 10 11 11 node /x/my-agent --fast", "agent"],
  ["a suspended agent", "10 1 10 10 -zsh\n11 10 11 10 claude", "none"],
  ["an agent in the background", "10 1 10 10 zsh -i\n11 10 11 10 claude -p", "none"],
  ["a shell about to start an agent", "10 1 10 10 zsh -ilc claude", "starting"],
  ["an agent suspended under its launch shell", "10 1 10 10 zsh -ilc claude\n11 10 11 10 claude", "none"],
  ["a shell behind env", "10 1 10 10 env A=1 bash --norc", "none"],
  ["another shell", "10 1 10 10 /usr/bin/fish", "none"],
  ["a shell on another computer", "10 1 10 11 -zsh\n11 10 11 11 ssh my-agent", "none"],
  ["some other program", "10 1 10 11 -zsh\n11 10 11 11 python3 -i", "none"],
  ["a terminal that is gone", "", "none"],
  ["a process without a terminal", "10 1 10 -1 claude", "none"],
])("%s gets pasted text only when an agent is what reads the keys", (_name, ps, reads) => {
  expect(readsTty(parseTtyRows(ps), 10, LAUNCH)).toBe(reads)
})

const tab = (over: Partial<TaskTabRow>): TaskTabRow => ({
  id: "tab-1",
  kind: "engine",
  title: null,
  vendor: null,
  liveVendor: null,
  lastTitle: null,
  liveTitle: null,
  autoTitle: null,
  alive: true,
  engineAlive: true,
  exit: null,
  ...over,
})

const leaf = (id: string, liveVendor?: string | null) =>
  ({
    kind: "leaf",
    id,
    title: null,
    own: id === "leaf-1",
    ...(liveVendor === undefined ? {} : { liveVendor }),
  }) as const
const split = {
  activeLeafId: "leaf-1",
  root: {
    kind: "group",
    orientation: "row",
    children: [leaf("leaf-1"), leaf("leaf-2", null), leaf("leaf-3", "codex")],
  },
} as const

test.each<[string, TaskTabRow, string | undefined, string | undefined, PaneReader]>([
  ["an agent", tab({ liveVendor: "claude" }), undefined, undefined, "agent"],
  ["a command of one's own", tab({}), "my-agent --fast", undefined, "agent"],
  ["an agent started through a shell", tab({ liveVendor: "claude" }), "zsh -ic claude", undefined, "agent"],
  ["a shell set as the engine through env", tab({}), "env A=1 fish", undefined, "none"],
  ["a shell set as the engine", tab({ vendor: "claude" }), "/bin/bash --norc -i", undefined, "none"],
  ["an agent that exited to a shell", tab({ engineAlive: false }), undefined, undefined, "none"],
  ["a tab nobody could look at", tab({ engineAlive: null, liveVendor: "claude" }), undefined, undefined, "starting"],
  ["a shell tab", tab({ kind: "command", engineAlive: true, liveVendor: "claude" }), undefined, undefined, "none"],
  ["the agent's own pane of a split", tab({ liveVendor: "claude", split }), undefined, undefined, "agent"],
  ["a shell pane beside an agent", tab({ liveVendor: "claude", split }), undefined, "leaf-2", "none"],
  ["a second agent's pane", tab({ engineAlive: false, split }), undefined, "leaf-3", "agent"],
  ["a pane that is gone", tab({ liveVendor: "claude", split }), undefined, "leaf-9", "none"],
])("on another computer, %s takes pasted text only when an agent runs there", (_name, row, command, leafId, takes) => {
  expect(farPaneReader([row], command, "tab-1", leafId)).toBe(takes)
})

class Screen extends FakePty {
  constructor(private readonly screen: { data: string; alive: boolean }) {
    super()
  }
  override async request<T>(name: string, payload?: unknown): Promise<T> {
    const reply = await super.request<T>(name, payload)
    const { alive, data } = this.screen
    if (name === "pty.list")
      return {
        sessions: ["T1::tab-1", "T1::tab-1::leaf-2"].map((key) => ({ key, alive, pid: 7, command: ["x"] })),
      } as T
    return name === "pty.peek" ? ({ alive, data: Buffer.from(data).toString("base64") } as T) : reply
  }
}

const ON = "\x1b[?2004h> "

async function paste(reader: PaneReader, screen: { data: string; alive: boolean }, args: Record<string, unknown> = {}) {
  const pty = new Screen(screen)
  const asked: unknown[] = []
  const paneReader = async (pane: unknown) => {
    asked.push(pane)
    return reader
  }
  const h = start({ openPty: () => pty, ops: { ...fakeOps(), paneReader } })
  const c = await connect(h.url, AUTH)
  const reply = await c.call("term.paste", { taskId: "T1", tabId: "tab-1", text: "a.ts:1-2\nrm x\n", ...args })
  return { result: reply.result, asked, writes: pty.calls.filter(([name]) => name === "pty.write").map(([, p]) => p) }
}

test("text reaches a terminal only as one paste into an agent that is ready for it", async () => {
  expect(await paste("none", { data: ON, alive: true })).toMatchObject({
    result: { pasted: false, reason: "no-agent" },
    writes: [],
  })
  expect(await paste("starting", { data: ON, alive: true })).toMatchObject({
    result: { pasted: false, reason: "not-ready" },
    writes: [],
  })
  expect(await paste("agent", { data: "starting", alive: true })).toMatchObject({
    result: { pasted: false, reason: "not-ready" },
    writes: [],
  })
  expect(await paste("agent", { data: `${ON}\x1b[?2004l$ `, alive: true })).toMatchObject({ writes: [] })
  expect(await paste("agent", { data: ON, alive: false })).toMatchObject({
    result: { pasted: false, reason: "no-agent" },
    writes: [],
  })
  expect(await paste("agent", { data: ON, alive: true }, { leafId: "leaf-2" })).toEqual({
    result: { pasted: true },
    asked: [{ taskId: "T1", tabId: "tab-1", leafId: "leaf-2", pid: 7, command: ["x"] }],
    writes: [{ key: "T1::tab-1::leaf-2", data: "\x1b[200~a.ts:1-2\rrm x\r\x1b[201~" }],
  })
  expect(await paste("agent", { data: ON, alive: true }, { leafId: "leaf-1" })).toMatchObject({
    asked: [{ taskId: "T1", tabId: "tab-1", leafId: undefined }],
    writes: [{ key: "T1::tab-1" }],
  })
})

test("a paste marker inside the text cannot end the paste early", async () => {
  const { writes } = await paste("agent", { data: ON, alive: true }, { text: "a\x1b[201~\nrm x\n" })
  expect(writes).toEqual([{ key: "T1::tab-1", data: "\x1b[200~a[201~\rrm x\r\x1b[201~" }])
})
