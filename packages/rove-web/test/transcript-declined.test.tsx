import { expect, test } from "bun:test"
import { parseJsonl } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts"
import { APPROVAL_DEFERRED, ASK_DEFERRED, ASK_IN_WORDS } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { renderToStaticMarkup } from "react-dom/server"
import { locale } from "../src/i18n/index.ts"
import { headlessLive } from "../src/transcript/headless-live.ts"
import { EMPTY, addPage, entryMarkdown, parseNotice } from "../src/transcript/transcript-data.ts"
import { LiveOutputKey, ToolRow } from "../src/transcript/transcript-parts.tsx"

const call = (id: string, name: string, input: unknown) =>
  JSON.stringify({
    type: "assistant",
    message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] },
  })
const refusal = (id: string, extra: object, content = "x") =>
  JSON.stringify({
    type: "user",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: true }] },
    ...extra,
  })
const BY_PERSON = { permissionDecision: { decision: "reject", source: "user_reject" } }
const rowsOf = (raw: string[], live: string[] = []) => {
  const tx = addPage(EMPTY, parseJsonl(raw.join("\n"), "s"), 0)
  return tx.entries
    .flatMap((entry) => entry.tools)
    .map((tool) =>
      renderToStaticMarkup(
        <ToolRow
          tool={tool}
          failed={tx.failed.has(tool.callId)}
          declined={tx.declined.has(tool.callId)}
          output={tx.outputs.get(tool.callId)}
          running={live.includes(tool.callId)}
          show={{ output: true }}
        />,
      ),
    )
}

test("a call the person refused reads as their choice; a call that broke, or a rule refused, reads as one that did not work", () => {
  const prev = locale.get()
  try {
    locale.set("en")
    const raw = [
      call("ask", "AskUserQuestion", { questions: [{ question: "Open the pull request now?" }] }),
      refusal("ask", { permissionDecision: { decision: "reject", source: "user_reject" } }),
      call("term", "Bash", { command: "ls" }),
      refusal("term", { toolDenialKind: "user-rejected" }),
      call("rule", "Bash", { command: "ls" }),
      refusal("rule", {
        toolDenialKind: "permission-rule",
        permissionDecision: { decision: "reject", source: "config" },
      }),
    ].join("\n")
    const tx = addPage(EMPTY, parseJsonl(raw, "s"), 0)
    const rows = tx.entries
      .flatMap((entry) => entry.tools)
      .map((tool) =>
        renderToStaticMarkup(
          <ToolRow tool={tool} failed={tx.failed.has(tool.callId)} declined={tx.declined.has(tool.callId)} show={{}} />,
        ),
      )
    expect(rows[0]).toContain("Open the pull request now?")
    expect(rows[0]).toContain("not answered")
    expect(rows[0]).not.toContain("AskUserQuestion</span>")
    expect(rows[0]).not.toContain("failed")
    expect(rows[1]).toContain("denied")
    expect(rows[1]).not.toContain("failed")
    expect(rows[2]).toContain("didn’t work")
    expect(entryMarkdown(tx.entries[0]!, tx.failed, tx.declined)).toContain("(declined)")
  } finally {
    locale.set(prev)
  }
})

test("a question the person answered shows what they picked, in place of the question", () => {
  const prev = locale.get()
  try {
    locale.set("en")
    const raw = [
      call("ask", "AskUserQuestion", { questions: [{ question: "Which one?" }, { question: "And how?" }] }),
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "ask",
              content:
                'Your questions have been answered: "Which one?"="Test my projects", "And how?"="Quietly". You can now continue with these answers in mind.',
            },
          ],
        },
      }),
    ].join("\n")
    const tx = addPage(EMPTY, parseJsonl(raw, "s"), 0)
    const tool = tx.entries.flatMap((entry) => entry.tools)[0]!
    const row = renderToStaticMarkup(
      <ToolRow tool={tool} failed={false} output={tx.outputs.get(tool.callId)} show={{ output: true }} />,
    )
    expect(row).toContain("Your answer")
    expect(row).toContain("Test my projects · Quietly")
    expect(row).toContain("And how?\n→ Quietly")
    expect(row).not.toContain("You can now continue")
  } finally {
    locale.set(prev)
  }
})

