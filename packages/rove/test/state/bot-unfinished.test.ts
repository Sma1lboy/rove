import {
  dateOpen,
  dueNow,
  noteOpen,
  parseAt,
  remind,
  stillOpen,
  unask,
} from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import { nextCronAfter } from "@sma1lboy/rove-daemon/daemon/automations/cron.ts"
import { describe, expect, it, vi } from "vitest"

const MIN = 60_000
const T = parseAt("2026-12-25 14:30") as number
const DAY = 24 * 60 * MIN

describe("a bot's list of unfinished things", () => {
  it("is due after an hour, not twice on one day, and at most twice in all", () => {
    let text = noteOpen("", "Essay; written; next: publish; work/essay.md", T)
    expect(text).toBe("- Essay; written; next: publish; work/essay.md (since 2026-12-25 14:30; asked 0)\n")
    expect(dueNow(text, T + 59 * MIN)).toBe(false)
    expect(dueNow(text, T + 60 * MIN)).toBe(true)
    text = noteOpen(text, "Essay; written; next: publish; work/essay.md", T + 60 * MIN, { asked: true })
    expect(dueNow(text, T + 5 * 60 * MIN)).toBe(false)
    expect(dueNow(text, T + DAY)).toBe(true)
    text = noteOpen(text, "Essay; written; next: publish; work/essay.md", T + DAY, { asked: true })
    expect(dueNow(text, T + 30 * DAY)).toBe(false)
    expect(stillOpen(text)).toBe(false)
  })

  it("counts a line with no dash or date, from an older Rove or a hand, and dates it", () => {
    const bare = "# Left with the owner\n\nEssay; written; work/essay.md\n- Poster\n  a detail of it\n"
    expect(stillOpen("# Left with the owner\n\n---\n")).toBe(false)
    expect(stillOpen(bare)).toBe(true)
    const dated = dateOpen(bare, T)
    expect(dated).toBe(
      "# Left with the owner\n\n- Essay; written; work/essay.md (since 2026-12-25 14:30; asked 0)\n- Poster (since 2026-12-25 14:30; asked 0)\n  a detail of it\n",
    )
    expect(dateOpen(dated, T + DAY)).toBe(dated)
    expect(dueNow(dated, T + 59 * MIN)).toBe(false)
    expect(dueNow(dated, T + 60 * MIN)).toBe(true)
    expect(noteOpen("Essay", "Essay", T, { asked: true })).toBe(
      "- Essay (since 2026-12-25 14:30; asked 1 on 2026-12-25 14:30)\n",
    )
  })

  it("does not count a line whose reminder never got said, and keeps one that was said before", () => {
    const said = noteOpen(noteOpen("", "Essay", T), "Essay", T + 60 * MIN, { asked: true })
    const both = noteOpen(noteOpen(said, "Poster", T), "Poster", T + 3 * 60 * MIN, { asked: true })
    const back = unask(both, T + 3 * 60 * MIN + 20_000)
    expect(back).toBe(`${said}- Poster (since 2026-12-25 14:30; asked 0)\n`)
    expect(dueNow(back, T + 4 * 60 * MIN)).toBe(true)
  })

  it("waits for the time the owner named and starts counting again", () => {
    const asked = noteOpen(noteOpen("", "Essay", T), "Essay", T, { asked: true })
    const later = noteOpen(asked, "Essay", T, { at: T + 3 * DAY })
    expect(later).toBe("- Essay (since 2026-12-25 14:30; not before 2026-12-28 14:30; asked 0)\n")
    expect(dueNow(later, T + 2 * DAY)).toBe(false)
    expect(dueNow(later, T + 3 * DAY)).toBe(true)
    expect(parseAt("2026-02-30 10:00")).toBeNull()
  })

  it("keeps one routine per bot, five minutes from another bot's, and none for an empty list", async () => {
    const rows: Record<string, unknown>[] = []
    const client = {
      request: async (name: string, p: Record<string, unknown> = {}) => {
        const at = rows.findIndex((row) => row.id === p.id)
        if (name === "automation.list") return { automations: rows }
        const cron = String(p.schedule ?? "0 0 1 1 *")
          .split(" ")
          .map(Number)
        const nextRunAt = new Date(2026, (cron[3] ?? 1) - 1, cron[2], cron[1], cron[0]).toISOString()
        if (name === "automation.create") rows.push({ ...p, id: `A${rows.length}`, enabled: true, nextRunAt })
        if (name === "automation.update") rows[at] = { ...rows[at], ...p, nextRunAt }
        if (name === "automation.delete") rows.splice(at, 1)
        return { automations: rows }
      },
    } as unknown as Parameters<typeof remind>[0]
    const at = new Date(2099, 11, 25, 15, 30).getTime()
    const open = noteOpen("", "Essay", T)
    const [one, two] = ["one", "two"].map((id) => ({ id, name: id, taskId: `T-${id}` })) as [
      Parameters<typeof remind>[1],
      Parameters<typeof remind>[1],
    ]
    await remind(client, one, open, at)
    await remind(client, one, open, at)
    expect(rows.map((row) => row.schedule)).toEqual(["30 15 25 12 *"])
    rows[0] = { ...rows[0], nextRunAt: new Date(at).toISOString() }
    await remind(client, two, open, at)
    expect(rows.map((row) => row.schedule)).toEqual(["30 15 25 12 *", "35 15 25 12 *"])
    await remind(client, one, "")
    expect(rows.map((row) => row.name)).toEqual(["two: unfinished things"])
  })

  it("after asking once, the reminder moves to the next day instead of next year", async () => {
    vi.useFakeTimers()
    try {
      const created = new Date(2026, 11, 25, 15, 30).getTime()
      const askedAt = new Date(2026, 11, 25, 16, 30).getTime()
      vi.setSystemTime(askedAt)
      const rows: Record<string, unknown>[] = []
      const client = {
        request: async (name: string, p: Record<string, unknown> = {}) => {
          const at = rows.findIndex((row) => row.id === p.id)
          if (name === "automation.list") return { automations: rows }
          const now = Date.now()
          const schedule = String(p.schedule ?? rows[at]?.schedule ?? "0 0 1 1 *")
          const nextRunAt = new Date(nextCronAfter(schedule, now)).toISOString()
          if (name === "automation.create") rows.push({ ...p, id: `A${rows.length}`, enabled: true, nextRunAt })
          if (name === "automation.update") rows[at] = { ...rows[at], ...p, nextRunAt }
          if (name === "automation.delete") rows.splice(at, 1)
          return { automations: rows }
        },
      } as unknown as Parameters<typeof remind>[0]
      const bot = { id: "one", name: "one", taskId: "T-one" }
      const open = noteOpen("", "Essay", created)
      await remind(client, bot, open, new Date(created + 60 * MIN).getTime())
      rows[0] = { ...rows[0], nextRunAt: new Date(nextCronAfter(String(rows[0]?.schedule), askedAt)).toISOString() }
      const asked = noteOpen(open, "Essay", askedAt, { asked: true })
      await remind(client, bot, asked)
      expect(rows.map((row) => row.schedule)).toEqual(["0 0 26 12 *"])
      expect(rows[0]?.nextRunAt).toBe(new Date(2026, 11, 26, 0, 0, 0, 0).toISOString())
    } finally {
      vi.useRealTimers()
    }
  })
})
