type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const query = new URLSearchParams(globalThis.location?.search)
const on = query.has("blocks")
const KEPT = "rove.demo.blocks.tabs"
const CHAT_KEY = "rove.web.chatModeTasks"
const SESSION = "T-WORK"

const isObj = (v: Json | undefined): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v)
const b64 = (text: string): string => {
  const bytes = new TextEncoder().encode(text)
  let out = ""
  for (const byte of bytes) out += String.fromCharCode(byte)
  return btoa(out)
}

const PROMPT = "\u001b[1mpayments-api\u001b[0m \u001b[2m%\u001b[0m "
const SHELLS = [
  {
    title: "dev server",
    replay: `${PROMPT}bun run dev\r\n\u001b[2m$ bun --watch src/index.ts\u001b[0m\r\n\r\n\u001b[32m➜\u001b[0m  ready on \u001b[36mhttp://localhost:4010\u001b[0m\r\n\r\n\u001b[2m14:02:11\u001b[0m GET /invoices?limit=50 \u001b[32m200\u001b[0m\r\n\u001b[2m14:02:14\u001b[0m GET /invoices?cursor=aW52 \u001b[32m200\u001b[0m\r\n\u001b[2m14:02:19\u001b[0m \u001b[33mreload\u001b[0m src/invoices/list.ts\r\n`,
  },
  {
    title: "tests",
    replay: `${PROMPT}bun test --watch\r\n\u001b[1mbun test\u001b[0m \u001b[2mv1.3.2\u001b[0m\r\n\r\ntest/invoices/list.test.ts:\r\n\u001b[32m✓\u001b[0m lists the first 50 invoices\r\n\u001b[32m✓\u001b[0m walks 120 invoices by cursor\r\n\u001b[32m✓\u001b[0m rejects a foreign cursor\r\n\r\n\u001b[32m 3 pass\u001b[0m\r\n\u001b[2m 0 fail\u001b[0m\r\n\u001b[2mWatching for changes…\u001b[0m\r\n`,
  },
  { title: "shell", replay: PROMPT },
]

const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString()
const said = (role: string, minutes: number, text: string, ...calls: [string, string, string][]): Obj => ({
  role,
  timestamp: ago(minutes),
  blocks: [
    { type: "text", text },
    ...calls.map(([name, input, output]) => ({ type: "tool_call", name, input, output })),
  ],
})
const chat = (): Json => ({
  source: "history",
  vendor: "codex",
  running: true,
  history: {
    totalMessages: 4,
    limited: false,
    messages: [
      said("user", 12, "Add pagination to the invoices list. Cursor based, 50 per page, newest first."),
      said(
        "assistant",
        11,
        "I'll read how invoices are listed today.",
        ["read", "src/invoices/list.ts", "export async function listInvoices(customerId: string) { … }"],
        ["read", "test/invoices/list.test.ts", 'test("lists invoices for a customer", async () => { … })'],
      ),
      said(
        "assistant",
        8,
        "The list returns every row. I'll add an opaque cursor that wraps the last id, fetch one extra row to know whether there is a next page, and cover it with a test that walks 120 invoices.",
        ["edit", "src/invoices/cursor.ts", "+7 -0"],
        ["edit", "src/invoices/list.ts", "+10 -3"],
      ),
      said(
        "assistant",
        2,
        "`GET /invoices` now takes `limit` and `cursor` and answers with `nextCursor`. The page and `src/invoices/list.ts` are open on the right; I'm running the tests now.",
      ),
    ],
  },
})

interface Made {
  readonly taskId: string
  readonly id: string
  readonly shell: number
}

function read(): Made[] {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEPT) ?? "[]")
    return Array.isArray(kept) ? (kept as Made[]) : []
  } catch {
    return []
  }
}

let made = on ? read() : []
const keep = () => sessionStorage.setItem(KEPT, JSON.stringify(made))

const row = (one: Made): Obj => ({
  id: one.id,
  kind: "shell",
  title: (SHELLS[one.shell] ?? (SHELLS.at(-1) as (typeof SHELLS)[number])).title,
  alive: true,
  status: { kind: "idle", since: 0, alive: true, restored: false, tracked: false },
})

export function demoBlocksSetup(ops: Obj): void {
  if (query.has("zh") && isObj(ops["prefs.get"]) && isObj(ops["prefs.get"].prefs)) ops["prefs.get"].prefs.locale = "zh"
  if (!on) return
  if (localStorage.getItem(CHAT_KEY) === null) localStorage.setItem(CHAT_KEY, JSON.stringify([SESSION]))
}

export function demoBlocks(op: string, args: Obj, tabsOf: (taskId: string) => Json[]): Json | undefined {
  if (!on) return undefined
  const taskId = typeof args.taskId === "string" ? args.taskId : ""
  if (op === "task.tabs" && taskId) {
    const closed = new Set(made.filter((one) => one.shell < 0 && one.taskId === taskId).map((one) => one.id))
    const base = tabsOf(taskId).filter((tab) => isObj(tab) && !closed.has(String(tab.id)))
    return { tabs: [...base, ...made.filter((one) => one.taskId === taskId && one.shell >= 0).map(row)] }
  }
  if (op === "tab.new" && args.kind === "shell" && taskId) {
    const mine = made.filter((one) => one.taskId === taskId && one.shell >= 0)
    const id = `tab-${10 + made.length}`
    made = [...made, { taskId, id, shell: Math.min(mine.length, SHELLS.length - 1) }]
    keep()
    return { tabId: id }
  }
  if (op === "tab.close" && taskId) {
    const id = String(args.tabId)
    made = made.some((one) => one.taskId === taskId && one.id === id)
      ? made.filter((one) => !(one.taskId === taskId && one.id === id))
      : [...made, { taskId, id, shell: -1 }]
    keep()
    return {}
  }
  if (op === "term.attach") {
    const one = made.find((it) => it.taskId === taskId && it.id === args.tabId && it.shell >= 0)
    if (!one) return undefined
    const shell = SHELLS[one.shell] ?? (SHELLS.at(-1) as (typeof SHELLS)[number])
    return { stream: `demo-${taskId}-${one.id}`, alive: true, replay: b64(shell.replay) }
  }
  if (op === "browser.probe") return { reachable: true, frameable: true }
  if (op === "output.read" && taskId === SESSION && !args.cursor) return chat()
  return undefined
}
