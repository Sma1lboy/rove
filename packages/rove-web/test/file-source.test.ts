import { expect, test } from "bun:test"
import type { DiskText } from "rove-bridge/protocol"
import { BridgeRequestError } from "../src/bridge.ts"
import { TEXT_PART_CHARS, fileSource } from "../src/files/file-source.ts"
import { lastReply, requestRemembered } from "../src/lib/remembered.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"

const ROWS = { tasks: createStore(null), remote: createStore([]) }

type Args = Record<string, unknown>

function open(answer: (op: string, args: Args, nth: number) => unknown, path = "a.txt") {
  const asked: Args[] = []
  const request = async (op: string, args: Args) => answer(op, args, asked.push({ op, ...args }))
  return { asked, source: fileSource({ client: { request }, ...ROWS } as unknown as AppModel, "T1", path) }
}

const cut = (text: string, rev: string, args: Args, size: number) => {
  const from = Number(args.from)
  const more = from + size < text.length ? { more: true } : {}
  return { path: "/w/a.txt", file: { text: text.slice(from, from + size), rev, ...more } }
}

test("a long file is put together from its parts, and read again when it changes in between", async () => {
  const { source, asked } = open((_op, args, nth) =>
    cut(nth < 2 ? "old old old" : "new new new", nth < 2 ? "1" : "2", args, 4),
  )
  expect(await source.read()).toEqual({ text: "new new new", rev: "2" })
  expect(asked.map(({ from, known }) => [from, known])).toEqual([
    [0, undefined],
    [4, "1"],
    [0, undefined],
    [4, "2"],
    [8, "2"],
  ])
})

test("Edit takes the text the view already has, or waits for it, and fetches only what the view did not have", async () => {
  const model = (disk: { text: string; rev: string }, view: Promise<unknown>) => {
    const asked: string[] = []
    const request = async (op: string, args: Args) => {
      asked.push(op)
      if (op === "diff.file") return view
      return { path: "/w/a.txt", file: args.known === disk.rev ? "unchanged" : disk }
    }
    return { asked, model: { client: { request }, ...ROWS } as unknown as AppModel }
  }
  const params = { taskId: "T1", path: "a.txt", scope: "working", content: true }
  const seen = { kind: "code", text: "seen", rev: "1" }
  for (const [disk, wanted] of [
    [{ text: "never sent", rev: "1" }, "seen"],
    [{ text: "newer", rev: "2" }, "newer"],
  ] as const) {
    const view = Promise.withResolvers<unknown>()
    const { model: m, asked } = model(disk, view.promise)
    const shown = requestRemembered(m, "diff.file", params)
    const read = fileSource(m, "T1", "a.txt").read()
    await Bun.sleep(1)
    expect(asked).toEqual(["diff.file"])
    view.resolve(seen)
    await shown
    expect(await read).toEqual({ text: wanted, rev: disk.rev })
    expect(await fileSource(m, "T1", "a.txt").read()).toEqual({ text: wanted, rev: disk.rev })
    expect(asked).toEqual(["diff.file", "files.text", "files.text"])
  }
  const lost = model({ text: "asked for", rev: "1" }, Promise.reject(new Error("lost")))
  requestRemembered(lost.model, "diff.file", params).catch(() => {})
  expect(await fileSource(lost.model, "T1", "a.txt").read()).toEqual({ text: "asked for", rev: "1" })
})

test("a long text is sent in parts and the last one saves it", async () => {
  let got = ""
  const { source, asked } = open((_op, args) => {
    expect(args.offset ?? 0).toBe(got.length)
    got += args.text
    return args.more ? { staged: "s1" } : { rev: "2" }
  })
  const text = "0123456789".repeat(Math.ceil((2.5 * TEXT_PART_CHARS) / 10))
  expect(await source.write(text, "1")).toEqual({ rev: "2" })
  expect(got === text).toBe(true)
  expect(asked.map(({ more, staged }) => [more, staged])).toEqual([
    [true, undefined],
    [true, "s1"],
    [undefined, "s1"],
  ])
})

