import { expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"
import { nudgeReplay, replayFrame } from "../src/ghostty/replay.ts"

test("replay and the temporary one-row resize stay hidden until the final live paint", () => {
  let paints = 0
  const frame = replayFrame(() => paints++)
  frame.parsed()
  frame.live()
  frame.rendered()
  expect(paints).toBe(0)
  frame.resized()
  frame.rendered()
  expect(paints).toBe(0)
  frame.live()
  expect(paints).toBe(0)
  frame.rendered()
  frame.rendered()
  expect(paints).toBe(1)
})

test("the final resize uses the layout measured after the temporary resize", async () => {
  const sent: unknown[] = []
  let size = { cols: 80, rows: 24 }
  const client = {
    async request(op: string, args: unknown) {
      sent.push([op, args])
      size = { cols: 134, rows: 38 }
    },
  } as unknown as BridgeClient
  await nudgeReplay(client, "s", () => size)
  expect(sent).toEqual([
    ["term.resize", { stream: "s", cols: 80, rows: 23 }],
    ["term.resize", { stream: "s", cols: 134, rows: 38 }],
  ])
})
