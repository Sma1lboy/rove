// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { useDropSettle } from "rove-web/src/lib/drop-settle.ts"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  vi.useRealTimers()
})

let drop: (saved: Promise<unknown>) => void = () => {}
const released = vi.fn()

function List({ saved }: { saved: readonly string[] }) {
  drop = useDropSettle(saved, released).settle
  return null
}

const mount = async (saved: readonly string[]) => {
  released.mockClear()
  root = createRoot(container)
  await act(async () => root?.render(<List saved={saved} />))
}

test("a dropped order is held after the save answers, until the saved list arrives", async () => {
  await mount(["a", "b"])
  await act(async () => drop(Promise.resolve()))
  expect(released).not.toHaveBeenCalled()
  await act(async () => root?.render(<List saved={["b", "a"]} />))
  expect(released).toHaveBeenCalledTimes(1)
})

test("a save that fails lets go at once", async () => {
  await mount(["a", "b"])
  await act(async () => drop(Promise.reject(new Error("refused"))))
  expect(released).toHaveBeenCalledTimes(1)
})

test("a saved list that never arrives is given up on", async () => {
  vi.useFakeTimers()
  await mount(["a", "b"])
  await act(async () => drop(Promise.resolve()))
  expect(released).not.toHaveBeenCalled()
  await act(async () => vi.advanceTimersByTime(3000))
  expect(released).toHaveBeenCalledTimes(1)
})