test("a question answered by typing reads as answered in your own words, and keeps what was already picked", () => {
  const prev = locale.get()
  try {
    locale.set("en")
    const two = { questions: [{ question: "How should I talk?" }, { question: "What must I never do?" }] }
    const rows = rowsOf([
      call("one", "AskUserQuestion", { questions: [{ question: "What should I do?" }] }),
      refusal("one", BY_PERSON, ASK_IN_WORDS),
      call("two", "AskUserQuestion", two),
      refusal("two", BY_PERSON, `${ASK_IN_WORDS}\nAlready answered:\n- How should I talk? → Short, conclusion first`),
    ])
    expect(rows[0]).toContain(">Question<")
    expect(rows[0]).toContain("What should I do?")
    expect(rows[0]).toContain("answered in your own words, below")
    expect(rows[0]).not.toContain("not answered")
    expect(rows[0]).not.toContain("Rove has closed this question card")
    expect(rows[1]).toContain("Your answer")
    expect(rows[1]).toContain(">Short, conclusion first<")
    expect(rows[1]).toContain("the rest in your own words, below")
    expect(rows[1]).toContain("How should I talk?\n→ Short, conclusion first")
    expect(rows[1]).toContain("What must I never do?\n→ in your own words, in the message below")
  } finally {
    locale.set(prev)
  }
})

test("a question still open, held for later or skipped says which, and a held approval is not called denied", () => {
  const prev = locale.get()
  try {
    locale.set("en")
    const ask = (id: string) => call(id, "AskUserQuestion", { questions: [{ question: "Ship it?" }] })
    const rows = rowsOf(
      [
        ask("open"),
        ask("held"),
        refusal("held", BY_PERSON, ASK_DEFERRED),
        ask("skip"),
        refusal("skip", BY_PERSON, "The user dismissed the question."),
        call("run", "Bash", { command: "ls" }),
        refusal("run", BY_PERSON, APPROVAL_DEFERRED),
        ask("lost"),
        ask("cut"),
        refusal("cut", {}, "The session ended."),
      ],
      ["open"],
    )
    expect(rows[0]).toContain("waiting for your answer")
    expect(rows[0]).toContain(">Question<")
    expect(rows[0]).not.toContain('data-row-lead="running"')
    expect(rows[1]).toContain("not answered at once")
    expect(rows[2]).toContain("skipped")
    expect(rows[3]).toContain("not run, held for your decision")
    expect(rows[3]).not.toContain(">denied<")
    expect(rows[4]).toContain("no answer recorded")
    expect(rows[5]).toContain("ended without an answer")
    expect(rows[5]).not.toMatch(/didn’t work|data-failed/)
    for (const row of rows) expect(row).not.toContain("AskUserQuestion</span>")
  } finally {
    locale.set(prev)
  }
})

test("a kept question answered later shows the answer given, and keeps the question in its detail", () => {
  const picked = parseNotice("[ROVE GATE g-3 answered] Which day should it run?\nAnswer: 1 — Friday\nNote: mornings")
  expect(picked?.summary).toBe("Friday")
  expect(picked?.details).toContain("Which day should it run?")
  expect(picked?.details).toContain("Note: mornings")
  expect(parseNotice("[ROVE GATE g-4 answered] Which day?\nAnswer: whenever it is quiet")?.summary).toBe(
    "whenever it is quiet",
  )
  expect(parseNotice("[ROVE GATE g-5 answered] Which day?")?.summary).toBe("Which day?")
})

test("what the owner says after skipping a question is their own message, and the note alone is named a skip", () => {
  const note = "[ROVE GATE g-1 skipped] Which day?\n\nPick one.\nThe owner skipped this question and picked nothing."
  const entries = [`${note}\n\nGood morning`, note].map(
    (text) => addPage(EMPTY, [{ role: "user", blocks: [{ type: "text", text }] }], 0).entries[0],
  )
  expect(entries[0]).toMatchObject({ role: "user", text: "Good morning" })
  expect(entries[1]).toMatchObject({ role: "system", notice: { rove: "skip", summary: "Which day?" } })
})

test("an open question stands on its card alone, and has its row again when the card is gone", () => {
  const tool = {
    callId: "call-1",
    name: "AskUserQuestion",
    summary: "",
    input: { questions: [{ question: "Ship it?" }] },
  }
  const row = () =>
    renderToStaticMarkup(
      <LiveOutputKey.Provider value="T/tab-1">
        <ToolRow tool={tool as never} failed={false} running show={{ output: false, edits: false }} />
      </LiveOutputKey.Provider>,
    )
  const card = (id: string) => headlessLive.set({ "T/tab-1": { ask: { id, question: true } } as never })
  try {
    card("call-1:0")
    expect(row()).toBe("")
    card("call-10:0")
    expect(row()).toContain('data-tp-part="tool')
    headlessLive.set({})
    expect(row()).toContain('data-tp-part="tool')
  } finally {
    headlessLive.set({})
  }
})
