import { afterEach, beforeEach, expect, jest, test } from "bun:test"
import { readPaneEnginesOnOutput } from "../src/split/pane-engine-reads.ts"

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

test("split panes are read again only after a side pane printed, or once a minute", () => {
  const handlers = new Map<string, (data: unknown) => void>()
  const client = {
    on: (event: string, handler: (data: unknown) => void) => {
      handlers.set(event, handler)
      return () => handlers.delete(event)
    },
  }
  let reads = 0
  const stop = readPaneEnginesOnOutput(client, "T::tab-1::", () => reads++)
  const say = (stream: string) => handlers.get("term.data")?.({ stream, data: "" })

  jest.advanceTimersByTime(4000)
  expect(reads).toBe(1)
  say("T::tab-1")
  say("T::tab-2::leaf-2")
  jest.advanceTimersByTime(8000)
  expect(reads).toBe(1)
  say("T::tab-1::leaf-2")
  jest.advanceTimersByTime(4000)
  expect(reads).toBe(2)
  jest.advanceTimersByTime(56_000)
  expect(reads).toBe(2)
  jest.advanceTimersByTime(4000)
  expect(reads).toBe(3)
  stop()
  expect(handlers.size).toBe(0)
})
