import { expect, test } from "bun:test"
import { svg } from "../src/box/svg.ts"

const comp = {
  id: 1,
  inh: { v: { color: "#000" }, fs: 16 },
  sp: new Map([["opacity", "0"]]),
  r: new Map(),
  own: new Map(),
}
const element = (localName: string, at: [string, string][], childNodes: any[] = []) => ({
  nodeType: 1,
  localName,
  C: comp,
  at: Object.assign(new Map(at), { a: at }),
  first: undefined,
  childNodes,
})

test("an svg's own opacity is its box's, a shape's is in the picture", () => {
  const source = svg(
    element(
      "svg",
      [
        ["viewBox", "0 0 9 9"],
        ["opacity", "0.5"],
      ],
      [element("path", [["d", "M0 0h9"]])],
    ),
    9,
  )
  expect(source).toMatch(/^<svg(?![^>]*opacity)[^>]*><path[^>]*opacity="0"/)
})
