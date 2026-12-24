import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { at, seedFiles, site } from "../browser-place/site.ts"
import type { Step, Walk } from "./walk.ts"

const MD = "section[data-kind='browser'] .overflow-auto"
const CODE = "section[data-kind='browser'] .overflow-y-auto"
const FRAME = "section[data-kind='browser'] iframe"
const column = (...urls: string[]) => ({ kind: "browser", active: "t1", recent: ["t1"], next: urls.length + 1, tabs: urls.map((url, i) => ({ id: `t${i + 1}`, urls: [url], at: 0 })) })
const ANSWERS = `<script>addEventListener("message",(e)=>{if(e.data?.ask!=="place")return;const el=document.querySelector("main")||document.scrollingElement;if(e.data.to!==null){dispatchEvent(new Event("wheel"));el.scrollTo({top:e.data.to,behavior:"instant"})}setTimeout(()=>e.source.postMessage({place:Math.round(el.scrollTop)},"*"),120)})</script>`

export function placeWalk({ phone, A, B, dir, check }: Walk): readonly Step[] {
  const near = (what: string, before: number, after: number) => check(what, before > 0 && Math.abs(before - after) <= 1, { before, after })
  const seedAll = async () => {
    await seedFiles(dir)
    for (const name of ["page.html", "box.html"]) await writeFile(join(dir, name), `${await readFile(join(dir, name), "utf8")}${ANSWERS}`)
  }
  const open = (id: string) =>
    phone.run(
      async (id, h) => {
        const row = `[data-row='${id}']`
        const there = "section[data-kind='browser']"
        for (const end = performance.now() + 30_000; performance.now() < end; ) {
          if (!h.all(row).length) await h.press({ css: "[data-nav='back']", last: true }, 600).catch(() => {})
          else {
            await h.sleep(700)
            await h.press(row, 2000).catch(() => {})
            for (let i = 0; i < 30 && h.all(row).length; i++) await h.sleep(100)
            await h.sleep(300)
            if (!h.all(row).length && !h.all(there).length) {
              await h.press("[data-nav='view']", 2000).catch(() => {})
              await h.press({ css: "dialog[open] button, dialog[open] [role]", name: "Browser" }, 3000).catch(() => {})
              for (let i = 0; i < 30 && !h.all(there).length; i++) await h.sleep(100)
            }
            await h.sleep(700)
            if (!h.all(row).length && h.all(there).length) return
          }
          await h.sleep(500)
        }
        const seen = h.all("[data-nav], [data-row]").map((el) => el.dataset.nav ?? "row")
        throw new Error(`the session never opened, on screen: ${seen.join(" ")}`)
      },
      id,
      45_000,
    )
  const reload = async (id: string) => {
    await phone.reload(() => open(id))
  }
  const shows = (path: string) =>
    phone.run(
      async ({ path, css }, h) => {
        let saw: unknown = "no preview"
        for (let i = 0; i < 300; i++, await h.sleep(50)) {
          const frames = h.all(css) as HTMLIFrameElement[]
          const win = frames.at(-1)?.contentWindow
          try {
            if (win) saw = { frames: frames.length, src: frames.at(-1)?.getAttribute("src"), at: win.location.pathname + win.location.search, ready: win.document.readyState, text: win.document.body?.innerText.slice(0, 80) }
            if (win?.document.querySelector("p") && (win.location.pathname + win.location.search).replace(/^\/__port\/[^/]+/, "") === path) return
          } catch (err) {
            saw = String(err)
          }
        }
        throw new Error(`the preview never showed ${path}, it had ${JSON.stringify(saw)}`)
      },
      { path, css: FRAME },
    )
  const top = (sel = "") =>
    phone.run(
      ({ css, sel }, h) => {
        try {
          const doc = (h.all(css).at(-1) as HTMLIFrameElement).contentWindow?.document
          return Math.round((sel ? doc?.querySelector(sel) : doc?.scrollingElement)?.scrollTop ?? -1)
        } catch {
          return -1
        }
      },
      { css: FRAME, sel },
    )
  const scroll = async (to: number, sel = "") => {
    await phone.run(
      ({ css, to, sel }, h) => {
        const win = (h.all(css).at(-1) as HTMLIFrameElement).contentWindow as Window
        win.dispatchEvent(new Event("wheel"))
        ;(sel ? win.document.querySelector(sel) : win.document.scrollingElement)?.scrollTo({ top: to, behavior: "instant" })
      },
      { css: FRAME, to, sel },
    )
    await Bun.sleep(200)
    return top(sel)
  }
  const rests = async (want: number, sel = "", ms = 10_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(60)) if (Math.abs((await top(sel)) - want) <= 1) break
    await Bun.sleep(700)
    return top(sel)
  }
  const go = (path: string) =>
    phone.run(async (url, h) => {
      const bar = await h.fill("input.browser-url", url)
      await h.sleep(60)
      bar.form?.requestSubmit()
    }, at(path))
  const inside = (sel: string) => {
    phone.clicks(sel)
    return phone.run(({ css, sel }, h) => {
      const win = (h.all(css).at(-1) as HTMLIFrameElement).contentWindow as Window & typeof globalThis
      const link = win.document.querySelector(sel) as HTMLElement
      for (const what of ["pointerdown", "pointerup"]) link.dispatchEvent(new win.PointerEvent(what, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true }))
      link.click()
    }, { css: FRAME, sel })
  }
  let linked = false
  const columns = (id: string, col: object, view: string) =>
    phone.run(
      ({ id, col, view }) => {
        const all = JSON.parse(localStorage.getItem("rove.web.panels") ?? "{}")
        all[id] = { columns: [col], weights: {} }
        localStorage.setItem("rove.web.panels", JSON.stringify(all))
        const views = JSON.parse(localStorage.getItem("rove.web.phoneView") ?? "{}")
        localStorage.setItem("rove.web.phoneView", JSON.stringify({ ...views, [`${id}::tab-1`]: view }))
      },
      { id, col, view },
    )
  const boxTop = (css: string) => phone.run((css, h) => Math.round(h.all(css)[0]?.scrollTop ?? -1), css)
  const file = async (what: string, path: string, css: string, to: number) => {
    await columns(B, column(`file:${path}`), "browser")
    await reload(B)
    await Bun.sleep(800)
    await phone.run(
      async ({ css, to }, h) => {
        const box = await h.find(css)
        box.dispatchEvent(new Event("wheel"))
        for (let i = 0; i < 80 && box.scrollTop < to - 1; i++, await h.sleep(100)) box.scrollTo(0, to)
      },
      { css, to },
    )
    const before = await boxTop(css)
    await Bun.sleep(300)
    await reload(B)
    for (let i = 0; i < 100 && Math.abs((await boxTop(css)) - before) > 1; i++) await Bun.sleep(60)
    await Bun.sleep(700)
    check(`${what} reached ${to}`, Math.abs(before - to) <= 1, before)
    near(`${what} after a reload`, before, await boxTop(css))
  }
  const ask = (to: number | null) =>
    phone.run(async (to, h) => {
      const each = (win: Window, fn: (one: Window) => void) => {
        for (let i = 0; i < win.length; i++) {
          fn(win[i] as Window)
          each(win[i] as Window, fn)
        }
      }
      for (let i = 0; i < 40; i++) {
        const got = await new Promise<number | null>((done) => {
          const heard = (e: MessageEvent) => typeof e.data?.place === "number" && done(e.data.place)
          addEventListener("message", heard)
          each(window, (one) => one.postMessage({ ask: "place", to }, "*"))
          setTimeout(() => (removeEventListener("message", heard), done(null)), 400)
        })
        if (got !== null) return got
        await h.sleep(100)
      }
      throw new Error("the file's page never answered")
    }, to)
  const htmlFile = async (what: string, path: string) => {
    await columns(B, column(`file:${path}`), "browser")
    await reload(B)
    if (!(await phone.run(() => "trustedTypes" in window))) {
      const said = await phone.run((_, h) => h.find({ css: "section[data-kind='browser'] p", text: "Scripts are off" }).then((el) => el.innerText))
      console.log(`  NO TRUSTED TYPES in this Safari, Rove keeps the scripts of ${path} off on purpose`)
      return check(`${what} says that its scripts are off`, said.length > 0)
    }
    const before = await ask(2500)
    await Bun.sleep(400)
    await reload(B)
    for (let i = 0; i < 60 && (await ask(null)) !== before; i++) await Bun.sleep(60)
    await Bun.sleep(700)
    near(`${what} after a reload`, before, await ask(null))
  }

  return [
    ["long page", 4, async () => {
      await seedAll()
      await phone.open({
        "rove.web.panels": JSON.stringify({ [A]: { columns: [column(at("/long"), at("/box"))], weights: {} }, [B]: { columns: [column(at("/long"))], weights: {} } }),
        "rove.web.panelOpen": "1",
        "rove.web.phoneView": JSON.stringify({ [`${A}::tab-1`]: "browser", [`${B}::tab-1`]: "browser" }),
        "rove.proxyPorts.v1": JSON.stringify({ default: [site.port] }),
      })
      await open(A)
      await shows("/long")
      check("a page opened for the first time starts at the top", (await top()) === 0)
      const before = await scroll(3210)
      await open(B)
      await shows("/long")
      const other = await scroll(1230)
      await open(A)
      near("back on session A", before, await rests(before))
      await reload(A)
      await shows("/long")
      near("long page after a reload", before, await rests(before))
      await open(B)
      await shows("/long")
      near("the same address in session B keeps its own place", other, await rests(other))
      await open(A)
    }],
    ["link and Back", 3, async () => {
      await rests(3210)
      await inside("#next")
      await shows("/next")
      await Bun.sleep(300)
      check("a followed link starts at the top", (await top()) === 0)
      const before = await scroll(2222)
      await reload(A)
      await shows("/next")
      near("a page reached by a link, after a reload", before, await rests(before))
      await phone.run((_, h) => h.press({ css: "button[aria-label='Back']:not([data-nav])", last: true }))
      await shows("/long")
      near("Browser's Back returns to the first page's place", 3210, await rests(3210))
      linked = true
    }],
    ["anchor", 4, async () => {
      if (!linked) {
        await go("/next")
        const typed = await shows("/next").then(() => "opened", (err) => `did not open: ${err.message}`)
        console.log(`  WORKAROUND the link's address typed in the address field: ${typed}`)
        await reload(A)
        await go("/long")
        await shows("/long")
      }
      const start = await top()
      await inside("#anchor")
      const places: number[] = []
      for (let i = 0; i < 20; i++, await Bun.sleep(150)) places.push(await top())
      console.log(`  ANCHOR from ${start}, then every 150 ms ${places.join(" ")}`)
      const anchor = await top()
      check("a link to a place in the page goes there", anchor !== start, { start, anchor })
      await reload(A)
      await shows("/long")
      near("an anchor followed in the page, after a reload", anchor, await rests(anchor))
      const past = await scroll(anchor + 500)
      await reload(A)
      await shows("/long")
      near("scrolled on from the anchor, after a reload", past, await rests(past))
      await go("/other#deep")
      await shows("/other")
      await Bun.sleep(900)
      near("a typed address with an anchor opens at the anchor", anchor, await top())
    }],
    ["late page", 2, async () => {
      await go("/late")
      await shows("/late")
      await Bun.sleep(4000)
      const before = await scroll(5000)
      await reload(A)
      await shows("/late")
      near("a page that grows after loading", before, await rests(before))
      await reload(A)
      await shows("/late")
      await Bun.sleep(1500)
      const mine = await scroll(60)
      await Bun.sleep(4000)
      near("scrolling during the restore is not undone", mine, await top())
    }],
    ["images", 1, async () => {
      await go("/images")
      await shows("/images")
      const before = await scroll(1500)
      await reload(A)
      await shows("/images")
      near("a page still waiting for an image", before, await rests(before, "", 3000))
    }],
    ["single-page app", 1, async () => {
      await go("/spa")
      await shows("/spa")
      await inside("#go")
      for (let y = 300; y <= 3000; y += 300) await scroll(y)
      const before = await top()
      await reload(A)
      await shows("/spa?step=2")
      near("an address the page pushed itself", before, await rests(before))
    }],
    ["inner container", 1, async () => {
      await go("/box")
      await shows("/box")
      const before = await scroll(4321, "main")
      await reload(A)
      await shows("/box")
      near("a container that scrolls inside the page", before, await rests(before, "main"))
    }],
    ["storage full", 2, async () => {
      await go("/long")
      await shows("/long")
      check("an address typed again starts at the top", (await rests(0, "", 500)) === 0)
      await phone.run(() => {
        const real = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
          if (!key.startsWith("rove.web.")) return real.call(this, key, value)
          throw new DOMException(`full: ${key}`, "QuotaExceededError")
        }
      })
      const moved = await scroll(700)
      await Bun.sleep(1500)
      near("scrolling with storage full", moved, await top())
    }],
    ["cross-origin", 1, async () => {
      await reload(A)
      await go("/long?x")
      await shows("/long?x")
      await inside("#out")
      await Bun.sleep(1500)
      const foreign = await phone.run((css, h) => {
        try {
          return !(h.all(css).at(-1) as HTMLIFrameElement).contentWindow?.document
        } catch {
          return true
        }
      }, FRAME)
      check("a page of another origin loads and is left alone", foreign)
    }],
    ["long Markdown", 2, () => file("long Markdown", "LONG.md", MD, 4000)],
    ["long code file", 2, () => file("long code file", "long.ts", CODE, 15_000)],
    ["shorter file", 2, async () => {
      await writeFile(join(dir, "long.ts"), Array.from({ length: 200 }, (_, i) => `export const v${i} = ${i}`).join("\n"))
      const size = () => phone.run((css, h) => { const box = h.all(css)[0]; return box ? [box.scrollHeight, Math.round(box.scrollHeight - box.clientHeight - box.scrollTop)] : [-1, -1] }, CODE)
      let [tall, left] = [0, 0]
      for (let i = 0; i < 6; i++) {
        await reload(B)
        await Bun.sleep(2000)
        ;[tall = -1, left = -1] = await size()
        if (tall > 0 && tall <= 6000) break
      }
      check("the shorter file is on screen", tall > 0 && tall <= 6000, tall)
      check("a file that got shorter stops at its end", Math.abs(left) <= 1, left)
      await seedAll()
    }],
    ["HTML file", 1, () => htmlFile("HTML file", "page.html")],
    ["HTML file with an inner container", 1, () => htmlFile("HTML file with an inner container", "box.html")],
    ["file list", 1, async () => {
      await columns(B, { kind: "files" }, "files")
      const ROW = "section[data-kind='files'] [data-row][title^='many/']"
      const openList = async () => {
        await phone.reload(() => phone.run(async ({ id, row }, h) => {
          for (const end = performance.now() + 25_000; !h.all(row).length; await h.sleep(150)) {
            if (h.all(`[data-row='${id}']`).length) await h.press(`[data-row='${id}']`, 1500).catch(() => {})
            if (performance.now() > end) throw new Error("the file list never came")
          }
        }, { id: B, row: ROW }, 40_000))
      }
      await openList()
      const before = await phone.run(async (row, h) => {
        if (h.all(row).length < 20) await h.press(row)
        for (let i = 0; i < 100 && document.querySelectorAll(row).length <= 100; i++) await h.sleep(80)
        const box = (await h.find(row)).closest(".overflow-y-auto") as HTMLElement
        box.dispatchEvent(new Event("wheel"))
        box.scrollTo(0, 1111)
        await h.sleep(300)
        return Math.round(box.scrollTop)
      }, ROW)
      await openList()
      await Bun.sleep(1300)
      const after = await phone.run(async (row, h) => Math.round(((await h.find(row)).closest(".overflow-y-auto") as HTMLElement).scrollTop), ROW)
      near("the file list and its open folder after a reload", before, after)
    }],
  ]
}
