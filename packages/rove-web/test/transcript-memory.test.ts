import { expect, test } from "bun:test"
import { appendMemory, watchMemory } from "../src/bot-memory.ts"

function memory(initial: string, concurrent?: string) {
  let current = initial
  const writes: Record<string, unknown>[] = []
  const client = {
    async request<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
      expect(args.taskId).toBe("alfred")
      if (op === "bots.files") return { files: { "MEMORY.md": current, "SOUL.md": "private" } } as T
      expect(op).toBe("bots.fileSave")
      writes.push(args)
      if (writes.length === 1) current = concurrent ?? current
      if (current !== args.expected) return { conflict: current } as T
      current = String(args.text)
      return {} as T
    },
  }
  return { client, confirm: (fact: string) => appendMemory(client, "alfred", fact), writes }
}

test.each(["", "old", "old\n", "old\n\n"])("one confirmation appends a single fact after %j", async (base) => {
  const { confirm, writes } = memory(base)
  expect(await confirm("Morning brief")).toBe("saved")
  expect(await confirm("Morning brief")).toBe("duplicate")
  expect(writes).toEqual([
    {
      taskId: "alfred",
      file: "MEMORY.md",
      expected: base,
      text: `${base === "old" ? "old\n" : base}- Morning brief\n`,
    },
  ])
})

test("a competing edit requires another confirmation and survives the append", async () => {
  const { confirm, writes } = memory("old", "new")
  expect(await confirm("Friday")).toBe("conflict")
  expect(writes).toHaveLength(1)
  expect(await confirm("Monday")).toBe("saved")
  expect(writes[1]).toMatchObject({ expected: "new", text: "new\n- Monday\n" })
})

test("a competing clear is a conflict even when its content is empty", async () => {
  const { confirm, writes } = memory("old", "")
  expect(await confirm("Friday")).toBe("conflict")
  expect(writes).toHaveLength(1)
})

test("only mounted previews for this client and bot receive a successful append", async () => {
  const first = memory("old", "concurrent")
  const second = memory("other")
  const received: string[] = []
  const update = (text: string) => received.push(text)
  const stop = watchMemory(first.client, "alfred", update)
  watchMemory(first.client, "another", update)
  watchMemory(second.client, "alfred", update)
  expect(await first.confirm("Friday")).toBe("conflict")
  expect(received).toEqual([])
  expect(await first.confirm("Monday")).toBe("saved")
  expect(await first.confirm("Monday")).toBe("duplicate")
  stop()
  expect(await first.confirm("Tuesday")).toBe("saved")
  expect(received).toEqual(["concurrent\n- Monday\n"])
})
