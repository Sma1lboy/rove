import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { stoppingSteps } from "../src/transcript/live/turn.ts"
import type { Entry } from "../src/transcript/transcript-data.ts"
import { ToolRow } from "../src/transcript/transcript-parts.tsx"

const chat = (...rows: [Entry["role"], string, number?, Partial<Entry>?][]): Entry[] =>
  rows.map(([role, text, tools = 0, more], index) => ({
    index,
    role,
    at: "",
    text,
    tools: Array.from({ length: tools }, (_, i) => ({ callId: `${index}-${i}`, name: "Bash", summary: "" })),
    ...more,
  }))
const stopping = (entries: Entry[], failed: string[], live = false, declined: string[] = []) => [
  ...stoppingSteps({ entries, failed: new Set(failed), declined: new Set(declined) }, live),
]

test("a failed step stopped the work only when nothing came after it and the turn is over", () => {
  const steps = ["assistant", "", 3] as [Entry["role"], string, number]
  const open = chat(["user", "go"], steps)
  expect(stopping(open, ["1-2"])).toEqual(["1-2"])
  expect(stopping(open, ["1-2"], true)).toEqual([])
  expect(stopping(open, ["1-0", "1-1"])).toEqual([])
  expect(stopping(open, ["1-2"], false, ["1-2"])).toEqual([])
  expect(stopping(chat(["user", "go"], steps, ["assistant", "Done."]), ["1-2"])).toEqual([])
  expect(stopping(chat(["user", "go"], steps, ["system", "API Error: 500"]), ["1-2"])).toEqual([])
  expect(stopping(chat(["user", "go"], steps, ["user", "again"], steps), ["1-2", "3-2"], true)).toEqual(["1-2"])
  const notice = { notice: { kind: "peer", summary: "", details: "" } }
  expect(stopping(chat(["user", "go"], steps, ["system", "", 0, notice]), ["1-2"])).toEqual(["1-2"])
})

test("a step that did not work is grey, one that stopped the work is red, and both open to the exit code", () => {
  const output = ["Exit code 1", ...Array.from({ length: 20 }, (_, i) => `line ${i}`)].join("\n")
  const row = (o: { stopped?: boolean; declined?: boolean }) =>
    renderToStaticMarkup(
      <ToolRow
        tool={{ callId: "a", name: "Bash", summary: "bun run deploy", input: { command: "bun run deploy" } }}
        failed
        declined={o.declined === true}
        stopped={o.stopped}
        output={output}
        show={{}}
      />,
    )
  const [missed, stopped, refused] = [row({}), row({ stopped: true }), row({ declined: true })]
  expect(missed).toContain("didn’t work")
  expect(missed).not.toMatch(/text-destructive|data-failed|>failed</)
  expect(stopped).toMatch(/text-destructive[^>]*>failed</)
  for (const html of [missed, stopped]) expect(html).toMatch(/Exit code 1\n.*… \+12\n.*line 12\n/s)
  expect(refused).toContain("denied")
  expect(refused).not.toMatch(/didn’t work|text-destructive|Exit code/)
})
