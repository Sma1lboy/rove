import { expect, test } from "bun:test"
import { pagesShown } from "../src/transcript/refs/shown-page.tsx"
import type { ToolLine } from "../src/transcript/transcript-data.ts"

const ran = (...calls: readonly (readonly [command: string, output?: string])[]) => {
  const tools = calls.map(
    ([command], i): ToolLine => ({ callId: `c${i}`, name: "Bash", summary: command, input: { command } }),
  )
  const outputs = new Map(calls.flatMap(([, output], i) => (output === undefined ? [] : [[`c${i}`, output] as const])))
  return [...pagesShown(tools, outputs, () => true).entries()].map(([tool, page]) => [tool.callId, page] as const)
}
const answer = (target: object) => JSON.stringify({ target, shown: 0, phones: 1, note: "…" })

test("the page is the one Rove answered with, not the words of the command", () => {
  const target = { taskId: "T1", view: "files", path: "site/index.html" } as const
  expect(ran(["cd site && rove api panel-show --view browser --path $PWD", answer(target)])).toEqual([["c0", target]])
  expect(
    ran(["rove api web nav localhost:5173", answer({ taskId: "T1", view: "browser", url: "http://localhost:5173/" })]),
  ).toEqual([["c0", { taskId: "T1", view: "browser", url: "http://localhost:5173/" }]])
})

test("an answer that was not kept leaves the command to say which page", () => {
  const page = (command: string) => ran([command])[0]?.[1]
  expect(page("rove api panel-show --view browser --path ./site")).toEqual({ view: "files", path: "site/index.html" })
  expect(page("rove api panel-show --view diff --path src/a.ts --task-id T9")).toEqual({
    taskId: "T9",
    view: "diff",
    path: "src/a.ts",
  })
  expect(page("rove api web nav http://localhost:5173/a | head -3")).toEqual({
    view: "browser",
    url: "http://localhost:5173/a",
  })
  for (const none of [
    "rove api panel-show --view files --path $FILE",
    "rove api web nav back",
    "rove api web snap",
    "rove api web nav https://a.dev --background",
    "ls",
  ])
    expect(page(none), none).toBeUndefined()
})

test("a page opened again has one way in, at the last step", () => {
  const show = "rove api panel-show --view files --path a.html"
  expect(
    ran([show], ["rove api panel-show --view diff"], [show])
      .map(([id]) => id)
      .sort(),
  ).toEqual(["c1", "c2"])
})
