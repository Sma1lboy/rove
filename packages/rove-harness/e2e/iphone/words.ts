import { readFile, readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { at } from "../browser-place/site.ts"
import type { Step, Walk } from "./walk.ts"

const FRAME = "section[data-kind='browser'] iframe"
const BOX = "form[data-composer] textarea"
const tab = { id: "t1", urls: [at("/long")], at: 0 }

const ORDERS: Record<string, readonly string[]> = {
  "a link, a reload": ["#next", "reload"],
  "an anchor, a reload": ["#anchor", "reload"],
  "a reload, an anchor, a reload": ["reload", "#anchor", "reload"],
  "a link, a typed address, a reload": ["#next", "/long", "reload"],
  "a link, a typed address, a reload, an anchor, a reload": ["#next", "/long", "reload", "#anchor", "reload"],
}

export function wordsWalk({ phone, A, dir, home, check }: Walk & { readonly home: string }, orders = false): readonly Step[] {
  const FIRST = "First line."
  const path = join(dir, "words.md")
  const until = async (ask: () => Promise<boolean>, ms = 15_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ask()) return true
    return ask()
  }
  const enter = () =>
    phone.run(async (id, h) => {
      for (const end = performance.now() + 25_000; !h.all("[data-nav='view'], [data-nav='browser-menu']").length || h.all(`[data-row='${id}']`).length; await h.sleep(300)) {
        if (h.all(`[data-row='${id}']`).length) await h.press(`[data-row='${id}']`, 1500).catch(() => {})
        if (performance.now() > end) throw new Error("the session never opened")
      }
      await h.sleep(500)
    }, A, 40_000)
  const view = async (name: string) => {
    await phone.run(async (name, h) => {
      if (h.all("[data-nav='view']").length) await h.press("[data-nav='view']")
      else {
        await h.press("[data-nav='browser-menu']")
        await h.press({ css: "dialog[open] button", name: "Views" })
      }
      await h.press({ css: "dialog[open] button, dialog[open] [role]", name })
      for (let i = 0; i < 60 && h.all("dialog[open]").length; i++) await h.sleep(50)
      await h.sleep(500)
    }, name)
  }
  const shows = (path: string) =>
    phone.run(async ({ css, path }, h) => {
      for (let i = 0; i < 300; i++, await h.sleep(50)) {
        try {
          const win = (h.all(css).at(-1) as HTMLIFrameElement | undefined)?.contentWindow
          if (win?.document.querySelector("p") && win.location.pathname.endsWith(path)) return
        } catch {}
      }
      throw new Error(`the preview never showed ${path}`)
    }, { css: FRAME, path })
  const go = async (path: string) => {
    await phone.run(async (url, h) => {
      const bar = await h.fill("input.browser-url", url)
      await h.sleep(60)
      bar.form?.requestSubmit()
    }, at(path))
    await shows(path)
  }
  const front = async () => {
    await enter()
    if (!(await phone.run((css, h) => h.all(css).length, FRAME))) await view("Browser")
  }
  const follow = async (sel: string) => {
    phone.clicks(sel)
    await phone.run(async ({ css, sel }, h) => {
      const win = (h.all(css).at(-1) as HTMLIFrameElement).contentWindow as Window & typeof globalThis
      const el = win.document.querySelector(sel) as HTMLElement
      for (const what of ["pointerdown", "pointerup"]) el.dispatchEvent(new win.PointerEvent(what, { bubbles: true, pointerId: 7, pointerType: "touch", isPrimary: true }))
      el.click()
      await h.sleep(1500)
    }, { css: FRAME, sel })
  }
  const link = async () => {
    await shows("/long")
    await follow("#next")
    await go("/next")
    await phone.reload(front)
    await go("/long")
    await follow("#anchor")
  }
  const start = async () => {
    await phone.open({
      "rove.web.docMarkdown": JSON.stringify({ on: true }),
      "rove.web.panels": JSON.stringify({ [A]: { columns: [{ kind: "browser", active: "t1", recent: ["t1"], next: 2, tabs: [tab] }, { kind: "files" }], weights: {} } }),
      "rove.web.panelOpen": "1",
      "rove.web.phoneView": JSON.stringify({ [`${A}::tab-1`]: "browser" }),
      "rove.proxyPorts.v1": JSON.stringify({ default: [Number(new URL(tab.urls[0] as string).port)] }),
    })
    await front()
    await shows("/long")
  }
  const box = async () => {
    await view("Terminal")
    return phone.run(async (css, h) => ((await h.find(css)) as HTMLTextAreaElement).value, BOX)
  }
  const type = (words: string) => phone.run((q, h) => h.fill(q.css, q.words).then(() => {}), { css: BOX, words })
  const doc = async () => {
    await view("Files")
    await phone.run(async (_, h) => {
      for (const end = performance.now() + 20_000; !h.all("[data-doc='words.md']").length; await h.sleep(200)) {
        await h.press({ css: "[data-docs] button", text: "words.md" }, 1500).catch(() => {})
        if (performance.now() > end) throw new Error("the document never opened")
      }
      await h.press({ css: "[role='radio']", name: "Edit" })
      await h.source()
    }, undefined, 40_000)
  }
  const add = (words: string) =>
    phone.run(async (words, h) => {
      const view = await h.source()
      view.focus()
      view.dispatch({ selection: { anchor: view.state.doc.length } })
      await h.typeHere(words)
    }, words)
  const left = async (body: () => Promise<void>): Promise<number> => {
    const before = phone.leaves().length
    await body()
    const times = phone.leaves().length - before
    console.log(`  WORDS the page left by itself ${times} times after this reload`)
    return times
  }
  const said = async (words: string): Promise<number> => {
    const root = join(home, ".claude", "projects")
    let count = 0
    for (const name of await readdir(root, { recursive: true }).catch(() => [])) if (name.endsWith(".jsonl")) count += (await readFile(join(root, name), "utf8")).split("\n").filter((line) => line.includes('"role":"user"') && line.includes(words)).length
    return count
  }

  if (orders)
    return Object.entries(ORDERS).map(([name, steps]) => [name, 1, async () => {
      await start()
      const before = phone.leaves().length
      for (const step of steps) {
        if (step === "reload") await phone.reload(front)
        else if (step.startsWith("#")) await follow(step)
        else await go(step)
      }
      console.log(`  ORDER ${name}: the page left ${phone.leaves().length - before} times`)
      check(`${name}: ran to the end`, true)
    }] as const)
  return [
    ["words not sent or saved yet", 4, async () => {
      const mark = Math.random().toString(36).slice(2, 7)
      await writeFile(path, FIRST)
      await start()
      await box()
      await type(`not sent ${mark}`)
      await doc()
      await add(` older ${mark}`)
      await Bun.sleep(3000)
      await add(` newest ${mark}`)
      await left(() => phone.reload(enter))
      await doc()
      const text = await phone.run(async (_, h) => {
        const view = await h.source()
        await h.sleep(1500)
        return view.state.doc.toString() as string
      })
      check("words older than 2 s are in the editor", text.startsWith(`${FIRST} older ${mark}`), text)
      check("UNDER 2 S words pressed right before the reload are in the editor", text === `${FIRST} older ${mark} newest ${mark}`, text)
      check("the file on disk gets the same words", await until(async () => (await readFile(path, "utf8")) === text), { disk: await readFile(path, "utf8"), text })
      const kept = await box()
      check("words not sent yet are still in the message box", kept === `not sent ${mark}`, kept)
    }],
    ["words kept when the page leaves", 5, async () => {
      const mark = Math.random().toString(36).slice(2, 7)
      await writeFile(path, FIRST)
      await start()
      await box()
      await type(`not sent ${mark}`)
      await doc()
      await add(` typed ${mark}`)
      await phone.run(async (_, h) => {
        await h.press("[data-nav='browser-menu']")
        await h.press({ css: "dialog[open] button", name: "Open tabs" })
        await h.press({ css: "dialog[open] button", text: "/long" })
        for (let i = 0; i < 60 && h.all("dialog[open]").length; i++) await h.sleep(50)
        await h.sleep(500)
      })
      await link()
      check("the page did leave by itself, so this run says something", (await left(() => phone.reload(front))) === 1)
      await doc()
      await Bun.sleep(1500)
      const text = await phone.run(async (_, h) => (await h.source()).state.doc.toString() as string)
      check("the words are in the editor", text === `${FIRST} typed ${mark}`, text)
      check("and in the file on disk", await until(async () => (await readFile(path, "utf8")) === text), await readFile(path, "utf8"))
      const kept = await box()
      check("words not sent yet are still in the message box", kept === `not sent ${mark}`, kept)
      check("nothing was sent", (await said(mark)) === 0)
    }],
    ["sent right before a reload", 2, async () => {
      const words = `sent once ${Math.random().toString(36).slice(2, 7)}`
      await start()
      await link()
      await box()
      await type(words)
      await left(() =>
        phone.reload(enter, async () => {
          await phone.run(async (css, h) => {
            const field = await h.find(css)
            ;(field.closest("form") as HTMLFormElement).requestSubmit()
          }, BOX)
        }),
      )
      await until(async () => (await said(words)) > 0, 10_000)
      await Bun.sleep(5000)
      const [times, still] = [await said(words), (await box()).includes(words)]
      const waits = await phone.run((words, h) => h.all({ css: "body", text: words }).length > 0, words)
      console.log(`  WORDS ${JSON.stringify({ times, still, waits })}`)
      check("the message is not lost", times > 0 || still || waits, { times, still, waits })
      check("the message is not sent twice", times <= 1 && !(times === 1 && still), { times, still })
    }],
  ]
}
