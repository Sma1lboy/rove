import { expect, test } from "bun:test"
import "../src/dom/document.ts"
import "../src/dom/window.ts"
import { SourceDocument as Parsed } from "../src/capabilities/webview-document.ts"

const html = (page: { documentElement: { innerHTML: string } }) => page.documentElement.innerHTML

test("a page nobody changes is written back as it came", () => {
  const source = `<!doctype html><html lang=en><head><title>a <b> & <img src=x></title><style>a > b{}</style></head>
<body data-x='1 > 0'>&copy; <!-- <img src="no"> --><script>if (a < b && "<img src=y>") go()</script><svg><image href="p.png"/></svg><img alt="a &copy; b" src=pic.png></body></html>`
  const page = new Parsed(source)
  expect(html(page)).toBe(source)
  expect(page.querySelectorAll("img[src]").map((el: any) => el.getAttribute("src"))).toEqual(["pic.png"])
  expect(page.querySelectorAll("script")[0].textContent).toBe(`if (a < b && "<img src=y>") go()`)
})

test("what is changed is written anew, and only that", () => {
  const page = new Parsed(`<link rel=stylesheet href="a.css?x=1&amp;y=2"><p>kept & left</p><img src="a.png" srcset="b.png 2x"><style>a{}</style>`)
  const [link] = page.querySelectorAll("link")
  expect(link.getAttribute("href")).toBe("a.css?x=1&y=2")
  const style = page.createElement("style")
  style.media = "print"
  style.textContent = "p > a{}"
  link.replaceWith(style)
  const [img] = page.querySelectorAll("img[src]")
  img.setAttribute("src", "data:,")
  img.removeAttribute("srcset")
  page.querySelectorAll("style")[1].textContent = "b{}"
  expect(html(page)).toBe(
    `<style media="print">p > a{}</style><p>kept & left</p><img src="data:,"></img><style>b{}</style>`,
  )
})
