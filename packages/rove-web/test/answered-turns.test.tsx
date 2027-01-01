import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { answeredTurns } from "../src/transcript/live/turn.ts"
import type { Entry } from "../src/transcript/transcript-data.ts"
import { ToolsFold } from "../src/transcript/transcript-parts.tsx"

const chat = (...rows: [Entry["role"], string, number?, Partial<Entry>?][]): Entry[] =>
  rows.map(([role, text, tools = 0, more], index) => ({
    index,
    role,
    at: "",
    text,
    tools: Array.from({ length: tools }, (_, i) => ({ callId: `${index}-${i}`, name: "Bash", summary: "" })),
    ...more,
  }))
const answered = (entries: Entry[], live = false) => [...answeredTurns(entries, live)].sort()

test("a turn that ended with a reply is told from one that runs, failed or was stopped", () => {
  const steps = ["assistant", "", 3] as [Entry["role"], string, number]
  const well = chat(["user", "go"], steps, ["assistant", "Done."])
  expect(answered(well)).toEqual([1, 2])
  expect(answered(well, true)).toEqual([])
  expect(answered(chat(["user", "go"], steps))).toEqual([])
  expect(answered(chat(["user", "go"], steps, ["system", "API Error: 500"]))).toEqual([])
  expect(
    answered(
      chat(["user", "go"], steps, ["user", "", 0, { interrupted: true }], ["user", "again"], steps, [
        "assistant",
        "Done.",
      ]),
    ),
  ).toEqual([4, 5])
  expect([...answeredTurns(chat(["user", "go"], steps, ["assistant", "", 1]), true, true)].sort()).toEqual([1, 2])
  expect([...answeredTurns(chat(["user", "go"], steps, ["user", "again"], steps), true, true)]).toEqual([3])
  const notice = { notice: { kind: "peer", summary: "", details: "" } }
  expect(answered(chat(["user", "go"], steps, ["assistant", "Done."], ["system", "", 0, notice]))).toEqual([1, 2])
})

test("the folded line keeps the count of failed steps, in red only when the turn did not end well", () => {
  const line = (calm: boolean) =>
    renderToStaticMarkup(
      <ToolsFold count={3} bad={2} calm={calm}>
        {null}
      </ToolsFold>,
    )
  expect(line(true).replace(/<[^>]+>/g, " ")).toBe(line(false).replace(/<[^>]+>/g, " "))
  expect(line(false)).toContain("text-destructive")
  expect(line(true)).not.toContain("text-destructive")
})
