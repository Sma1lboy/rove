import { expect, test } from "bun:test"
import { BridgeRequestError } from "../src/bridge.ts"
import { FakeSocket, advance, connected, dropAndWaitForRetry, fakePage } from "./fixtures/fake-bridge-socket.ts"

fakePage()

function reopened(): FakeSocket {
  dropAndWaitForRetry()
  const ws = FakeSocket.all.at(-1) as FakeSocket
  ws.open()
  ws.answerHello()
  return ws
}

const codeOf = (asked: Promise<unknown>) =>
  asked.then(
    () => "answered",
    (err: unknown) => (err instanceof BridgeRequestError ? err.code : String(err)),
  )

test("a read in flight when the connection drops is asked again and answers its caller", async () => {
  const client = await connected()
  const asked = client.request<{ files: string[] }>("files.list", { taskId: "T1" })
  const ws = reopened()
  for (let i = 0; i < 5; i++) await Promise.resolve()
  const again = ws.sent.find((s) => s.op === "files.list")
  expect(again?.args).toEqual({ taskId: "T1" })
  ws.onmessage?.({ data: JSON.stringify({ id: again?.id, ok: true, result: { files: ["a.ts"] } }) })
  expect(await asked).toEqual({ files: ["a.ts"] })
})

test("a write in flight when the connection drops is never sent again", async () => {
  const client = await connected()
  const asked = codeOf(client.request("task.land", { taskId: "T1" }))
  const ws = reopened()
  for (let i = 0; i < 5; i++) await Promise.resolve()
  expect(await asked).toBe("NOT_CONNECTED")
  expect(ws.sent.map((s) => s.op)).not.toContain("task.land")
})

test("a read asked again gives up when the next connection fails too", async () => {
  const client = await connected()
  const asked = codeOf(client.request("files.list", { taskId: "T1" }))
  dropAndWaitForRetry()
  FakeSocket.all.at(-1)?.onclose?.()
  expect(await asked).toBe("NOT_CONNECTED")
})

test("a read that gets no answer for a minute fails instead of waiting forever", async () => {
  const client = await connected()
  const ws = FakeSocket.all[0]
  const asked = codeOf(client.request("files.list", { taskId: "T1" }))
  for (let waited = 0; waited < 60_000; waited += 1000) {
    advance(1000)
    ws.answerHello()
    await Promise.resolve()
  }
  expect(await asked).toBe("NO_ANSWER")
})
