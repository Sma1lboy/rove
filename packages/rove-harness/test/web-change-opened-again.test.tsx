// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { openDiff } from "rove-web/src/panels/panel-state.ts"
import { usePreviewData } from "rove-web/src/sessions/preview-data.ts"
import { afterEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let root = createRoot(document.body.appendChild(document.createElement("div")))
afterEach(async () => {
  await act(async () => root.unmount())
  root = createRoot(document.body.appendChild(document.createElement("div")))
  vi.restoreAllMocks()
})

test("a change that did not load is read again when it is clicked again, and not once it is shown", async () => {
  const view = { taskId: "T", path: "src/a.ts", scope: "working" } as const
  let waits = true
  const client = new BridgeClient("ws://test", "test")
  const request = vi.spyOn(client, "request").mockImplementation((async (op: string) => {
    if (op !== "diff.file") return new Promise(() => {})
    if (waits) throw new BridgeRequestError("ANSWER_WAITS", "waits")
    return { kind: "diff", text: "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-one\n+two\n" }
  }) as never)
  const asked = () => request.mock.calls.filter(([op]) => op === "diff.file").length
  const model = new AppModel(client)
  let shown: ReturnType<typeof usePreviewData>["loaded"] = null
  function Changes() {
    shown = usePreviewData(model, view, true).loaded
    return null
  }
  await act(async () => root.render(<Changes />))
  expect(shown).toMatchObject({ kind: "text", error: true })
  waits = false
  const before = asked()
  await act(async () => openDiff(view))
  expect(asked()).toBe(before + 1)
  expect(shown).toMatchObject({ kind: "rows" })
  await act(async () => openDiff(view))
  await act(async () => openDiff({ ...view, path: "src/other.ts" }))
  expect(asked()).toBe(before + 1)
})

test("clicking a file again while it is being read does not throw the answer away, and the newest answer stays", async () => {
  const view = { taskId: "T", path: "src/slow.ts", scope: "working" } as const
  const answers: ((text: string) => void)[] = []
  let away = true
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string) => {
    if (op !== "diff.file") return new Promise(() => {})
    if (away) return Promise.reject(new BridgeRequestError("MACHINE_UNREACHABLE", "away"))
    return new Promise((done) => {
      answers.push((text) => done({ kind: "code", text }))
    })
  }) as never)
  const model = new AppModel(client)
  model.remote.set([{ id: "T", workspace: "/w/api", machine: { id: "deck" } }] as never)
  let shown: ReturnType<typeof usePreviewData>["loaded"] = null
  function Changes() {
    shown = usePreviewData(model, view, true).loaded
    return null
  }
  await act(async () => root.render(<Changes />))
  expect(shown).toMatchObject({ kind: "text", error: true })
  away = false
  for (let i = 0; i < 3; i++) await act(async () => openDiff(view))
  expect(answers.length).toBe(3)
  await act(async () => answers[1]?.("second"))
  expect(JSON.stringify(shown)).toContain("second")
  await act(async () => answers[0]?.("first"))
  expect(JSON.stringify(shown)).toContain("second")
  await act(async () => answers[2]?.("third"))
  expect(JSON.stringify(shown)).toContain("third")
})
