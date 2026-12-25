import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { TermComposer } from "../src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, setDraft } from "../src/terminal/composer/term-drafts.ts"
import { quoteOf, splitRefs, useAttachments } from "../src/transcript/attachments.tsx"
import { reclaimQueued } from "../src/transcript/queue/queue-list.tsx"
import { backInComposer, isPlaced } from "../src/transcript/rewind/set-aside.ts"

const HELD = { id: "q-1", text: "then the tests" }
const row = { ...HELD, tabId: "tab-1", waits: "aside" }

function page(taskId: string) {
  const key = draftKey(taskId, "tab-1")
  const cancels: { id: string; draft: string }[] = []
  const opened = new Set<() => void>()
  const state = { down: false }
  const request = async (op: string, args: { id: string }) => {
    if (op === "queue.list") return { items: [row] }
    cancels.push({ id: args.id, draft: getDraft(key) })
    if (state.down) throw new Error("offline")
    return { cancelled: true }
  }
  const onOpen = (listener: () => void) => {
    opened.add(listener)
    return () => opened.delete(listener)
  }
  const model = { client: { request, onOpen } } as unknown as AppModel
  return { model, key, cancels, state, reopen: () => [...opened].map((listener) => listener()) }
}

test("a waiting prompt leaves the queue only once its text is in the message box", () => {
  const { model, key, cancels } = page("t-order")
  setDraft(key, "half typed")
  backInComposer(model, "t-order", "tab-1", [HELD], { text: "fix it" })
  expect(cancels).toEqual([{ id: "q-1", draft: "fix it\n\nthen the tests\n\nhalf typed" }])
})

test("when the link drops before the queue lets go, it is asked again and the text is never put in twice", async () => {
  const { model, key, cancels, state, reopen } = page("t-drop")
  state.down = true
  backInComposer(model, "t-drop", "tab-1", [HELD])
  await Bun.sleep(0)
  expect(isPlaced("t-drop", row)).toBe(true)
  backInComposer(model, "t-drop", "tab-1", [HELD])
  await Bun.sleep(0)
  expect(getDraft(key)).toBe("then the tests")
  state.down = false
  const before = cancels.length
  reopen()
  expect(cancels.length).toBeGreaterThan(before)
})

test("a prompt nobody has put in a box stays in sight, and a stopped terminal does not take it", async () => {
  const { model, key, cancels } = page("t-lost")
  expect(isPlaced("t-lost", row)).toBe(false)
  await reclaimQueued(model, "t-lost", "tab-1")
  expect(cancels).toEqual([])
  expect(getDraft(key)).toBe("")
  backInComposer(model, "t-lost", "tab-1", [HELD])
  expect(isPlaced("t-lost", { ...row, text: "another prompt under a reused id" })).toBe(false)
})

test("a stopped terminal gives back the messages that waited, never the engine restart", async () => {
  const items = [
    { id: "q-1", tabId: "tab-1", text: "restart", waits: "engine", restart: { effort: "high" } },
    { id: "q-2", tabId: "tab-1", text: "then the tests", waits: "engine" },
  ]
  const cancelled: string[] = []
  const request = async (op: string, args: { id: string }) => {
    if (op === "queue.list") return { items }
    cancelled.push(args.id)
    return { cancelled: true }
  }
  await reclaimQueued({ client: { request } } as unknown as AppModel, "t-restart", "tab-1")
  expect(cancelled).toEqual(["q-2"])
  expect(getDraft(draftKey("t-restart", "tab-1"))).toBe("then the tests")
})

const KEPT_IN = "/h/.rove/attachments"

test("a message goes back with its files as files, however it carried them", () => {
  const sent = `look\n\nimages[0]: ${KEPT_IN}/attach-20261223-ab12-my-shot.png\npdf[1]: ${KEPT_IN}/attach-20261223-cd34-spec.pdf\nfiles[2]: ${KEPT_IN}/attach-20261223-ef56.csv`
  const named = (said: Parameters<typeof splitRefs>[0]) => {
    const { text, files } = splitRefs(said)
    return [text, files.map((file) => [file.kind, file.name])]
  }
  expect(named({ text: sent })).toEqual([
    "look",
    [
      ["image", "my-shot.png"],
      ["pdf", "spec.pdf"],
      ["file", "attach-20261223-ef56.csv"],
    ],
  ])
  const pasted = `${KEPT_IN}/transcript-0f.png`
  expect(named({ text: "from a bot", images: [pasted, pasted], files: ["/h/a.pdf", "/h/b.csv"] })).toEqual([
    "from a bot",
    [
      ["image", "transcript-0f.png"],
      ["pdf", "a.pdf"],
      ["file", "b.csv"],
    ],
  ])
  expect(splitRefs({ text: "  images[0] is the first one\n" }).text).toBe("  images[0] is the first one\n")
  expect(quoteOf({ text: sent })).toBe("look")
  expect(quoteOf({ text: `images[0]: ${pasted}` })).toBe("transcript-0f.png")
})

test("the message and the waiting prompt put their files in every message box of the session, once", async () => {
  const asked: unknown[] = []
  const model = {
    tasks: createStore({ tasks: [{ id: "t-files" }], gates: [] }),
    remote: createStore([]),
    tabs: createStore({}),
    client: {
      on: () => () => {},
      onOpen: () => () => {},
      request: async (op: string, args: object) => {
        if (op === "attachment.get") asked.push(args)
        return {}
      },
    },
  } as unknown as AppModel
  const shot = `${KEPT_IN}/attach-20261223-ab12-shot.png`
  const waiting = { id: "q-9", text: `then this\n\nfiles[0]: ${KEPT_IN}/attach-20261223-cd34-notes.csv` }
  const first = { text: `look\n\nimages[0]: ${shot}`, images: [shot] }
  backInComposer(model, "t-files", "tab-1", [waiting], first)
  backInComposer(model, "t-files", "tab-1", [waiting])
  expect(getDraft(draftKey("t-files", "tab-1"))).toBe("look\n\nthen this")
  expect(asked).toEqual([{ taskId: "t-files", path: shot }])
  for (const chat of [true, false]) {
    const box = renderToStaticMarkup(<TermComposer model={model} taskId="t-files" tabId="tab-1" chat={chat} />)
    expect(box.match(/title="[^"]*\.(?:png|csv)[^"]*"/g)).toEqual(['title="shot.png"', 'title="notes.csv"'])
  }
})

test("the new session form still reads the files a failed start left for it", () => {
  const before = globalThis.sessionStorage
  const kept = new Map<string, string>()
  const getItem = (key: string) => kept.get(key) ?? null
  Object.assign(globalThis, { sessionStorage: { getItem, setItem: (key: string, v: string) => void kept.set(key, v) } })
  const Form = () => useAttachments({} as AppModel, () => {}, "form").attachments.map((file) => file.name)
  try {
    expect(renderToStaticMarkup(<Form />)).toBe("")
    kept.set("form", JSON.stringify([{ id: "1", name: "shot.png", mime: "image/png", path: "/h/shot.png" }]))
    expect(renderToStaticMarkup(<Form />)).toBe("shot.png")
  } finally {
    Object.assign(globalThis, { sessionStorage: before })
  }
})
