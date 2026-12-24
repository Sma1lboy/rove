import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Phone } from "./phone.ts"
import type { Step, Walk } from "./walk.ts"

const FIRST = "# Plan\n\nShip the limiter first.\n\n先做限流，再改登录。"
const LONG = `${FIRST}\n\n${Array.from({ length: 200 }, (_, i) => `Line ${i} of a long document.`).join("\n\n")}`
const BIG = "- A task with **bold**, `code` and 一些中文 in one line.\n"

export const filesFirst = (id: string) => ({
  "rove.web.docMarkdown": JSON.stringify({ on: true }),
  "rove.web.panels": JSON.stringify({ [id]: { columns: [{ kind: "files" }], weights: {} } }),
  "rove.web.panelOpen": "1",
  "rove.web.phoneView": JSON.stringify({ [`${id}::tab-1`]: "files" }),
})

export async function enter(phone: Phone, id: string, there: string): Promise<void> {
  await phone.run(
    async ({ id, there }, h) => {
      for (const end = performance.now() + 60_000; ; await h.sleep(150)) {
        if (h.all(there).length) {
          await h.sleep(900)
          if (h.all(there).length) return
        }
        if (h.all(`[data-row='${id}']`).length) await h.press(`[data-row='${id}']`, 1500).catch(() => {})
        if (performance.now() > end) throw new Error(`never reached ${there}`)
      }
    },
    { id, there },
    75_000,
  )
}

