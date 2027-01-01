import { expect, test } from "bun:test"
import { document } from "../src/dom/document.ts"
import "../src/dom/window.ts"
import "../src/css/restyle.ts"

const picked = (selector: string) => [...document.querySelectorAll(selector)].map((el: any) => el.id).join("")

test("nth-child counts again when children come, go and move", () => {
  document.body.innerHTML = `<ul><li id="a"></li>text<li id="b"></li><li id="c"></li><li id="d"></li></ul>`
  const list = document.querySelector("ul")
  expect([picked("li:nth-child(odd)"), picked("li:nth-child(n+3)"), picked("li:nth-last-child(2)")]).toEqual([
    "ac",
    "cd",
    "c",
  ])
  list.insertBefore(document.querySelector("#d"), list.firstChild)
  expect([picked("li:nth-child(1)"), picked("li:nth-last-child(1)")]).toEqual(["d", "c"])
  document.querySelector("#a").remove()
  expect([picked("li:nth-child(2)"), picked("li:nth-child(4)")]).toEqual(["b", ""])
  document.createElement("ol").append(document.querySelector("#d"))
  expect(picked("li:nth-child(1)")).toBe("b")
})
