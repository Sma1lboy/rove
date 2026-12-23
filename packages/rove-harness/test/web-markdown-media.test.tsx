// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import type { TaskRow } from "rove-bridge/protocol"
import { ArtifactView } from "rove-web/src/artifacts/artifact-view.tsx"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { markdownReady } from "rove-web/src/transcript/markdown/markdown-body.tsx"
import { afterEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  })
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
  let n = 0
  URL.createObjectURL = () => `blob:${++n}`
  URL.revokeObjectURL = () => {}
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const root = createRoot(document.body.appendChild(document.createElement("div")))
afterEach(() => act(async () => root.render(null)))

const rows = [
  { id: "t", repo: "/r/app", workspace: "/r/app-wt" },
  { id: "other", repo: "/r/api", workspace: "/r/api-wt" },
] as unknown as TaskRow[]

function open(path: string, text: string) {
  const client = new BridgeClient("ws://test", "test")
  const asked: string[] = []
  const versions: Record<string, string | Error> = {}
  vi.spyOn(client, "request").mockImplementation(async (op, args) => {
    const { taskId, path: file } = (args ?? {}) as { taskId: string; path: string }
    if (op === "file.read" && file === path) return { base64: btoa(text), size: 1, version: "1" } as never
    if (op !== "file.read" && op !== "media.open") return {} as never
    asked.push(`${op} ${taskId} ${file}`)
    const version = versions[file] ?? "1"
    if (version instanceof Error) throw version
    return (op === "file.read" ? { base64: "AA==", size: 1, version } : { url: `/media/${file}`, size: 1, version }) as never
  })
  const model = new AppModel(client)
  model.tasks.set({ tasks: rows, gates: [], attention: [] } as never)
  const show = async (reloadAt = 0) => {
    await markdownReady
    await act(async () => root.render(<ArtifactView model={model} taskId="t" path={path} kind="md" reloadAt={reloadAt} />))
    await act(async () => void (await new Promise((done) => setTimeout(done, 20))))
  }
  return { show, asked, versions }
}
const all = (selector: string) => [...document.querySelectorAll(selector)]
const picture = () => document.querySelector("[data-image-state='ready'] img")

test("pictures and recordings show, each read from the folder of the Markdown file", async () => {
  const file = open("docs/notes.md", "![a](img/a.png) ![v](../clip.webm) ![s](/r/api-wt/s.wav) [b](./b.jpg) ![x](https://a.test/x.png)")
  await file.show()
  await vi.waitFor(() => expect(all("video, audio")).toHaveLength(2))
  expect([...file.asked].sort()).toEqual([
    "file.read t docs/b.jpg",
    "file.read t docs/img/a.png",
    "media.open other s.wav",
    "media.open t clip.webm",
  ])
  expect(all("[data-image-state='ready'] img")).toHaveLength(2)
  expect(all("[data-image-state='external']")).toHaveLength(1)
  expect(all("[data-path-link]").map((one) => one.textContent)).toContain("b")
})

test("where files are refused, as for a guest, and where one is missing, its link stays", async () => {
  const file = open("docs/notes.md", "![one](g1.png) ![two](g2.webm) ![three](../../out.png) [four](g4.png)")
  file.versions["docs/g1.png"] = new BridgeRequestError("FORBIDDEN", "no")
  file.versions["docs/g4.png"] = new BridgeRequestError("NOT_FOUND", "no")
  file.versions["docs/g2.webm"] = new BridgeRequestError("NOT_FOUND", "no")
  await file.show()
  await vi.waitFor(() => expect(all("[data-path-link]").map((one) => one.textContent)).toEqual(["one", "two", "four"]))
  expect(all("img, video, audio")).toHaveLength(0)
  expect(document.body.textContent).toContain("three")
  expect(file.asked).toHaveLength(3)
})

test("a picture is read again with its text, and stays when that fails", async () => {
  const file = open("docs/notes.md", "![a](c.png)")
  await file.show()
  const first = picture()?.getAttribute("src")
  expect(first).toContain("blob:")
  await file.show(1)
  expect(picture()?.getAttribute("src")).toBe(first)
  file.versions["docs/c.png"] = new BridgeRequestError("NOT_CONNECTED", "no")
  await file.show(2)
  expect(picture()?.getAttribute("src")).toBe(first)
  file.versions["docs/c.png"] = "2"
  await file.show(3)
  expect(picture()?.getAttribute("src")).not.toBe(first)
  file.versions["docs/c.png"] = new BridgeRequestError("NOT_FOUND", "no")
  await file.show(4)
  expect(picture()).toBeNull()
  file.versions["docs/c.png"] = "3"
  await file.show(5)
  expect(picture()).not.toBeNull()
})

test("a picture inside a link is no button of its own", async () => {
  const file = open("docs/notes.md", "[![a](d.png)](next.md)")
  await file.show()
  expect(picture()?.closest("[data-path-link]")).not.toBeNull()
  expect(picture()?.closest("button")).toBeNull()
})