export function docsWalk({ phone, A, dir, check }: Walk): readonly Step[] {
  const path = (name: string) => join(dir, name)
  const disk = (name: string) => readFile(path(name), "utf8").catch(() => null)
  const until = async (ask: () => Promise<boolean>, ms = 15_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(80)) if (await ask()) return true
    return ask()
  }
  const press = (css: string, name?: string, last = false) => phone.run((q, h) => h.press(q), name === undefined ? { css, last } : { css, name, last })
  const mode = (name: string) => press("[role='radio']", name)
  const waitText = (css: string, text: string) => phone.run(async (q, h) => void (await h.find(q)), { css, text })
  const text = () => phone.run(async (_, h) => (await h.source()).state.doc.toString() as string)
  const holds = (want: string) => until(async () => (await text()) === want)
  const saved = (name: string, want: string) => until(async () => (await disk(name)) === want)
  const add = (words: string, at: number | null = null) =>
    phone.run(
      async ({ words, at }, h) => {
        const view = await h.source()
        view.focus()
        view.dispatch({ selection: { anchor: at ?? view.state.doc.length } })
        await h.typeHere(words)
      },
      { words, at },
    )
  const place = () =>
    phone.run(async (_, h) => {
      const box = (await h.source()).scrollDOM as HTMLElement
      const top = box.getBoundingClientRect().top
      const line = [...box.querySelectorAll(".cm-line")].find((row) => row.getBoundingClientRect().bottom > top + 1) as Element
      return { text: line.textContent, off: Math.round(line.getBoundingClientRect().top - top), scroll: Math.round(box.scrollTop) }
    })
  const kept = (was: { text: string | null; off: number }, is: { text: string | null; off: number }) => was.text === is.text && Math.abs(was.off - is.off) <= 2
  const openDoc = async (name: string) => {
    await phone.run((name, h) => h.press({ css: "[data-docs] button", text: name }), name)
    await phone.run(async (name, h) => void (await h.find(`[data-doc='${name}']`)), name)
  }
  const back = () => enter(phone, A, "[data-docs]")
  const act = (name: string) => press("[data-text-conflict] button", name)
  const asks = () => phone.run(async (_, h) => void (await h.find("[data-text-conflict]")))
  const view = async (name: string) => {
    await press("[data-nav='view']")
    await press("dialog[open] button, dialog[open] [role]", name)
  }
  const clash = async (words: string, theirs: string) => {
    const want = `${await text()}${words}`
    await add(words)
    await writeFile(path("plan.md"), theirs)
    await asks()
    await Bun.sleep(1200)
    check("a change on disk while text is unsaved overwrites nothing, and no letter is lost", (await disk("plan.md")) === theirs && (await text()) === want, { disk: await disk("plan.md"), text: (await text()).slice(-60) })
    return want
  }

  return [
    ["create and type", 1, async () => {
      await phone.open(filesFirst(A))
      await back()
      await press("[data-docs] button", "New document")
      await phone.run((_, h) => h.fill("dialog[open] input", "plan").then(() => {}))
      await press("dialog[open] button", "Create")
      await phone.run(async (_, h) => void (await h.source()))
      await add(FIRST)
      check("typing saves by itself", await saved("plan.md", FIRST), await disk("plan.md"))
    }],
    ["reader keeps the place", 2, async () => {
      await writeFile(path("plan.md"), LONG)
      check("the editor shows what another program wrote", await holds(LONG))
      await mode("View")
      await waitText("[data-doc-text]", "Line 100 of")
      const was = await phone.run(async (_, h) => {
        const box = await h.find("[data-doc-text]")
        box.dispatchEvent(new Event("wheel"))
        box.scrollTo(0, 2000)
        await h.sleep(400)
        return Math.round(box.scrollTop)
      })
      await writeFile(path("plan.md"), `${LONG}\n\nAdded by an agent.`)
      await phone.run(async (_, h) => {
        for (const end = performance.now() + 15_000; !h.all({ css: "[data-doc-text]", text: "Added by an agent." }).length; await h.sleep(80)) if (performance.now() > end) throw new Error("the added line never came")
      })
      const is = await phone.run(async (_, h) => Math.round((await h.find("[data-doc-text]")).scrollTop))
      check("a change on disk keeps the reader's place", was > 1500 && Math.abs(is - was) <= 1, { was, is })
    }],
    ["editor keeps the place", 2, async () => {
      await mode("Edit")
      await holds(`${LONG}\n\nAdded by an agent.`)
      await phone.run(async (_, h) => {
        const box = (await h.source()).scrollDOM as HTMLElement
        box.dispatchEvent(new Event("wheel"))
        box.scrollTo(0, 2000)
        await h.sleep(500)
      })
      const was = await place()
      await writeFile(path("plan.md"), `${LONG}\n\nAdded by an agent.\n\nAnd again.`)
      const came = await holds(`${LONG}\n\nAdded by an agent.\n\nAnd again.`)
      await Bun.sleep(1500)
      const is = await place()
      check("the editor takes the second change", came)
      check("a change on disk keeps the editor's place", was.scroll > 1500 && kept(was, is), { was, is })
    }],
    ["compare", 4, async () => {
      const before = await text()
      const at = before.indexOf("Line 90 of")
      await phone.run(async (at, h) => {
        const view = await h.source()
        view.focus()
        const line = view.lineBlockAt(at)
        view.dispatch({ selection: { anchor: at } })
        view.scrollDOM.dispatchEvent(new Event("wheel"))
        view.scrollDOM.scrollTo(0, line.top - 60)
        await h.sleep(500)
        await h.typeHere("mine ")
      }, at)
      const want = `${before.slice(0, at)}mine ${before.slice(at)}`
      const was = await place()
      await writeFile(path("plan.md"), "theirs 1")
      await asks()
      await Bun.sleep(1200)
      const shown = await place()
      check("the question about both versions moves nothing", kept(was, shown), { was, shown })
      check("nor does it lose a letter or write anything", (await text()) === want && (await disk("plan.md")) === "theirs 1")
      await act("Compare")
      const both = await phone.run(async (_, h) => {
        for (const end = performance.now() + 15_000; ; await h.sleep(80)) {
          const said = h.all("dialog[open]").map((el) => el.innerText).join("\n")
          if (said.includes("theirs 1") && said.includes("mine ")) return true
          if (performance.now() > end) return said.slice(0, 300)
        }
      })
      check("Compare shows both versions", both === true, both)
      await phone.run(async (_, h) => {
        await h.press({ css: "dialog[open] button", name: "Close" }, 3000)
        for (let i = 0; i < 60 && h.all("dialog[open]").length; i++) await h.sleep(50)
      })
      await Bun.sleep(600)
      const after = await place()
      check("closing Compare keeps every letter and the place", (await text()) === want && kept(was, after), { was, after })
    }],
    ["keep mine", 3, async () => {
      const mine = await text()
      const was = await place()
      await act("Keep my edits")
      await Bun.sleep(1200)
      check("Keep my edits writes nothing yet", (await disk("plan.md")) === "theirs 1")
      const is = await place()
      check("Keep my edits keeps every letter and the place", (await text()) === mine && kept(was, is), { was, is })
      await add("!")
      check("the next edit replaces the version on disk", await saved("plan.md", `${mine}!`))
    }],
    ["overwrite", 2, async () => {
      const mine = await clash(" again", "theirs 2")
      await act("Overwrite")
      check("Overwrite saves this text", (await saved("plan.md", mine)) && (await text()) === mine)
    }],
    ["reload from disk", 3, async () => {
      const mine = await clash(" third", "theirs 3")
      await act("Reload from disk")
      check("Reload from disk shows the version on disk", await holds("theirs 3"))
      await press("button", "Undo", true)
      await asks()
      check("Undo brings every letter back with its question", (await text()) === mine)
      await Bun.sleep(1000)
      await act("Reload from disk")
      if (!(await holds("theirs 3"))) throw new Error("the second Reload from disk did nothing")
      await writeFile(path("plan.md"), FIRST)
      if (!(await holds(FIRST))) throw new Error("the first text never came back")
    }],
    ["quote", 1, async () => {
      await mode("View")
      await waitText("[data-doc-text] p", "Ship the limiter first.")
      await phone.run(async (_, h) => {
        const p = await h.find({ css: "[data-doc-text] p", text: "Ship the limiter" })
        const range = document.createRange()
        range.selectNodeContents(p)
        getSelection()?.removeAllRanges()
        getSelection()?.addRange(range)
        await h.press("[data-quote-selection][data-open='true']")
      })
      check("Quote says where the text went", await until(() => phone.run((_, h) => h.all("*").some((el) => el.childElementCount === 0 && el.textContent === "Added to the message box"))))
    }],
    ["find", 2, async () => {
      await mode("Edit")
      await holds(FIRST)
      await press("button", "Find and replace")
      const marks = async (word: string) => {
        await phone.run((word, h) => h.fill("[data-source-find] input[name='search'], input[name='search']", word).then(() => {}), word)
        await Bun.sleep(700)
        return phone.run((_, h) => h.all(".cm-searchMatch").length)
      }
      const none = await marks("redirect")
      check("find that matches nothing marks nothing", none === 0, none)
      const some = await marks("limiter")
      check("find marks the word", some === 1, some)
      await press("search button", "Close")
    }],
    ["reload", 2, async () => {
      await phone.reload()
      await enter(phone, A, "[data-doc='plan.md']")
      await mode("Edit")
      check("a reload opens the same document with every letter", (await holds(FIRST)) && (await disk("plan.md")) === FIRST)
      const wide = await phone.run(() => document.documentElement.scrollWidth - innerWidth)
      check("nothing is wider than the screen", wide <= 0, wide)
    }],
    ["rename and delete", 3, async () => {
      const menu = async (name: string) => {
        await press("[data-nav='browser-menu']")
        await phone.run((name, h) => h.press({ css: "dialog[open] button, [role='menuitem']", text: name }), name)
      }
      await menu("Rename…")
      await phone.run((_, h) => h.fill("dialog[open] input", "roadmap").then(() => {}))
      await press("dialog[open] button", "Rename")
      await phone.run(async (_, h) => void (await h.find("[data-doc='roadmap.md']")))
      check("a renamed document stays open", (await disk("roadmap.md")) === FIRST && (await disk("plan.md")) === null)
      await menu("Delete")
      check("Delete takes it out of the folder", await until(async () => (await disk("roadmap.md")) === null))
      await press("button", "Undo", true)
      check("Undo brings it back", await saved("roadmap.md", FIRST))
    }],
    ["terminal", 2, async () => {
      await phone.reload()
      await enter(phone, A, "[data-nav='view'], [data-nav='browser-menu']")
      if (!(await phone.run((_, h) => h.all("[data-nav='view']").length))) {
        await press("[data-nav='browser-menu']")
        await phone.run((_, h) => h.press({ css: "dialog[open] button, dialog[open] [role]", text: "Views" }))
        await phone.run((_, h) => h.press({ css: "dialog[open] button, dialog[open] [role]", name: "Terminal" }))
      } else await view("Terminal")
      const drawn = await until(() => phone.run((_, h) => h.all("[data-stream] canvas").length > 0), 30_000)
      check("the terminal draws", drawn)
      const box = () => phone.run((_, h) => h.all("[data-composer] textarea").map((el) => (el as HTMLTextAreaElement).value).join("\n"))
      check("the quote waits where the person types", await until(async () => (await box()).includes("Ship the limiter first.")), await box())
    }],
    ["formatted", 4, async () => {
      const first = "---\nowner: web\n---\n\nPlan\n====\n\n*   Ship the limiter first.\n*   Then the login.\n\n\n<b>raw</b> stays\n\nSee [next](next.md)."
      await writeFile(path("formatted.md"), first)
      await phone.open({ ...filesFirst(A), "rove.web.docMarkdown": JSON.stringify({ on: false }) })
      await back()
      await openDoc("formatted.md")
      await mode("Edit")
      const type = (after: string, words: string) =>
        phone.run(
          async ({ after, words }, h) => {
            const box = await h.find("[data-rich-editor] .ProseMirror")
            const node = [...box.querySelectorAll("li p")].find((el) => el.textContent?.includes(after)) as HTMLElement
            box.focus()
            const range = document.createRange()
            range.selectNodeContents(node)
            range.collapse(false)
            getSelection()?.removeAllRanges()
            getSelection()?.addRange(range)
            await h.sleep(200)
            await h.typeHere(words)
          },
          { after, words },
        )
      await type("Then the login.", " OK")
      const typed = first.replace("the login.", "the login. OK")
      check("formatted editing changes only what was typed", await saved("formatted.md", typed), await disk("formatted.md"))
      const theirs = typed.replace("Plan\n====", "Plan two\n========")
      await writeFile(path("formatted.md"), theirs)
      await waitText("[data-rich-editor] .ProseMirror", "Plan two")
      await type("Then the login.", "!")
      check("typing goes on after an agent's change", await saved("formatted.md", theirs.replace("OK", "OK!")), await disk("formatted.md"))
      const wide = await phone.run(() => document.documentElement.scrollWidth - innerWidth)
      check("formatted: nothing is wider than the screen", wide <= 0, wide)
      await press("button", "Edit Markdown")
      check("the Markdown button shows the source", await holds(theirs.replace("OK", "OK!")))
    }],
    ...[100, 1000].map((kb): Step => [`${kb} KB`, 2, async () => {
      const name = `big-${kb}.md`
      const whole = BIG.repeat(Math.floor((kb * 1000) / Buffer.byteLength(BIG)))
      await writeFile(path(name), whole)
      await phone.open(filesFirst(A))
      await back()
      await openDoc(name)
      if (kb < 500) await mode("Edit")
      check(`${kb} KB: the editor has the whole document`, await until(async () => (await phone.run(async (_, h) => (await h.source()).state.doc.length as number, undefined, 90_000)) === whole.length, 60_000))
      await add("x".repeat(20), 0)
      check(`${kb} KB: saves only the new letters`, await until(async () => (await disk(name)) === `${"x".repeat(20)}${whole}`, 30_000))
    }]),
  ]
}
