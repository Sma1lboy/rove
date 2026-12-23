// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { ArtifactView } from "rove-web/src/artifacts/artifact-view.tsx"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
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
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const root = createRoot(document.body.appendChild(document.createElement("div")))
afterEach(() => act(async () => root.render(null)))

const lost = new BridgeRequestError("NOT_CONNECTED", "not connected to rove")
const gone = new BridgeRequestError("NOT_FOUND", "no such file")

function open(path: string) {
  const client = new BridgeClient("ws://test", "test")
  let answer: string | Error = "1"
  const opened: (() => void)[] = []
  vi.spyOn(client, "request").mockImplementation(async (op) => {
    if (op !== "media.open") return {} as never
    if (answer instanceof Error) throw answer
    return { url: `/media/x/${path}?v=${answer}`, size: 10, version: answer } as never
  })
  vi.spyOn(client, "onOpen").mockImplementation((hook) => {
    opened.push(hook)
    return () => void opened.splice(opened.indexOf(hook), 1)
  })
  const model = new AppModel(client)
  const show = (reloadAt: number) =>
    act(async () => root.render(<ArtifactView model={model} taskId="t" path={path} kind="audio" reloadAt={reloadAt} />))
  return {
    show,
    answers: (next: string | Error) => {
      answer = next
    },
    reconnect: () => act(async () => [...opened].forEach((hook) => hook())),
  }
}
const player = () => document.querySelector("audio")

test("a sound stays on screen when its file changes just as the connection drops, and is read again afterwards", async () => {
  const file = open("a.wav")
  await file.show(0)
  const first = player()
  expect(first?.getAttribute("src")).toContain("v=1")
  file.answers(lost)
  await file.show(1)
  expect(player()).toBe(first)
  file.answers("2")
  await file.reconnect()
  expect(player()?.getAttribute("src")).toContain("v=2")
})

test("a sound that is read again starts a new player, and one whose file is gone says so", async () => {
  const file = open("b.wav")
  await file.show(0)
  const first = player()
  await file.show(1)
  expect(player()).not.toBeNull()
  expect(player()).not.toBe(first)
  file.answers(gone)
  await file.show(2)
  expect(player()).toBeNull()
  expect(document.body.textContent).toContain("The file is gone.")
  file.answers("1")
  await file.show(3)
  expect(player()).not.toBeNull()
})
