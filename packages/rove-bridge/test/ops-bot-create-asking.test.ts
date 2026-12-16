import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { getBot } from "@sma1lboy/rove-core/bots/store.ts"
import { chatDeps, chatOps } from "../src/ops/bots/chat.ts"
import { fakeApi } from "./task-ops-harness.ts"

const before = process.env.ROVE_HOME_DIR
let home = ""

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

test("a bot created to ask first has that on its record before its session exists, keeps it when creation stops halfway, and an existing bot is not touched", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  const found = chatDeps.claude
  const atOpen: unknown[] = []
  let opened = 0
  let breakAfterOpen = false
  const { api, calls } = fakeApi({
    "task.openDir": () => {
      atOpen.push(getBot("guard")?.startMode ?? getBot("halfway")?.startMode ?? null)
      return { taskId: `T-${++opened}` }
    },
    "task.pin": () => {
      if (breakAfterOpen) throw new Error("daemon went away")
    },
    "task.list": () => ({ tasks: [{ id: "T-1" }, { id: "T-2" }, { id: "T-3" }, { id: "T-4" }] }),
    "automation.create": () => ({ automation: { id: `A-${opened}`, enabled: true, tag: "bot" } }),
    "automation.list": () => ({ automations: [] }),
  })
  const asking = (args: Record<string, unknown>) => chatOps["bots.createAsking"]?.run(args, { api })
  const sends = () => calls.filter((c) => "verb" in c && c.verb === "send").length
  chatDeps.claude = async () => "/bin/claude"
  try {
    expect(await asking({ name: "Guard", hello: "hi" })).toMatchObject({ taskId: "T-1", mode: "default" })
    expect(atOpen).toEqual(["default"])
    expect(getBot("guard")?.startMode).toBe("default")
    expect(getBot("guard")?.taskId).toBe("T-1")

    const plain = await chatOps["bots.create"]?.run({ name: "Free", hello: "hi" }, { api })
    expect(plain).not.toHaveProperty("mode")
    expect(getBot("free")?.startMode).toBeUndefined()

    breakAfterOpen = true
    await expect(asking({ name: "Halfway", hello: "hi" })).rejects.toThrow("daemon went away")
    breakAfterOpen = false
    expect(getBot("halfway")?.startMode).toBe("default")
    expect(sends()).toBe(2)
    expect(calls.some((c) => "rpc" in c && c.rpc === "task.delete")).toBe(false)
    expect(getBot("guard")).not.toBeNull()
    expect(getBot("free")).not.toBeNull()

    await chatOps["bots.create"]?.run({ template: "rove" }, { api })
    await expect(asking({ template: "rove" })).rejects.toMatchObject({ code: "BAD_ARGS" })
    expect(getBot("rove")?.startMode).toBeUndefined()
  } finally {
    chatDeps.claude = found
  }
})
