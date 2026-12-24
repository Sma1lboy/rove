import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { type Socket, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { SPACE_CHANNELS, wireSpaces } from "../src/feeds/spaces/space-wiring.ts"
import { SPACE, cleanUpSpaces, spaceSetup, until } from "./space-harness.ts"

const ends: (() => void)[] = []
afterEach(() => {
  for (const end of ends.splice(0).reverse()) end()
  cleanUpSpaces()
})

async function daemon(answer: (name: string) => unknown) {
  const dir = mkdtempSync(join(tmpdir(), "rove-wire-"))
  const path = join(dir, "d.sock")
  const asked: { name: string; payload: Record<string, unknown> }[] = []
  let line: Socket | undefined
  const server = createServer((socket) => {
    line = socket
    let text = ""
    socket.on("data", (chunk) => {
      const lines = (text + chunk).split("\n")
      text = lines.pop() ?? ""
      for (const { id, name, payload } of lines.map((one) => JSON.parse(one))) {
        asked.push({ name, payload })
        socket.write(`${JSON.stringify({ type: "response", id, payload: answer(name) })}\n`)
      }
    })
  })
  await new Promise<void>((done) => server.listen(path, done))
  const client = new RoveDaemonClient(path)
  ends.push(
    () => rmSync(dir, { recursive: true, force: true }),
    () => server.close(),
    () => client.forceDisconnect(),
  )
  const push = (name: string, payload: unknown) => line?.write(`${JSON.stringify({ type: "event", name, payload })}\n`)
  return { client, asked, push }
}

test("the owner and a guest with the same space open both hear one change, once", async () => {
  const { make, share, enter, info, store } = spaceSetup()
  const { client, push } = await daemon(() => ({ spaces: [info] }))
  const { spaces, spaceFeed, resync } = wireSpaces(client)
  spaces.serve(make())
  await resync()
  const guest = await enter(await share("view"), "Bo")
  expect((await guest.request("space.open", {})).ok).toBe(true)
  const heard: [string, unknown][] = []
  const seat = spaceFeed.join({ device: "mac", name: "Mac", draws: true }, (event, data) => heard.push([event, data]))
  await seat.request("space.open", { space: SPACE })
  const written = store.write([{ key: "a", value: 1 }], {
    role: "owner",
    by: { kind: "owner", id: "mac", name: "Mac" },
  })
  push("space.data", { space: SPACE, ...written })
  push("space.sessions", { space: SPACE, sessions: [] })
  const owner = () => heard.filter(([event]) => event !== "spaces").map(([event]) => event)
  const theirs = () => guest.pushed.map(({ event }) => event).filter((event) => event !== "space.info")
  await until(() => owner().length >= 2 && theirs().length >= 2)
  expect(owner()).toEqual(["space.data", "space.sessions"])
  expect(theirs()).toEqual(["space.data", "space.sessions"])
  expect(new Set(SPACE_CHANNELS).size).toBe(SPACE_CHANNELS.length)
})

test("a share request is answered, and after the daemon was away the bridge says where it is again", async () => {
  const { make, info } = spaceSetup()
  const { client, asked, push } = await daemon((name) => (name === "space.list" ? { spaces: [info] } : {}))
  const { spaces, spaceFeed, resync } = wireSpaces(client)
  spaces.serve(make())
  await spaces.answerAt("http://127.0.0.1:7890")
  const again: string[] = []
  const seat = spaceFeed.join({ device: "mac", name: "Mac", draws: true }, (event) => again.push(event))
  await seat.request("space.open", { space: SPACE })
  const told = () => asked.filter(({ name }) => name === "space.links")
  expect(told()).toHaveLength(1)
  client.forceDisconnect()
  await resync()
  await until(() => told().length === 2)
  expect(again).toEqual(["spaces", "space.again"])
  push("space.ask", { bridge: told()[0]?.payload.bridge, id: "q1", op: "space.links.list", in: { space: SPACE } })
  await until(() => asked.some(({ name }) => name === "space.answer"))
  expect(asked.at(-1)?.payload).toMatchObject({ id: "q1", out: { links: [] } })
})
