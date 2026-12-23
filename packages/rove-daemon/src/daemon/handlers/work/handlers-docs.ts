import { join } from "node:path"
import { refuseSshSession } from "../../../ssh-session.ts"
import { isUngrouped } from "../../../task-scratch.ts"
import type {
  DocChanges,
  DocFollowWhy,
  DocNotice,
  DocPart,
  DocSession,
  DocSharedPage,
} from "../../contracts/doc-contracts.ts"
import { DocFollows } from "../../docs/doc-follows.ts"
import { DocHistory, type Doing } from "../../docs/doc-history.ts"
import { docPage } from "../../docs/doc-page.ts"
import {
  docText,
  exportDoc,
  exportPath,
  exportPreview,
  importName,
  pathFrom,
  readImport,
  targetAt,
} from "../../docs/doc-transfer.ts"
import { type DocProject, ProjectDocs, docName, docProject } from "../../docs/project-docs.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { type PageRecord, newPageSlug } from "../../stores/pages.ts"
import { resolvePtyOwner } from "../../worktree/cwd-task.ts"
import { optionalNumber, optionalString, requireNumber, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { pageServer, pageServerOrNull, pagesOf } from "../service/handlers-pages.ts"
import { limitToWorktree } from "../worktree/file-limit.ts"

function open(payload: Record<string, unknown>, ctx: DaemonHandlerContext) {
  const taskId = requireString(payload, "taskId")
  const task = ctx.orch.getTask(taskId)
  if (!task) throw new Error(`task not found: ${taskId}`)
  return {
    docs: new ProjectDocs(ctx.daemon.homeDir),
    project: docProject(task),
    worktree: task.worktreePath || task.repo,
    allow: async (path: string) => {
      if (targetAt(task.worktreePath, path).inWorktree) refuseSshSession(task, "Using a file of the checkout")
      await limitToWorktree(ctx, task.worktreePath || task.repo, path)
    },
  }
}

function historyOf(payload: Record<string, unknown>, ctx: DaemonHandlerContext): DocHistory {
  const { docs, project } = open(payload, ctx)
  const history = DocHistory.of(docs.folder(project))
  history.observe()
  return history
}

export function recorded<T>(docs: ProjectDocs, project: DocProject, act: () => T, doing: (result: T) => Doing): T {
  const note = (now?: Doing) => {
    try {
      DocHistory.of(docs.folder(project)).observe(now)
    } catch (err) {
      logDaemonError("doc-history", err)
    }
  }
  note()
  const result = act()
  note(doing(result))
  return result
}

function textOf(payload: Record<string, unknown>): string {
  if (typeof payload.text !== "string") throw new Error("text must be a string")
  return payload.text
}

const WHY: readonly DocFollowWhy[] = ["quoted", "notes", "edited"]

function followsOf(payload: Record<string, unknown>, ctx: DaemonHandlerContext): DocFollows {
  const { docs, project } = open(payload, ctx)
  return new DocFollows(docs.folder(project))
}

function sessionsOf(payload: Record<string, unknown>, ctx: DaemonHandlerContext): DocSession[] {
  const { docs, project } = open(payload, ctx)
  const name = docName(payload.name)
  const folder = docs.folder(project)
  const follows = new DocFollows(folder)
  return ctx.orch.listTasks().flatMap((task): DocSession[] => {
    if (task.archived) return []
    try {
      if (docs.folder(docProject(task)) !== folder) return []
    } catch {
      return []
    }
    const tabs = (ctx.tabs?.get(task.id).state?.tabs ?? []).filter((tab) => tab.kind === "engine")
    return (tabs.length > 0 ? tabs : [{ id: "tab-1", title: null }]).map((tab) => ({
      taskId: task.id,
      tabId: tab.id,
      title: task.title,
      tab: tabs.length > 1 && typeof tab.title === "string" ? tab.title : null,
      follow: follows.of(name, task.id, tab.id),
    }))
  })
}

const REPLY_CHARS = 2_000_000

function fitting(changes: DocChanges): DocChanges {
  const size = (part: DocPart | null) => part?.text.length ?? 0
  const sections = changes.sections.reduce((sum, s) => sum + size(s.before) + size(s.after), 0)
  const cut = (part: DocPart | null) => part && { ...part, text: "" }
  return {
    ...changes,
    ...(sections > REPLY_CHARS
      ? { sections: changes.sections.map((s) => ({ ...s, before: cut(s.before), after: cut(s.after) })) }
      : {}),
    ...((changes.patch?.length ?? 0) > REPLY_CHARS ? { patch: null } : {}),
  }
}

const sharedPage = ({ url, round, publishedAt }: PageRecord): DocSharedPage => ({ url, round, publishedAt })

export function docNotice(payload: Record<string, unknown>, ctx: DaemonHandlerContext): DocNotice {
  const tabId = requireString(payload, "tabId")
  const taskId = resolvePtyOwner(ctx.orch.listTasks(), requireString(payload, "taskId"), tabId)
  const nothing: DocNotice = { text: null, taken: [] }
  const task = ctx.orch.getTask(taskId)
  if (!task || isUngrouped(task) || !task.repo) return nothing
  const follows = followsOf({ taskId }, ctx)
  if (Array.isArray(payload.giveBack)) {
    follows.giveBack(taskId, tabId, payload.giveBack as DocNotice["taken"])
    return nothing
  }
  return follows.take(taskId, tabId, payload.name === undefined ? undefined : docName(payload.name))
}

export const DOC_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "doc.list",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return docs.list(project)
    },
  },
  {
    name: "doc.read",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return { doc: docs.read(project, payload.name, optionalString(payload, "known")) }
    },
  },
  {
    name: "doc.write",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      const name = docName(payload.name)
      const base = optionalString(payload, "base") ?? null
      return recorded(
        docs,
        project,
        () => docs.write(project, name, textOf(payload), base, payload.force === true),
        (wrote) => ({ names: "conflict" in wrote ? [] : [name] }),
      )
    },
  },
  {
    name: "doc.create",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      const text = payload.text === undefined ? "" : textOf(payload)
      return recorded(
        docs,
        project,
        () => docs.create(project, payload.name, text),
        ({ name }) => ({ names: [name] }),
      )
    },
  },
  {
    name: "doc.rename",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return recorded(
        docs,
        project,
        () => docs.rename(project, payload.name, payload.to),
        ({ name }) => ({ names: [name] }),
      )
    },
  },
  {
    name: "doc.remove",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      const name = docName(payload.name)
      return recorded(
        docs,
        project,
        () => docs.remove(project, name),
        () => ({ names: [name] }),
      )
    },
  },
  {
    name: "doc.restore",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return recorded(
        docs,
        project,
        () => docs.restore(project, payload.trash),
        ({ name }) => ({ names: [name], action: "restored" }),
      )
    },
  },
  {
    name: "doc.history",
    handle(payload, ctx) {
      const history = historyOf(payload, ctx)
      if (payload.name === undefined) return { docs: history.list() }
      return { doc: history.versions(docName(payload.name), optionalNumber(payload, "version")) }
    },
  },
  {
    name: "doc.changes",
    handle(payload, ctx) {
      const from = payload.from === null ? null : optionalNumber(payload, "from")
      return fitting(historyOf(payload, ctx).changes(docName(payload.name), from, optionalNumber(payload, "to")))
    },
  },
  {
    name: "doc.version",
    handle(payload, ctx) {
      return historyOf(payload, ctx).text(docName(payload.name), requireNumber(payload, "version"))
    },
  },
  {
    name: "doc.restoreVersion",
    handle(payload, ctx) {
      const base = optionalString(payload, "base") ?? null
      return historyOf(payload, ctx).restore(docName(payload.name), requireNumber(payload, "version"), base)
    },
  },
  {
    name: "doc.import",
    async handle(payload, ctx) {
      const { docs, project, worktree, allow } = open(payload, ctx)
      const path = pathFrom(worktree, requireString(payload, "path"))
      await allow(path)
      const { text, source } = await readImport(path)
      const asked = optionalString(payload, "name") ?? importName(source.path)
      const made = recorded(
        docs,
        project,
        () => docs.create(project, asked, text),
        ({ name }) => ({ names: [name], action: "imported", source }),
      )
      DocHistory.of(docs.folder(project)).keep(made.name, { target: targetAt(worktree, source.path) })
      return made
    },
  },
  {
    name: "doc.exportPreview",
    async handle(payload, ctx) {
      const { worktree, allow } = open(payload, ctx)
      const history = historyOf(payload, ctx)
      const name = docName(payload.name)
      const asked = optionalString(payload, "path")
      const path = exportPath(name, worktree, { asked, target: history.kept(name).target })
      await allow(path)
      const preview = exportPreview(history.folder, name, path)
      return { ...preview, patch: (preview.patch?.length ?? 0) > REPLY_CHARS ? null : preview.patch }
    },
  },
  {
    name: "doc.export",
    async handle(payload, ctx) {
      const { worktree, allow } = open(payload, ctx)
      const history = historyOf(payload, ctx)
      const name = docName(payload.name)
      const path = requireString(payload, "path")
      await allow(path)
      const base = optionalString(payload, "base") ?? null
      const wrote = exportDoc(history.folder, name, { path, rev: requireString(payload, "rev"), base })
      if (!("conflict" in wrote)) history.keep(name, { target: targetAt(worktree, path) })
      return "conflict" in wrote ? { conflict: true, ...(wrote.kept ? { kept: wrote.kept } : {}) } : wrote
    },
  },
  {
    name: "doc.sharePreview",
    handle(payload, ctx) {
      const history = historyOf(payload, ctx)
      const name = docName(payload.name)
      const { text, rev } = docText(history.folder, name)
      const server = pageServerOrNull(ctx)?.server ?? null
      const slug = history.kept(name).page
      const page = slug ? pagesOf(ctx).get(slug) : undefined
      return { rev, ...docPage(name, text), server, page: page && page.server === server ? sharedPage(page) : null }
    },
  },
  {
    name: "doc.share",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const history = historyOf(payload, ctx)
      const name = docName(payload.name)
      const { title, html } = docPage(name, docText(history.folder, name, requireString(payload, "rev")).text)
      const config = pageServer(ctx)
      const pages = pagesOf(ctx)
      const slug = history.kept(name).page ?? newPageSlug(title)
      history.keep(name, { page: slug })
      const file = join(history.folder, name)
      return {
        page: sharedPage(await pages.publish(config, { taskId, tabId: null, file, title, doc: { slug, html } })),
      }
    },
  },
  {
    name: "doc.follows",
    handle(payload, ctx) {
      return { sessions: sessionsOf(payload, ctx) }
    },
  },
  {
    name: "doc.follow",
    handle(payload, ctx) {
      const follows = followsOf(payload, ctx)
      const [name, taskId, tabId] = [
        docName(payload.name),
        requireString(payload, "taskId"),
        requireString(payload, "tabId"),
      ]
      if (payload.on === false) follows.unfollow(name, taskId, tabId)
      else
        follows.follow(
          name,
          taskId,
          tabId,
          WHY.find((why) => why === payload.why),
        )
      return {}
    },
  },
  {
    name: "doc.notice",
    handle: docNotice,
  },
]
