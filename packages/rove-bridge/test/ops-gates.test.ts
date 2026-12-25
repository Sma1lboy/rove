import { describe, expect, test } from "bun:test"
import { TERMINAL_OPS } from "../src/ops/session/terminal.ts"
import { GATE_OPS } from "../src/ops/tasks/gates.ts"
import { pagesOps } from "../src/ops/tasks/pages.ts"
import { T, fakeApi } from "./task-ops-harness.ts"

const answer = (args: Record<string, unknown>, replies: Record<string, unknown> = {}) => {
  const { api, calls } = fakeApi({ "gate.answer": { delivered: true }, ...replies })
  return { run: GATE_OPS["gate.answer"]?.run(args, { api }), calls }
}

describe("gate.answer", () => {
  test("forwards the option and the note to the daemon, attributed to the bridge", async () => {
    const { run, calls } = answer({ gateId: "g-12", option: "b", text: "ship it" })
    expect(await run).toEqual({ delivered: true })
    expect(calls).toEqual([
      { rpc: "gate.answer", payload: { gateId: "g-12", option: "b", text: "ship it", by: "bridge" } },
    ])
  })

  test("free text alone is an answer; an option alone too", async () => {
    const text = answer({ gateId: "g-1", text: "use the second approach" })
    await text.run
    expect(text.calls[0]).toEqual({
      rpc: "gate.answer",
      payload: { gateId: "g-1", text: "use the second approach", by: "bridge" },
    })
    const option = answer({ gateId: "g-1", option: "a" }, { "gate.answer": { delivered: false } })
    expect(await option.run).toEqual({ delivered: false })
    expect(option.calls[0]).toEqual({ rpc: "gate.answer", payload: { gateId: "g-1", option: "a", by: "bridge" } })
  })

  test("a surface that does not wait hears that the answer is on its way, not that it arrived", async () => {
    const { run, calls } = answer(
      { gateId: "g-1", option: "a", background: true },
      { "gate.answer": { delivered: false, pending: true } },
    )
    expect(await run).toEqual({ delivered: false, pending: true })
    expect(calls[0]).toMatchObject({ payload: { background: true } })
  })

  test("an unknown gate keeps the daemon's stable code on the wire", async () => {
    const { api } = fakeApi({
      "gate.answer": () => {
        throw new Error("GATE_NOT_FOUND: no gate g-99")
      },
    })
    await expect(GATE_OPS["gate.answer"]?.run({ gateId: "g-99", option: "a" }, { api })).rejects.toMatchObject({
      name: "BridgeError",
      code: "GATE_NOT_FOUND",
      message: "no gate g-99",
    })
  })

  test.each(["GATE_NOT_OPEN", "BAD_OPTION"])("%s is named, not flattened to RPC_ERROR", async (code) => {
    const { api } = fakeApi({
      "gate.answer": () => {
        throw new Error(`${code}: nope`)
      },
    })
    await expect(GATE_OPS["gate.answer"]?.run({ gateId: "g-1", option: "a" }, { api })).rejects.toMatchObject({
      code,
    })
  })

  test.each([
    {},
    { option: "a" },
    { gateId: "g-1" },
    { gateId: "--force", option: "a" },
    { gateId: "g-1", option: "--x" },
    { gateId: "g-1", option: 7 },
    { gateId: "g-1", text: "   " },
    { gateId: "g-1", text: "x".repeat(4001) },
  ] as Record<string, unknown>[])("a malformed request %j never reaches the daemon", async (args) => {
    const { run, calls } = answer(args)
    await expect(run).rejects.toMatchObject({ code: "BAD_ARGS" })
    expect(calls).toEqual([])
  })
})

test("a question from another machine is answered there, under the id it has there", async () => {
  const sent: unknown[] = []
  const api = {
    rpc: async (...args: unknown[]) => {
      sent.push(args)
      return { delivered: true }
    },
  } as never
  await GATE_OPS["gate.answer"]?.run({ gateId: "g-1@mac.local", option: "a" }, { api })
  expect(sent).toEqual([["gate.answer", { gateId: "g-1", option: "a", by: "bridge" }, "mac.local"]])
})

test("a held message of a session on another machine is taken back there, not the same number here", async () => {
  let machines = true
  const sent: unknown[] = []
  const api = {
    machineOf: (id: string) => (id === T ? "mac" : undefined),
    anyMachine: () => machines,
    rpc: async (name: string) => {
      throw Object.assign(new Error("no such session"), { code: "TASK_NOT_FOUND", asked: name })
    },
    verb: async (...args: unknown[]) => {
      sent.push(args)
      return {}
    },
  } as never
  await TERMINAL_OPS["queue.cancel"]?.run({ taskId: T, id: "q-1" }, { api })
  expect(sent).toEqual([["queue-cancel", ["--id=q-1"], "mac"]])
  await expect(TERMINAL_OPS["queue.cancel"]?.run({ id: "q-1" }, { api })).rejects.toMatchObject({ code: "BAD_ARGS" })
  const gone = { taskId: "gone", id: "q-1", text: "x" }
  for (const op of ["queue.cancel", "queue.edit", "queue.send"])
    await expect(TERMINAL_OPS[op]?.run(gone, { api })).rejects.toMatchObject({ code: "TASK_NOT_FOUND" })
  expect(sent).toHaveLength(1)
  machines = false
  await TERMINAL_OPS["queue.cancel"]?.run({ id: "q-1" }, { api })
  expect(sent[1]).toEqual(["queue-cancel", ["--id=q-1"], undefined])
  await TERMINAL_OPS["queue.send"]?.run({ taskId: T, id: "q-2" }, { api })
  expect((sent[2] as unknown[]).slice(0, 2)).toEqual(["queue-send", ["--id=q-2"]])
})

test("reading a question from another machine marks it there, even once its session is off the list", async () => {
  const sent: unknown[] = []
  const api = {
    machineOf: () => undefined,
    rpc: async (...args: unknown[]) => {
      sent.push(args)
      return {}
    },
  } as never
  await pagesOps["attention.update"]?.run({ gateId: "g-1@mac", taskId: T, at: 5, action: "read" }, { api })
  expect(sent).toEqual([["attention.update", { action: "read", at: 5, gateId: "g-1" }, "mac"]])
})

describe("gate.skip and gate.unskip", () => {
  test.each(["gate.skip", "gate.unskip"])(
    "%s sends a card's questions together to the computer they are on",
    async (op) => {
      const { api, calls } = fakeApi({ [op]: {} })
      await GATE_OPS[op]?.run({ gateIds: ["g-1", "g-2"] }, { api })
      expect(calls).toEqual([{ rpc: op, payload: { gateIds: ["g-1", "g-2"] } }])
      for (const gateIds of [[], "g-1", ["g-1", "g-2@deck"]])
        await expect(GATE_OPS[op]?.run({ gateIds }, { api })).rejects.toMatchObject({ code: "BAD_ARGS" })
    },
  )

  test("a permission card's refusal keeps its own code", async () => {
    const { api } = fakeApi({
      "gate.skip": () => {
        throw new Error("GATE_NOT_SKIPPABLE: g-1 needs an answer")
      },
    })
    await expect(GATE_OPS["gate.skip"]?.run({ gateIds: ["g-1"] }, { api })).rejects.toMatchObject({
      code: "GATE_NOT_SKIPPABLE",
    })
  })
})
