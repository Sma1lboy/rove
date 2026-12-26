// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { useRemoteTarget } from "rove-web/src/new-session/new-session-machine.tsx"
import { afterEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const root = createRoot(document.body.appendChild(document.createElement("div")))
afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
})

test("a session started again on another computer never loses its workspace while that computer's list comes in", async () => {
  let answer = (_: unknown) => {}
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string) =>
    new Promise((done) => {
      if (op === "machines.repos") answer = done
    })) as never)
  const model = new AppModel(client)
  const seed = { machine: "deck", repo: "/w/acme-api" }
  const choice = { engine: "claude", wanted: "claude", setEngine: () => {}, engines: [] }
  const drawn: { loaded: boolean; ref: string | undefined }[] = []
  function Form() {
    const at = useRemoteTarget(model, seed, choice)
    drawn.push({ loaded: at.remoteList.loaded, ref: at.pick?.ref })
    return null
  }
  await act(async () => root.render(<Form />))
  expect(drawn.at(-1)).toEqual({ loaded: false, ref: "/w/acme-api" })
  await act(async () =>
    answer({ repos: [{ id: "github.com/acme/api", primary: "/w/acme-api", checkouts: ["/w/acme-api"] }] }),
  )
  expect(drawn.at(-1)).toEqual({ loaded: true, ref: "github.com/acme/api" })
  expect(drawn.filter((one) => one.ref === undefined)).toEqual([])
})
