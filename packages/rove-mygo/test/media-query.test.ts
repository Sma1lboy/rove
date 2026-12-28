import { expect, test } from "bun:test"
import { install } from "../src/capabilities/window-state.ts"
import { watched } from "../src/css/media.ts"
import "../src/dom/window.ts"

const G = globalThis as any
const DARK = "(prefers-color-scheme: dark)"
const turn = (dark: boolean) => G.__event({ t: "scheme", dark })

install()

test("whoever listens to a media query hears each change of the setting until they stop", () => {
  turn(false)
  const query = G.matchMedia(DARK),
    heard: string[] = []
  const a = () => heard.push(`a ${query.matches}`),
    b = () => heard.push(`b ${query.matches}`)
  const after = (dark: boolean) => {
    turn(dark)
    return heard.splice(0)
  }
  query.addEventListener("change", a)
  query.addListener(b)
  expect(after(true)).toEqual(["a true", "b true"])
  expect(after(true)).toEqual([])
  query.removeEventListener("change", a)
  expect(after(false)).toEqual(["b false"])
  query.removeListener(b)
  expect(after(true)).toEqual([])
  query.addEventListener("change", a)
  expect(after(false)).toEqual(["a false"])
  query.removeEventListener("change", a)
})

test("a media query nobody listens to answers with the present and is not kept", () => {
  turn(false)
  const query = G.matchMedia(DARK),
    kept = () => [...watched].includes(query),
    hear = () => {}
  turn(true)
  expect(query.matches).toBe(true)
  expect(kept()).toBe(false)
  query.addEventListener("change", hear)
  expect(kept()).toBe(true)
  query.removeEventListener("change", hear)
  expect(kept()).toBe(false)
})
