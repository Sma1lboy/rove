import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { mentionPicks } from "../src/bots/conversations/mention-picks.ts"
import type { AppModel } from "../src/model.ts"
import { claimLabel, expandLinks, token } from "../src/review/link-badges.tsx"
import { createStore } from "../src/store.ts"
import { pickerItems, pickerTrigger } from "../src/transcript/chat-picker.ts"
import { MarkdownView, MentionsContext } from "../src/transcript/markdown-view.tsx"
import { renderMention } from "../src/transcript/mentions.tsx"
import { RefText } from "../src/transcript/refs/ref-text.tsx"
import { refHref, refLink, refRow, refTitle, refsAsText, swapRefs } from "../src/transcript/refs/session-refs.ts"

const row = (id: string, label: string, more: Partial<TaskRow> = {}): TaskRow =>
  ({ id, label, title: label, repo: "/work/shop", branch: "", updatedAt: "2026-01-01T00:00:00Z", ...more }) as TaskRow
const bot = (id: string, label: string, more: Partial<TaskRow> = {}) =>
  row(id, label, { connector: "bot", repo: `/h/.rove/bots/${label.toLowerCase()}`, ...more })
const chat = (id: string, label: string, parentTaskId: string, more: Partial<TaskRow> = {}) =>
  row(id, label, { connector: "bot-chat", repo: "/h/.rove/bots/x", parentTaskId, ...more })
const running = { rowStatus: { kind: "running", since: 0 } } as Partial<TaskRow>
const waiting = { rowStatus: { kind: "needs-input", since: 0 } } as Partial<TaskRow>
const at = (day: number) => ({ updatedAt: `2026-02-0${day}T00:00:00Z` })

const ada = bot("ADA", "Ada")
const bo = bot("BO", "Bo")
const keys = (rows: readonly TaskRow[], self: TaskRow, query = "") =>
  mentionPicks(rows, self, query).map((pick) => `${pick.group}:${pick.row.id}`)

test("a bot chat lists other bots, bot conversations, then sessions, never itself, its bot, or what cannot be opened", () => {
  const talk = chat("A1", "Fees", "ADA")
  const rows = [
    ada,
    bo,
    talk,
    chat("A2", "Hosting", "ADA"),
    chat("B1", "Fees", "BO"),
    row("S1", "Fix login"),
    row("S2", "Archived", { archived: true }),
    row("S3", "Going", { deleting: true }),
    row("S4", "Away", { machine: { id: "m", label: "deck", stale: true } }),
    row("S5", "Far", { machine: { id: "m", label: "deck" } }),
  ]
  expect(keys(rows, talk).sort()).toEqual(["bot:BO", "chat:A2", "chat:B1", "session:S1", "session:S5"])
  expect(keys(rows, ada)).not.toContain("bot:ADA")
  const note = (id: string) => mentionPicks(rows, talk, "").find((pick) => pick.row.id === id)?.note
  expect(note("B1")).toBe("Bo")
  expect(note("A2")).toBe("")
  expect(note("S5")).toContain("deck")
})

test("before typing, a group shows a few rows: working or waiting first, then the latest; typing reaches all of them", () => {
  const rows = [
    ada,
    row("OLD", "old work", at(1)),
    row("RUN", "running work", { ...running, ...at(1) }),
    row("NEW", "new work", at(5)),
    row("MID", "mid work", at(3)),
    row("ASK", "asking work", { ...waiting, ...at(2) }),
  ]
  expect(keys(rows, ada)).toEqual(["session:ASK", "session:RUN", "session:NEW", "session:MID"])
  expect(keys(rows, ada, "OLD")[0]).toBe("session:OLD")
  expect(keys(rows, ada, "zzz")).toEqual([])
})

test("a title that starts with what was typed comes before one that only contains it, even when that one is working", () => {
  const rows = [ada, row("IN", "Fix login", running), row("START", "Login page")]
  expect(keys(rows, ada, "login")).toEqual(["session:START", "session:IN"])
})

test("a title with the letters only scattered through it is listed when nothing in its group contains the word", () => {
  const scattered = row("LOOSE", "Fix layout shift on the pricing page")
  const inTitle = row("TITLE", "Bump stripe SDK")
  const inProject = row("PROJECT", "Fix the tripe", { repo: "/work/stripe-web" })
  const talk = chat("CHAT", "Stripe fees", "BO")
  expect(keys([ada, bo, scattered, inTitle, inProject, talk], ada, "stripe")).toEqual([
    "chat:CHAT",
    "session:TITLE",
    "session:PROJECT",
  ])
  expect(keys([ada, bo, scattered, talk], ada, "stripe")).toEqual(["chat:CHAT", "session:LOOSE"])
})

