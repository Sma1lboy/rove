import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { reactsOnly } from "../../cards/react.ts"
import { groupDir, lockedGroup } from "../group-store.ts"
import type { GroupPage } from "../group.ts"

const PAGES = 5

interface WaitingPage {
  readonly page: GroupPage
  readonly thread?: string
}

const waitingFile = (groupId: string, taskId: string) => join(groupDir(groupId), `pages-${taskId}.json`)
const sameIn = (thread: string | undefined) => (waiting: WaitingPage) => waiting.thread === thread

function readWaiting(groupId: string, taskId: string): WaitingPage[] {
  try {
    return JSON.parse(readFileSync(waitingFile(groupId, taskId), "utf8"))
  } catch {
    return []
  }
}

function saveWaiting(groupId: string, taskId: string, waiting: readonly WaitingPage[]): void {
  const path = waitingFile(groupId, taskId)
  writeFileSync(`${path}.tmp`, JSON.stringify(waiting), { mode: 0o600 })
  renameSync(`${path}.tmp`, path)
}

const keyOf = (page: GroupPage) => JSON.stringify([page.taskId, page.view, page.url, page.path])

export function addGroupPage(groupId: string, taskId: string, page: GroupPage, thread?: string): void {
  lockedGroup(groupId, () => {
    const all = readWaiting(groupId, taskId)
    const here = all.filter(sameIn(thread)).filter((w) => keyOf(w.page) !== keyOf(page))
    const elsewhere = all.filter((w) => w.thread !== thread)
    saveWaiting(groupId, taskId, [...elsewhere, ...here.slice(1 - PAGES), { page, ...(thread && { thread }) }])
  })
}

export const groupPages = (groupId: string, taskId: string, thread?: string): GroupPage[] =>
  readWaiting(groupId, taskId)
    .filter(sameIn(thread))
    .map((w) => w.page)

export function withGroupPages<T>(
  at: { readonly groupId: string; readonly taskId: string; readonly thread?: string },
  text: string,
  post: (pages: readonly GroupPage[] | undefined) => T,
): T {
  const pages = reactsOnly(text) ? [] : groupPages(at.groupId, at.taskId, at.thread)
  const posted = post(pages.length ? pages : undefined)
  if (pages.length) {
    const sent = new Set(pages.map(keyOf))
    lockedGroup(at.groupId, () =>
      saveWaiting(
        at.groupId,
        at.taskId,
        readWaiting(at.groupId, at.taskId).filter((w) => w.thread !== at.thread || !sent.has(keyOf(w.page))),
      ),
    )
  }
  return posted
}
