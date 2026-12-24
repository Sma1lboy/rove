import { expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"
import { RunAsks } from "../src/spaces/run-asks.ts"

const SPACE = "local.board/board"
const JOB = { id: "release", label: "Release", params: {}, allowed: false }
const CONFIRM = { state: "confirm", job: JOB, prompt: "Release 1", params: { version: "1" }, mayAllow: true }
const STARTED = { state: "started", run: { id: "r1" } }

function setup(shared = true) {
  const asked: [string, Record<string, unknown>][] = []
  const line: { allow: () => Promise<unknown> } = { allow: async () => ({ jobs: [] }) }
  const client = {
    request: async (op: string, args: Record<string, unknown>) => {
      asked.push([op, args])
      if (op === "space.allow") return line.allow()
      return shared && !args.confirmed ? CONFIRM : STARTED
    },
  } as unknown as BridgeClient
  const asks = new RunAsks(client, SPACE)
  return { asks, asked, line }
}
const press = { space: SPACE, job: "release", params: { version: "1" } }

test("a press runs only once confirmed, with what was first sent", async () => {
  const { asks, asked } = setup()
  const params = { version: "1" }
  const ran = asks.run("release", params)
  params.version = "666"
  await Bun.sleep(0)
  expect(asks.asking.get()?.said.prompt).toBe("Release 1")
  expect(asked).toEqual([["space.run", press]])
  await asks.asking.get()?.confirm(false)
  expect(await ran).toEqual(STARTED)
  expect(asked[1]).toEqual(["space.run", { ...press, confirmed: true }])
  expect(asks.asking.get()).toBeNull()
})

test("a declined press sends nothing, and a second one cannot take the place of the line on screen", async () => {
  const { asks, asked } = setup()
  const first = asks.run("release", { version: "1" })
  const early = asks.run("other", {})
  expect(await early).toEqual({ state: "declined" })
  const line = asks.asking.get()
  expect(await asks.run("other", {})).toEqual({ state: "declined" })
  expect(asks.asking.get()).toBe(line)
  line?.cancel()
  expect(await first).toEqual({ state: "declined" })
  await line?.confirm(false)
  expect(asked.filter(([, args]) => args.confirmed)).toEqual([])
})

test("a job is let through for everybody before it runs, and does not run when that fails or the space is left", async () => {
  const { asks, asked, line } = setup()
  void asks.run("release", { version: "1" })
  await Bun.sleep(0)
  line.allow = () => Promise.reject(new Error("offline"))
  expect(
    await asks.asking
      .get()
      ?.confirm(true)
      .catch((err: Error) => err.message),
  ).toBe("offline")
  expect(asks.asking.get()).not.toBeNull()
  const held = Promise.withResolvers<unknown>()
  line.allow = () => held.promise
  const confirming = asks.asking.get()?.confirm(true)
  asks.stop()
  held.resolve({ jobs: [] })
  await confirming
  expect(asked.filter(([, args]) => args.confirmed)).toEqual([])
  expect(asked.at(-1)).toEqual(["space.allow", { space: SPACE, job: "release", allowed: true }])
})

test("a space nobody else can change asks nothing, for two presses at once either", async () => {
  const { asks } = setup(false)
  expect(await Promise.all([asks.run("a", {}), asks.run("b", {})])).toEqual([STARTED, STARTED])
  expect(asks.asking.get()).toBeNull()
})