test("two sessions with the same name in one project show their branches", () => {
  const rows = [ada, row("S1", "Fix", { branch: "fix-a" }), row("S2", "Fix", { branch: "fix-b" })]
  const notes = mentionPicks(rows, ada, "").map((pick) => pick.note)
  expect(notes.some((note) => note.endsWith("fix-a"))).toBe(true)
  expect(notes.some((note) => note.endsWith("fix-b"))).toBe(true)
})

test("two badges with the same name each send their own id", () => {
  const link = (id: string) => refLink({ title: "Fix", href: `rove://session/${id}` })
  const first = claimLabel({}, "Fix", link("S1"))
  const links = { [first]: { url: link("S1") } }
  const second = claimLabel(links, "Fix", link("S2"))
  const all = { ...links, [second]: { url: link("S2") } }
  expect(expandLinks(`${token(first)} ${token(second)}`, all)).toBe("[Fix](rove://session/S1) [Fix](rove://session/S2)")
})

const HARD = "[a](b) `c` **d** _e_ <f> &amp; g\\h ~~i~~ | https://x.dev/j ]"

test("a title with brackets, backticks and line breaks is one link that reads back as the same title", () => {
  const title = refTitle(row("S1", `one\ntwo ${HARD}`))
  expect(title).toBe(`one two ${HARD}`)
  const text = `see ${refLink({ title, href: "rove://session/S1" })} now`
  const seen: unknown[] = []
  const swapped = swapRefs(text, (ref) => {
    seen.push(ref)
    return "X"
  })
  expect(swapped).toBe("see X now")
  expect(seen).toEqual([{ title, href: "rove://session/S1" }])
  expect(refsAsText(text)).toBe(`see ${title} now`)
})

const model = (tasks: readonly TaskRow[]) =>
  ({
    tasks: createStore({ tasks, gates: [], attention: [] } as TasksPayload),
    remote: createStore([]),
  }) as unknown as AppModel

test("a chat bubble and a queued row show a badge, or just the title once the session is gone", () => {
  const live = row("S1", "Now called this")
  const text = `see ${refLink({ title: HARD, href: "rove://session/S1" })} and ${refLink({ title: HARD, href: "rove://session/GONE" })}`
  const m = model([live])
  const bubble = renderToStaticMarkup(
    <MentionsContext.Provider value={(href) => renderMention(href, { rows: m.tasks.get(), model: m })}>
      <MarkdownView source={text} />
    </MentionsContext.Provider>,
  )
  const queued = renderToStaticMarkup(<RefText model={m} text={text} />)
  for (const html of [bubble, queued]) {
    expect(html).toContain('data-session="S1"')
    expect(html).toContain("Now called this")
    expect(html).toContain("[a](b) `c` **d** _e_ &lt;f&gt; &amp;amp; g\\h ~~i~~ | https://x.dev/j ]")
    expect(html).not.toContain("rove://")
  }
})

test("a bot is linked by its bot id, unless another computer's bot has the same one", () => {
  const far = bot("FAR", "Ada", { machine: { id: "m", label: "deck" } })
  const rows = [ada, far]
  expect(refHref(ada, rows)).toBe("rove://bot/ada")
  expect(refHref(far, rows)).toBe("rove://session/FAR")
  for (const one of rows) expect(refRow(rows, refHref(one, rows))?.id).toBe(one.id)
})

test("a file and a session with the same name are both found, the session first", () => {
  const picks = keys(
    [ada, row("S1", "checkout.md"), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(`X${n}`, `checkout.md ${n}`))],
    ada,
    "checkout.md",
  )
  expect(picks.length).toBe(6)
  const files = pickerItems(
    { kind: "at", query: "checkout.md", from: 0 },
    { commands: [], files: ["docs/checkout.md"], sessions: [] },
  )
  expect(files.map((item) => item.name)).toEqual(["checkout.md"])
})

test("in a bot chat an at-sign right after Chinese text or a badge opens the menu; an address or a package name does not", () => {
  expect(pickerTrigger("看看@登录", 5, true)).toEqual({ kind: "at", query: "登录", from: 2 })
  expect(pickerTrigger(`${token("Fix")}@`, 99, true)?.query).toBe("")
  expect(pickerTrigger("看看@登录", 5)).toBeNull()
  for (const text of ["mail me@home", "看a1@home", "a/@types", "`@types", "(@x", "é@x"])
    expect(pickerTrigger(text, 99, true)).toBeNull()
})
