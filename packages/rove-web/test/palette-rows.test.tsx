import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { TaskEntry } from "../src/shell/palette-search.tsx"

const DAY = 86_400_000
const row = (daysAgo: number, over: Partial<TaskRow> = {}): TaskRow =>
  ({
    id: "t",
    label: "Fix webhook signatures",
    repo: "/r/api",
    updatedAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
    ...over,
  }) as TaskRow
const drawn = (task: TaskRow, repo: string) =>
  renderToStaticMarkup(<TaskEntry task={task} repo={repo} selected={false} onHover={() => {}} onOpen={() => {}} />)

test("sessions with the same name are told apart in the palette by when they were last touched", () => {
  expect(drawn(row(6, { archived: true }), "api · archived")).toContain("api · archived · 6d")
  expect(drawn(row(43, { archived: true }), "api · archived")).toContain("api · archived · 43d")
  expect(drawn(row(0, { updatedAt: undefined, createdAt: undefined }), "api")).not.toContain("NaN")
})
