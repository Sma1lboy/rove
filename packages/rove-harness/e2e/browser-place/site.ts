import { mkdir, writeFile } from "node:fs/promises"
import { connect, createServer } from "node:net"
import { join } from "node:path"

const paragraphs = (n: number, tag = "") =>
  Array.from({ length: n }, (_, i) => `<p style="height:40px;margin:0">${tag} paragraph ${i + 1}</p>`).join("")
const html = (body: string) =>
  new Response(`<!doctype html><meta charset="utf-8"><title>Lesson</title>${body}`, {
    headers: { "Content-Type": "text/html" },
  })
const BOX = `<style>html,body{height:100%;margin:0;overflow:hidden;scroll-behavior:smooth}#nav{float:left;width:15%;height:100%;overflow:auto}main{height:100%;overflow:auto;scroll-behavior:smooth}</style>`

export const elsewhere = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => html(`elsewhere${paragraphs(100)}`) })
export const site = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const { pathname } = new URL(req.url)
    if (pathname === "/slow.png") {
      await Bun.sleep(2500)
      return new Response("", { status: 404 })
    }
    if (pathname === "/box") return html(`${BOX}<div id="nav">${paragraphs(100, "nav")}</div><main>${paragraphs(200)}</main>`)
    if (pathname === "/late")
      return html(`<div id="at">${paragraphs(10)}</div><script>
let n=0;const add=()=>{document.getElementById("at").insertAdjacentHTML("beforeend",${JSON.stringify(paragraphs(20))});if(++n<10)setTimeout(add,250)};setTimeout(add,900)</script>`)
    if (pathname === "/spa")
      return html(`<button id="go" style="position:fixed;top:0" onclick="history.pushState(null,'','/spa?step=2')">go</button>${paragraphs(200)}<script>
addEventListener("scroll",()=>location.search&&history.replaceState(null,"","/spa?step=2#s"+Math.round(scrollY/400)))</script>`)
    return html(
      `<a id="next" href="/next">next</a> <a id="anchor" href="#deep">deep</a> <a id="out" href="http://127.0.0.1:${elsewhere.port}/">out</a>
<img src="${pathname === "/images" ? "/slow.png" : "data:,"}">${paragraphs(100, pathname)}<h2 id="deep">Deep</h2>${paragraphs(100, pathname)}`,
    )
  },
})
export const at = (path: string) => `http://localhost:${site.port}${path}`

const tab = (id: string, url: string) => ({ id, urls: [url], at: 0 })
export const browserColumn = (...urls: string[]) => ({
  kind: "browser",
  active: "t1",
  recent: ["t1"],
  next: urls.length + 1,
  tabs: urls.map((url, i) => tab(`t${i + 1}`, url)),
})

export function hopFrom(port: number) {
  const server = createServer((c) => {
    const u = connect(port, "127.0.0.1")
    let first = true
    c.on("data", (chunk) => {
      if (first) {
        first = false
        const text = chunk.toString("latin1")
        u.write(Buffer.from(text.replace("\r\n", "\r\nx-forwarded-for: 203.0.113.9\r\n"), "latin1"))
      } else u.write(chunk)
    })
    u.pipe(c)
    c.on("end", () => u.end())
    c.on("error", () => u.destroy())
    u.on("error", () => c.destroy())
  })
  return server
}

const FILE_LINES = 1500
export async function seedFiles(dir: string): Promise<void> {
  await writeFile(
    join(dir, "LONG.md"),
    Array.from({ length: 200 }, (_, i) => `## Part ${i + 1}\n\nText of part ${i + 1}.\n`).join("\n"),
  )
  await writeFile(
    join(dir, "long.ts"),
    Array.from({ length: FILE_LINES }, (_, i) => `export const value${i + 1} = ${i + 1}`).join("\n"),
  )
  await writeFile(join(dir, "page.html"), `<!doctype html>${paragraphs(200)}`)
  await writeFile(join(dir, "box.html"), `<!doctype html>${BOX}<main>${paragraphs(200)}</main>`)
  await mkdir(join(dir, "many"), { recursive: true })
  for (let i = 0; i < 120; i++) await writeFile(join(dir, "many", `file-${String(i).padStart(3, "0")}.txt`), "x\n")
}
