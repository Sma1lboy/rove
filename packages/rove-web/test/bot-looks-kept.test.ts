import { afterAll, expect, test } from "bun:test"
import { botFaces, keptLooks, loadBotFace } from "../src/bots/face/face-cache.ts"
import type { AppModel } from "../src/model.ts"

const saved = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => saved.get(k) ?? null,
  setItem: (k: string, v: string) => void saved.set(k, v),
} as Storage
afterAll(() => {
  Reflect.deleteProperty(globalThis, "localStorage")
})

test("a look seen before is ready on the next load, and bad stored data is ignored", () => {
  const look = { hair: "pony", color: "#e9e9ee", acc: ["scarf"] }
  expect(keptLooks(JSON.stringify({ t1: look, t2: null }))).toEqual({
    t1: { images: {}, look },
    t2: { images: {}, plain: true },
  })
  expect(keptLooks("not json")).toEqual({})
  expect(keptLooks(null)).toEqual({})
})

test("only a bot the bridge says has no pictures and no look comes back as its built-in face after a reload", async () => {
  const look = { hair: "bob", color: "#d9774b" }
  const replies: Record<string, object | undefined> = {
    plain: { id: "plain", images: {} },
    built: { id: "built", images: {}, look },
    photo: { id: "photo", images: { idle: "data:image/png;base64,AA" } },
  }
  const model = {
    client: {
      request: (_op: string, { taskId }: { taskId: string }) =>
        replies[taskId] ? Promise.resolve(replies[taskId]) : Promise.reject(new Error("lost")),
    },
  } as unknown as AppModel
  botFaces.set({})
  for (const id of ["plain", "built", "photo", "failed"]) await loadBotFace(model, id)
  expect(keptLooks(saved.get("rove.botLooks") ?? null)).toEqual({
    plain: { images: {}, plain: true },
    built: { images: {}, look },
  })
  replies.plain = replies.photo
  await loadBotFace(model, "plain")
  expect(Object.keys(keptLooks(saved.get("rove.botLooks") ?? null))).toEqual(["built"])
})
