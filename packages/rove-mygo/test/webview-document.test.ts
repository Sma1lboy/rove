import { expect, test } from "bun:test"
import "../src/dom/document.ts"
import "../src/dom/window.ts"
import { SourceDocument as Parsed, install } from "../src/capabilities/webview-document.ts"
import { bundlePage } from "../../rove-web/src/artifacts/page-bundle.ts"
import { tidyHtml } from "../../rove-web/src/editor/rich/plugins/clipboard.ts"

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

test("one parser serves an artifact page and pasted HTML", async () => {
  install()
  const page = (style: string) =>
    `<html lang=en><head><meta charset=utf-8><title>A & B</title>${style}<script>if (a < b) go()</script></head><body class='x' data-n='1 > 0'><table><tr><td>1</table></body></html>`
  const read = async () => ({ base64: btoa("p > a{}"), size: 7, outside: false })
  const { html } = await bundlePage(page(`<link rel=stylesheet href="a.css">`), "index.html", read as any)
  expect(html).toBe(`<!doctype html><html>${page("<style>p > a{}</style>")}</html>`)
  expect(
    tidyHtml(
      `<html><head><style>p{}</style><title>t</title></head><body><!--StartFragment--><p>a <b>b</b></p><table><tr><td><p>1</p><p>2</p></td></tr></table><script src="x"></script><!--EndFragment--></body></html>`,
    ),
  ).toBe(`<p>a <b>b</b></p><table><tr><td>1<br></br>2</td></tr></table>`)
})
