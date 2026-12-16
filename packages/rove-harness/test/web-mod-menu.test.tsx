// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { ModsView } from "rove-web/src/mods/mods-view.tsx"
import { modFocus } from "rove-web/src/ui.ts"

vi.hoisted(() => {
  for (const name of ["localStorage", "sessionStorage"]) {
    const values = new Map<string, string>()
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
        clear: () => values.clear(),
      },
    })
  }
  window.matchMedia = (query) => ({ matches: query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  localStorage.clear()
  sessionStorage.clear()
  vi.restoreAllMocks()
})

test("a mod menu stays local until a choice or custom value is sent", async()=>{
  const client=new BridgeClient("ws://test","test")
  const model=new AppModel(client)
  const request=vi.spyOn(client,"request").mockResolvedValue({})
  modFocus.set("demo")
  model.mods.set([{plugin:"demo",id:"main",title:"Demo",tree:{type:"menu",key:"model",label:"Model",items:[
    {key:"slow",label:"Slow",checked:true},{key:"off",label:"Off",disabled:true},{key:"fast",label:"Fast"}
  ],other:{key:"custom",label:"Other"}}}])
  root=createRoot(container)
  await act(async()=>root?.render(<ModsView model={model}/>))
  const trigger=container.querySelector("button")!
  const open=async()=>act(async()=>trigger.click())
  const rows=()=>document.querySelectorAll<HTMLElement>('[role="option"]')
  await open()
  expect(container.querySelector('[role="listbox"]')).toBeNull()
  expect(rows()[0]?.getAttribute("aria-selected")).toBe("true")
  expect(rows()[1]?.getAttribute("aria-disabled")).toBe("true")
  await act(async()=>rows()[1]?.click())
  await act(async()=>{document.activeElement?.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))})
  expect(document.activeElement).toBe(trigger)
  await open()
  await act(async()=>{document.body.dispatchEvent(new MouseEvent("pointerdown",{bubbles:true}))})
  expect(rows()).toHaveLength(0)
  expect(request).not.toHaveBeenCalled()
  await open()
  await act(async()=>rows()[2]?.click())
  expect(request).toHaveBeenCalledWith("mod.press",{plugin:"demo",pane:"main",key:"fast"})
  expect(document.activeElement).toBe(trigger)
  await open()
  await act(async()=>rows()[3]?.click())
  const input=document.querySelector("input")!
  expect(document.activeElement).toBe(input)
  await act(async()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")?.set?.call(input,"typed")
    input.dispatchEvent(new Event("input",{bubbles:true}))
  })
  await act(async()=>{input.form?.requestSubmit()})
  expect(request).toHaveBeenLastCalledWith("mod.submit",{plugin:"demo",pane:"main",key:"custom",value:"typed"})
  expect(request).toHaveBeenCalledTimes(2)
  expect(document.activeElement).toBe(trigger)
})

test("one key press in a mod menu sends at most one choice and never opens Other in passing", async () => {
  const client = new BridgeClient("ws://test", "test")
  const model = new AppModel(client)
  const request = vi.spyOn(client, "request").mockResolvedValue({})
  modFocus.set("demo")
  model.mods.set([{ plugin: "demo", id: "main", title: "Demo", tree: { type: "menu", key: "model", label: "Model", items: [
    { key: "slow", label: "Slow", checked: true }, { key: "fast", label: "Fast" }, { key: "auto", label: "Auto" },
  ], other: { key: "custom", label: "Other" } } }])
  root = createRoot(container)
  await act(async () => root?.render(<ModsView model={model} />))
  await act(async () => container.querySelector("button")!.click())
  const press = (key: string, init: KeyboardEventInit = {}) =>
    act(async () => {
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }))
    })
  await press("a", { ctrlKey: true })
  await press("a", { metaKey: true })
  await press("End", { shiftKey: true })
  await press("ArrowDown", { shiftKey: true })
  await press(" ", { shiftKey: true })
  expect(request).not.toHaveBeenCalled()
  expect(document.querySelector("input:not([type=hidden])")).toBeNull()
  await press("ArrowDown")
  await press("Enter")
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith("mod.press", { plugin: "demo", pane: "main", key: "fast" })
})
