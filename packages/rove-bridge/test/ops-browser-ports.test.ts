import { expect, test } from "bun:test"
import { pagePorts } from "../src/ops/session/panel.ts"
import { T, fakeApi } from "./task-ops-harness.ts"

const row = (port: number, pid: number) => ({
  port,
  pid,
  command: "node",
  host: "127.0.0.1",
  url: `http://localhost:${port}`,
})

test("only the listeners that serve a page are offered, each port once, and each is asked once", async () => {
  const { api } = fakeApi({ ports: { ports: [row(5173, 1), row(5173, 2), row(51157, 3), row(3000, 4), row(9000, 5)] } })
  const asked: number[] = []
  const probe = async (l: { port: number }) => {
    asked.push(l.port)
    return l.port === 9000 ? undefined : l.port !== 51157
  }
  const seen = new Map<string, boolean>()
  const pages = [
    { port: 3000, url: "http://localhost:3000", command: "node" },
    { port: 5173, url: "http://localhost:5173", command: "node" },
  ]
  expect(await pagePorts(api, T, probe, seen)).toEqual(pages)
  asked.length = 0
  expect(await pagePorts(api, T, probe, seen)).toEqual(pages)
  expect(asked).toEqual([9000])
})

test("a session whose files are on another computer is asked there", async () => {
  const { api } = fakeApi({ ports: { ports: [row(5173, 1)] } })
  const asked: unknown[] = []
  const there = {
    ...api,
    codeOf: () => ({ machine: "deck", taskId: "T-there" }),
    verb: async (...args: unknown[]) => {
      asked.push(args)
      return { ports: [row(5173, 1)] }
    },
  } as unknown as typeof api
  expect((await pagePorts(there, T, async () => true, new Map())).map((p) => p.port)).toEqual([5173])
  expect(asked).toEqual([["ports", ["--task-id=T-there"], "deck"]])
})
