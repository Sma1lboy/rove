import { expect, it, spyOn } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { runWeixinCli } from "../src/cli.ts"
import { WeixinStore } from "../src/store.ts"
import { FAKE_BOT_ID, FAKE_OWNER, FAKE_TOKEN, FakeIlink } from "./fake-ilink.ts"

it("a bot's reaction marker stays out of what it sends to WeChat and what Rove records", async () => {
  const fake = await new FakeIlink().start()
  const before = { home: process.env.ROVE_HOME_DIR, task: process.env.ROVE_TASK_ID }
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "weixin-marker-"))
  process.env.ROVE_TASK_ID = "TASK-BOT"
  const out: string[] = []
  const outSpy = spyOn(process.stdout, "write").mockImplementation(((s: string) => {
    out.push(s)
    return true
  }) as never)
  const errSpy = spyOn(process.stderr, "write").mockImplementation((() => true) as never)
  const exit = spyOn(process, "exit")
  try {
    createBot({ name: "Scout", id: "scout" })
    updateBot("scout", { taskId: "TASK-BOT" })
    const store = new WeixinStore()
    store.writeAccount({
      accountId: FAKE_BOT_ID,
      token: FAKE_TOKEN,
      baseUrl: fake.url,
      ownerUserId: FAKE_OWNER,
      allow: [],
      savedAt: new Date().toISOString(),
    })
    store.writeState({
      accountId: FAKE_BOT_ID,
      syncBuf: "",
      peers: { [FAKE_OWNER]: { lastInboundAt: Date.now() } },
      rejected: [],
      seen: [],
    })
    await runWeixinCli(["send", "[react 🎉]\nCongrats"])
    expect(fake.sends.map((send) => send.text)).toEqual(["Congrats"])
    expect(out.join("")).toBe('Sent to WeChat: {"text":"Congrats"}\n')
    const file = join(process.env.ROVE_HOME_DIR, "reply.md")
    writeFileSync(file, '[react 😂 "final_v2"]\n\nFrom a file\n')
    await runWeixinCli(["send", "--file", file])
    expect(fake.sends.map((send) => send.text)).toEqual(["Congrats", "From a file"])
    exit.mockImplementation(() => {
      throw new Error("exit")
    })
    await expect(runWeixinCli(["send", "[react 👌]"])).rejects.toThrow("exit")
    expect(fake.sends).toHaveLength(2)
  } finally {
    outSpy.mockRestore()
    errSpy.mockRestore()
    exit.mockRestore()
    await fake.stop()
    for (const [key, value] of [
      ["ROVE_HOME_DIR", before.home],
      ["ROVE_TASK_ID", before.task],
    ] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
