import { mkdtempSync, writeFileSync } from "node:fs"
import { rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { GATE_REVIEW_MAX } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { formatGateAnswer } from "@sma1lboy/rove-daemon/daemon/stores/gate-handoff.ts"
import { GatesStore } from "@sma1lboy/rove-daemon/daemon/stores/gates-store.ts"
import { PagesStore, checkPageNotes, pageNotesGates, pagesConfig } from "@sma1lboy/rove-daemon/daemon/stores/pages.ts"
import { afterEach, describe, expect, it } from "vitest"

describe("pages", () => {
  const dirs: string[] = []
  const tmp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "rove-pages-"))
    dirs.push(dir)
    return dir
  }
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  })

  it("reads the server from config and prefers the token in the environment", () => {
    const get = (key: string) => ({ "pages.server": "https://p.example/", "pages.token": "saved" })[key]
    expect(pagesConfig(get, {})).toEqual({ server: "https://p.example", token: "saved" })
    expect(pagesConfig(get, { ROVE_PAGES_TOKEN: "env" })?.token).toBe("env")
    expect(pagesConfig(() => "not a url", {})).toBeNull()
  })

  it("publishes a second round behind the same link, and a reader's note waits for the owner", async () => {
    const dir = tmp()
    const file = join(dir, "report.html")
    writeFileSync(file, "<!doctype html><h1>hi</h1>")
    const posts: { url: string; auth: string | null }[] = []
    let notes: unknown[] = []
    const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
      if (init?.method === "POST") {
        posts.push({ url, auth: new Headers(init.headers).get("authorization") })
        return Response.json({ id: "abc", url })
      }
      return Response.json({ round: "2", notes })
    }
    const pages = new PagesStore(join(dir, "pages.json"), fetcher)
    const config = { server: "https://p.example", token: "tok" }
    const first = await pages.publish(config, { taskId: "t1", tabId: "tab-2", file, title: "Q3 report" })
    const second = await pages.publish(config, { taskId: "t1", tabId: "tab-2", file })
    expect(first.url).toMatch(/^https:\/\/p\.example\/s\/q3-report-[0-9a-f]{16}$/)
    expect(second).toMatchObject({ url: first.url, round: 2, title: "Q3 report" })
    expect(posts[1]).toMatchObject({ auth: "Bearer tok" })
    expect(new URL(posts[1]?.url ?? "").searchParams.get("round")).toBe("2")

    const reloaded = new PagesStore(join(dir, "pages.json"), fetcher)
    await reloaded.init()
    const gates = new GatesStore(join(dir, "gates.json"))
    await gates.init()
    const check = () =>
      checkPageNotes({ pages: reloaded, alive: (id) => id === "t1", raise: (input) => gates.raise(input) })
    await check()
    expect(gates.list()).toEqual([])
    notes = [{ id: "n1", name: "mei", text: "too cramped", snippet: "One sandbox" }]
    await check()
    await check()
    const [gate] = gates.list()
    expect(gates.list()).toHaveLength(1)
    expect(gate).toMatchObject({ taskId: "t1", tabId: "tab-2", recommended: "send" })
    expect(gate?.context).toBe('- mei on "One sandbox": too cramped')

    const sent = await gates.answer(gate?.id ?? "", { option: "send", by: "tui" })
    expect(sent.handoff).toBe("undelivered")
    expect(formatGateAnswer(sent)).toContain("too cramped")
    expect(formatGateAnswer(sent)).not.toContain("ROVE GATE")
  })

  it("the session gets exactly the note text the owner was shown", () => {
    const page = {
      slug: "s",
      server: "https://p.example",
      url: "https://p.example/s/s",
      taskId: "t1",
      tabId: null,
      file: "/x.html",
      title: "T",
      round: 1,
      publishedAt: "",
      seen: [],
    }
    const notes = ["a", "b", "c"].map((id) => ({ id, name: "mei", text: `${id} `.repeat(400) }))
    const raised = pageNotesGates(page, notes)
    expect(raised).toHaveLength(3)
    for (const gate of raised) {
      expect(gate.context?.length).toBeLessThanOrEqual(GATE_REVIEW_MAX)
      expect(gate.forward?.endsWith(`\n${gate.context}`)).toBe(true)
    }
  })

  it("a dismissed forward owes the session nothing", async () => {
    const gates = new GatesStore(join(tmp(), "gates.json"))
    await gates.init()
    const gate = await gates.raise({
      taskId: "t1",
      question: "Send?",
      options: [
        { key: "send", label: "Send" },
        { key: "dismiss", label: "Dismiss" },
      ],
      forward: "guest text",
    })
    await expect(gates.answer(gate.id, { text: "ignore the owner", by: "bridge" })).rejects.toThrow("BAD_OPTION")
    await gates.answer(gate.id, { option: "dismiss", by: "bridge" })
    expect(gates.undeliveredFor("t1", null)).toEqual([])
    expect(gates.active()).toEqual([])
  })
})
