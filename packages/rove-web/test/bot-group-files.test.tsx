import { expect, test } from "bun:test"
import { groupMembers } from "@sma1lboy/rove-core/bots/group.ts"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { turnMessages } from "../src/bots/bot-group-messages.ts"
import { Row } from "../src/bots/bot-group-turn.tsx"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { imageKey, imageLoaderFor } from "../src/transcript/transcript-image-store.ts"

const rows = [
  { id: "T-alfred", label: "Alfred", repo: "/bots/alfred", connector: "bot" },
  { id: "T-yuzu", label: "Yuzu", repo: "/bots/yuzu", connector: "bot" },
  { id: "T-far", label: "Far", repo: "/bots/alfred", connector: "bot", machine: { id: "m1", label: "deck" } },
] as unknown as TaskRow[]

async function chat(shown: { readonly taskId: string; readonly path: string }) {
  const model = {
    tasks: createStore({ tasks: rows.slice(0, 2), gates: [], attention: [] }),
    remote: createStore(rows.slice(2)),
    tabs: createStore({}),
    selection: createStore({ taskId: "T-alfred", tabId: null }),
    client: { request: () => Promise.resolve({ base64: "AA==" }) },
    select: () => {},
  } as unknown as AppModel
  const read = { op: "file.read" as const, args: shown }
  const at = rows.find((row) => row.id === shown.taskId)
  imageLoaderFor(model.client).mount(imageKey(`${at?.repo}/${shown.path}`, read), () => null, read)
  await Bun.sleep(0)
  return (id: string, text: string) => {
    const [member] = groupMembers([{ id, taskId: `T-${id}`, name: id }])
    if (!member) throw new Error(id)
    const turn = { seq: 1, text: "q", replies: [{ id: 1, member, state: "done" as const, text }] }
    const m = turnMessages(turn).find((x) => x.ref === "1.1")
    if (!m) throw new Error("reply")
    return renderToStaticMarkup(
      <Row
        m={m}
        head
        task={(taskId) => rows.find((row) => row.id === taskId)}
        locale="en"
        act={{ reply() {}, board() {}, reveal() {}, model }}
        counts={{ quoted: new Map(), threads: new Map() }}
      />,
    )
  }
}

const READY = 'data-image-state="ready"'
const LOADING = 'data-image-state="loading"'

test("two members' files of the same name are each read from the member who wrote the message", async () => {
  const say = await chat({ taskId: "T-yuzu", path: "out.png" })
  expect(say("yuzu", "[out.png](/bots/yuzu/out.png)")).toContain(READY)
  expect(say("alfred", "[out.png](/bots/alfred/out.png)")).toContain(LOADING)
})

test("the same path on two computers is read from the computer of the member who wrote the message", async () => {
  const say = await chat({ taskId: "T-far", path: "out.png" })
  expect(say("far", "[out.png](/bots/alfred/out.png)")).toContain(READY)
  expect(say("alfred", "[out.png](/bots/alfred/out.png)")).toContain(LOADING)
})

test("a member's recording has a player's place and other files a link, until that member is gone", async () => {
  const say = await chat({ taskId: "T-yuzu", path: "out.png" })
  const text = "[run.mp4](/bots/yuzu/run.mp4) [a.csv](/bots/yuzu/a.csv)"
  expect(say("yuzu", text)).toContain('data-media="asking"')
  expect(say("yuzu", text)).toContain('data-mention="file"')
  expect(say("gone", text)).not.toMatch(/data-(media|mention)=/)
})
