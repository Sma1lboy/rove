import { expect, test } from "bun:test"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { botDirectory } from "../src/bot-directory.ts"

const bot = {
  id: "atlas",
  label: "Atlas",
  repo: "/bots/atlas",
  connector: "bot",
  engine: { id: "claude", name: "Claude" },
} as TaskRow

const hidden = { ...bot, id: "nova", label: "Nova", repo: "/bots/nova", archived: true }
const payload: TasksPayload = {
  tasks: [bot, { ...bot, id: "job", connector: "external" }],
  archived: [hidden],
  attention: [],
  gates: [],
}

test("Bots distinguishes a first visit from an entirely hidden list", () => {
  expect(botDirectory({ ...payload, tasks: [], archived: [] }, "visible", "").empty).toBe(true)
  expect(botDirectory({ ...payload, tasks: [] }, "visible", "")).toMatchObject({ empty: false, hidden: 1, rows: [] })
})

test("search scopes names and engines to the chosen bot list and keeps both counts", () => {
  expect(botDirectory(payload, "visible", " claUDE ")).toMatchObject({ visible: 1, hidden: 1, rows: [bot] })
  expect(botDirectory(payload, "visible", "nov").rows).toEqual([])
  expect(botDirectory(payload, "hidden", "NOV").rows).toEqual([hidden])
})
