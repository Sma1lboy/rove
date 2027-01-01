import { expect, test } from "bun:test"
import { document } from "../src/dom/document.ts"
import "../src/dom/window.ts"

const G = globalThis as any

test("a removed list takes the boxes of its markers with it, and what it was animating", async () => {
  const sent: any[] = []
  G.__host = (op: string, arg: string) => op === "batch" && sent.push(...JSON.parse(arg))
  G.__sync = (asked: string) => {
    const at = asked.indexOf(" ")
    sent.push(...JSON.parse(asked.slice(at + 1)))
    return JSON.stringify(asked.slice(0, at).split(",").map(() => [0, 0, 100, 20, 0, 0, 100, 20]))
  }
  const { byId } = await import("../src/box/state.ts")
  await import("../src/box/resize.ts")
  const { flush } = await import("../src/box/flush.ts")
  const animations = await import("../src/capabilities/animation-css.ts")
  animations.install()
  const live = () => {
    const drawn = new Set<number>()
    for (const [op, id] of sent) op === "n" ? drawn.add(id) : op === "x" && drawn.delete(id)
    return drawn.size
  }
  const list = `<ol class="list-decimal"><li>one</li><li>two</li></ol><p class="animate-mark-pulse">*</p>`

  document.body.innerHTML = "<p>kept</p>"
  flush()
  const [boxes, nodes] = [byId.size, live()]

  const box = document.createElement("div")
  box.innerHTML = list
  document.body.appendChild(box)
  flush()
  const first = document.querySelector("li")
  const moving = box.querySelector("p")
  const drawn = byId.size
  expect(first.pb.text).toBe("1. ")
  expect(drawn).toBeGreaterThan(boxes)
  expect(moving.getAnimations()).toHaveLength(1)

  for (const name of ["font-bold", ""]) {
    first.setAttribute("class", name)
    flush()
    expect([byId.size, live()]).toEqual([drawn, nodes + drawn - boxes])
  }

  box.remove()
  flush()
  expect([byId.size, live()]).toEqual([boxes, nodes])
  expect(moving.getAnimations()).toHaveLength(0)

  document.body.appendChild(box)
  flush()
  expect(byId.size).toBe(drawn)
  box.remove()
  flush()
})
