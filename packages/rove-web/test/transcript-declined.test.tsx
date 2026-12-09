import { expect, test } from "bun:test"
import { parseJsonl } from "@sma1lboy/rove-core/engine/claude-code-local/history-parse.ts"
import { renderToStaticMarkup } from "react-dom/server"
import { locale } from "../src/i18n/index.ts"
import { EMPTY, addPage, entryMarkdown } from "../src/transcript-data.ts"
import { ToolRow } from "../src/transcript-parts.tsx"

const call = (id: string, name: string, input: unknown) =>
  JSON.stringify({
    type: "assistant",
    message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] },
  })
const refusal = (id: string, extra: object) =>
  JSON.stringify({
    type: "user",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "x", is_error: true }] },
    ...extra,
  })

test("a call the person refused reads as their choice; a call that broke, or a rule refused, still reads as failed", () => {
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
    expect(rows[0]).toContain("no option picked")
    expect(rows[0]).not.toContain("failed")
    expect(rows[1]).toContain("denied")
    expect(rows[1]).not.toContain("failed")
    expect(rows[2]).toContain("data-failed")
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
