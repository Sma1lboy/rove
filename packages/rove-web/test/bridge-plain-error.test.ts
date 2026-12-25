import { expect, test } from "bun:test"
import { WorktreePathTakenError } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { locale } from "../src/i18n/index.ts"
import { FakeSocket, connected, fakePage } from "./fixtures/fake-bridge-socket.ts"

fakePage()

async function refusedWith(message: string): Promise<string> {
  locale.set("en")
  const client = await connected()
  const asked = client.request("files.save", { taskId: "T1", path: "a.txt", text: "x" })
  const ws = FakeSocket.all[0]
  const req = ws.sent.find((s) => s.op === "files.save")
  ws.onmessage?.({ data: JSON.stringify({ id: req?.id, ok: false, error: { code: "INTERNAL", message } }) })
  return asked.then(
    () => "",
    (err: Error) => err.message,
  )
}

test("a write refused because the disk is full says so in words", async () => {
  expect(await refusedWith("ENOSPC: no space left on device, write")).toBe(
    "The disk is full. Free some space, then try again",
  )
})

test("a write refused for lack of permission says so and keeps the path", async () => {
  expect(await refusedWith("EACCES: permission denied, open '/w/a.txt'")).toBe(
    "Rove has no permission to read or write this: EACCES: permission denied, open '/w/a.txt'",
  )
})

test("a file Rove may not touch is named by its path alone", async () => {
  expect(await refusedWith("Rove is not allowed to do this with /w/a.txt")).toBe(
    "Rove has no permission to read or write this: /w/a.txt",
  )
})

test("a folder standing where the session's was is named, with what to do", async () => {
  expect(await refusedWith(new WorktreePathTakenError("/w/otter").message)).toBe(
    "Another folder is where this session's was. Move or rename it, then try again: /w/otter",
  )
})

test("any other refusal keeps the bridge's own words", async () => {
  expect(await refusedWith("a.txt is a link to nothing")).toBe("a.txt is a link to nothing")
})

test("a request cut off by a dropped connection says the connection dropped", async () => {
  locale.set("en")
  const client = await connected()
  const asked = client.request("task.land", { taskId: "T1" })
  FakeSocket.all[0].onclose?.()
  const said = await asked.then(
    () => "",
    (err: Error) => err.message,
  )
  expect(said).toBe("The connection dropped before Rove answered, so check before trying again")
})