test("a conflict with a long file brings the whole file", async () => {
  const { source } = open((op, args) =>
    op === "files.save"
      ? { conflict: { text: "", rev: "2", readOnly: "too-large" } }
      : cut("theirs, long", "2", args, 5),
  )
  expect(await source.write("mine", "1")).toEqual({ conflict: { text: "theirs, long", rev: "2" } as DiskText })
})

test("a file another program turned into UTF-8 is shown and saved as UTF-8", async () => {
  let turned = false
  const { source, asked } = open((op, _args, nth) => {
    if (op === "files.text")
      return {
        path: "/w/c.txt",
        file: turned ? { text: "城市", rev: "2" } : { text: "城", rev: "1", encoding: "gb18030" },
      }
    if (nth > 3) return { rev: "3" }
    turned = true
    return { conflict: { text: "鍩庡競", rev: "2", encoding: "gb18030" } }
  }, "c.txt")
  source.pick("gb18030")
  await source.read()
  expect(await source.write("城!", "1")).toEqual({ conflict: { text: "城市", rev: "2" } as DiskText })
  await source.write("城!", "2")
  expect(asked.at(-1)?.encoding).toBeUndefined()
})

test("a file is saved in the encoding it was read in, and says what that cannot hold", async () => {
  const { source, asked } = open((op, args) => {
    if (op === "files.text") return { path: "/w/b.txt", file: { text: "城", rev: "1", encoding: args.encoding } }
    if (String(args.text).includes("한")) throw new BridgeRequestError("NOT_IN_ENCODING", "gb18030 has no 한")
    return { rev: "2" }
  }, "b.txt")
  source.pick("gb18030")
  await source.read()
  await source.write("城市", "1")
  expect(asked.map(({ encoding }) => encoding)).toEqual(["gb18030", "gb18030"])
  await expect(source.write("한", "2")).rejects.toThrow("GBK / GB18030 has no 한")
})

const olderRove = (args: Args) => {
  if (args.more || args.staged || args.offset || args.encoding)
    throw new BridgeRequestError("MACHINE_VERSION_SKEW", "deck runs an older Rove")
  return { rev: "2" }
}

test("an older Rove gets a long UTF-8 text whole, up to the 4 MB it takes", async () => {
  const { source, asked } = open((_op, args) => olderRove(args))
  const text = "0123456789".repeat((2 * TEXT_PART_CHARS) / 10)
  expect(await source.write(text, "1")).toEqual({ rev: "2" })
  expect(asked.at(-1)).toEqual({ op: "files.save", taskId: "T1", path: "a.txt", base: "1", text })
  expect(asked).toHaveLength(2)
  await expect(source.write("x".repeat(4 * TEXT_PART_CHARS + 1), "2")).rejects.toThrow("older Rove")
})

test("an older Rove is never sent a text of another encoding as UTF-8", async () => {
  const { source, asked } = open(
    (op, args) =>
      op === "files.text" ? { path: "/w/d.txt", file: { text: "城", rev: "1", encoding: "gb18030" } } : olderRove(args),
    "d.txt",
  )
  await source.read()
  await expect(source.write("城".repeat(TEXT_PART_CHARS + 1), "1")).rejects.toThrow("older Rove")
  await expect(source.write("城", "1")).rejects.toThrow("older Rove")
  expect(asked.filter(({ op, encoding }) => op === "files.save" && !encoding)).toEqual([])
})

test("a reload asked for while an older request is on its way sends its own, and that answer is kept", async () => {
  const answers: ((value: string) => void)[] = []
  const client = { request: () => new Promise<string>((done) => answers.push(done)) } as unknown as AppModel["client"]
  const older = requestRemembered<string>(client, "diff.file", { path: "a" })
  const reload = requestRemembered<string>(client, "diff.file", { path: "a" }, { again: true })
  const joined = requestRemembered<string>(client, "diff.file", { path: "a" })
  expect(answers.length).toBe(2)
  answers[0]?.("old")
  answers[1]?.("new")
  expect(await Promise.all([older, reload, joined])).toEqual(["old", "new", "new"])
  expect(lastReply<string>(client, "diff.file", { path: "a" })).toBe("new")
})
