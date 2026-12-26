// @vitest-environment jsdom
import { TextRow } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test } from "vitest"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
let sent: string[] = []

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  sent = []
})

const show = async (value: string) => {
  root ??= createRoot(container)
  await act(async () =>
    root?.render(
      <TextRow settingId="shell" label="Shell" clearLabel="Reset" value={value} onCommit={(next) => sent.push(next)} />,
    ),
  )
}
const field = () => container.querySelector("input") as HTMLInputElement
const type = async (text: string) => {
  await act(async () => field().focus())
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field(), text)
    field().dispatchEvent(new Event("input", { bubbles: true }))
  })
}
const press = (key: string) =>
  act(async () => {
    field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })
const leave = () => act(async () => field().blur())

test("a refused value stays in the field; leaving again is quiet, Enter tries again, Escape goes back", async () => {
  await show("/bin/zsh")
  await type("bash")
  await press("Enter")
  await show("/bin/zsh")
  expect(field().value).toBe("bash")
  expect(sent).toEqual(["bash"])
  await act(async () => field().focus())
  await leave()
  expect(sent).toEqual(["bash"])
  await act(async () => field().focus())
  await press("Enter")
  expect(sent).toEqual(["bash", "bash"])
  await act(async () => field().focus())
  await press("Escape")
  expect(field().value).toBe("/bin/zsh")
  expect(sent).toEqual(["bash", "bash"])
})

test("a value saved in another window is followed, but not while this one is being typed in", async () => {
  await show("/bin/zsh")
  await show("/bin/bash")
  expect(field().value).toBe("/bin/bash")
  await type("/bin/fi")
  await show("/bin/sh")
  expect(field().value).toBe("/bin/fi")
})
