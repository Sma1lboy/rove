import { execFileSync } from "node:child_process"
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { type Run, SLEPT_MS, chat, comeBack, leave, must, pageUrl, restartBridge, until } from "./harness.ts"
import { A, type Scenario } from "./steps.ts"

const FIRST = "const one = 1\n"

interface Editing {
  readonly file: string
  type(text: string): Promise<void>
  shows(text: string): Promise<void>
  saved(text: string, ms?: number): Promise<void>
  says(text: string | RegExp): Promise<void>
  reload(): Promise<void>
}

async function editing({ page, w, step }: Run, path: string): Promise<Editing> {
  const { taskId, cwd } = chat(w, A)
  const file = join(cwd, path)
  const editor = page.locator("[data-text-editor] .cm-content").filter({ visible: true })
  const url = new URL(pageUrl(w))
  url.searchParams.set("task", taskId)
  const reload = async () => {
    await page.goto("about:blank")
    await page.goto(url.toString())
    await editor.waitFor()
  }
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, FIRST)
  await step("a file is open for editing", async () => {
    await page.evaluate(
      ([task, name]) => {
        const tab = { id: "t1", urls: [`file:${name}`], at: 0 }
        const column = { kind: "browser", tabs: [tab], active: "t1", recent: ["t1"], next: 2 }
        localStorage.setItem("rove.web.panels", JSON.stringify({ [task as string]: { columns: [column], weights: {} } }))
        localStorage.setItem("rove.web.fileEditing", JSON.stringify({ [`${task}\0${name}`]: 1 }))
      },
      [taskId, path],
    )
    await reload()
    await editor.getByText("const one").waitFor()
  })
  return {
    file,
    reload,
    async type(text) {
      await editor.click()
      await page.keyboard.press("ControlOrMeta+End")
      await page.keyboard.type(text)
    },
    shows: (text) => editor.getByText(text).waitFor(),
    async saved(text, ms = 20_000) {
      const disk = () => readFile(file, "utf8")
      must(await until(async () => (await disk()) === `${FIRST}${text}`, ms), `the file holds ${JSON.stringify(await disk())}`)
    },
    says: (text) => page.getByText(text).filter({ visible: true }).first().waitFor(),
  }
}

const scenario = (id: string, body: Scenario["body"]): Scenario => ({ id, viewport: "desktop", engine: "chromium", ci: true, body })

async function unsavable(run: Run, edit: Editing, why: RegExp, fix: () => Promise<void>): Promise<void> {
  await run.step("typing there says in words why it is not saved", async () => {
    await edit.type("// kept")
    await edit.says(why)
  })
  await run.step("the text is still there after a reload", async () => {
    await edit.reload()
    await edit.shows("// kept")
  })
  await run.step("once that is fixed, the text is saved by itself", async () => {
    await fix()
    await edit.saved("// kept")
  }, 25_000)
}

export const EDITS: readonly Scenario[] = [
  scenario("desktop-edit-through-bridge-restart", async (run) => {
    const edit = await editing(run, "away-restart.ts")
    await run.step("text is typed while the bridge is down", () => restartBridge(run.w, () => edit.type("// while down")))
    await run.step("the text is still in the editor", () => edit.shows("// while down"))
    await run.step("it is saved by itself, once", () => edit.saved("// while down", 40_000), 45_000)
  }),
  scenario("desktop-edit-through-sleep", async (run) => {
    const { page, w } = run
    const edit = await editing(run, "away-sleep.ts")
    await run.step("the laptop sleeps right after typing", async () => {
      await edit.type("// then slept")
      await leave(page, true)
      w.hop.zombify()
    })
    await Bun.sleep(2000)
    await run.step("the laptop wakes", () => comeBack(page, true, SLEPT_MS))
    await run.step("the text is still in the editor", () => edit.shows("// then slept"))
    await run.step("it is saved by itself, once", () => edit.saved("// then slept", 40_000), 45_000)
  }),
  scenario("desktop-edit-no-permission", async (run) => {
    const edit = await editing(run, "locked/away.ts")
    const folder = dirname(edit.file)
    try {
      await chmod(folder, 0o555)
      await unsavable(run, edit, /Not saved, trying again: Rove has no permission/, () => chmod(folder, 0o755))
    } finally {
      await chmod(folder, 0o755)
    }
  }),
  scenario("desktop-edit-disk-full", async (run) => {
    if (process.platform !== "linux") return console.log("disk-full: needs a small disk of its own, made on Linux only")
    const folder = join(chat(run.w, A).cwd, "small-disk")
    await mkdir(folder)
    const root = (...args: string[]) => execFileSync("sudo", ["-n", ...args])
    root("mount", "-t", "tmpfs", "-o", `size=64k,uid=${process.getuid?.()}`, "tmpfs", folder)
    try {
      const edit = await editing(run, "small-disk/away.ts")
      const filler = join(folder, "filler")
      await writeFile(filler, Buffer.alloc(1024 * 1024)).catch(() => {})
      await unsavable(run, edit, /Not saved, trying again: The disk is full/, () => rm(filler))
    } finally {
      root("umount", "-l", folder)
    }
  }),
]
