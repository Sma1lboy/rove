import { resolve } from "node:path"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { daemonOf, simpleRpc } from "../handlers/handler-helpers.ts"
import { ownSession } from "../runtime/dispatcher.ts"
import { F } from "./flags.ts"
import type { VerbContext, VerbSpec } from "./types.ts"
import { resolveTarget } from "./verbs-edit.ts"

async function pagePublish(ctx: VerbContext): Promise<unknown> {
  const { args } = ctx
  const taskId = await resolveTarget(ctx, "page-publish")
  let tabId = args.str("tab")
  if (!tabId) {
    const self = await ownSession(daemonOf(ctx))
    if (self?.taskId === taskId) tabId = self.tabId
  }
  const title = args.str("title")
  const file = resolve(expandTilde(args.require("file")))
  const html = args.sent.get(file)
  return simpleRpc(ctx, "page.publish", {
    taskId,
    file,
    ...(html === undefined ? {} : { html }),
    ...(tabId ? { tabId } : {}),
    ...(title ? { title } : {}),
  })
}

async function pageList(ctx: VerbContext): Promise<unknown> {
  const taskId = ctx.args.str("task-id")
  return simpleRpc(ctx, "page.list", taskId ? { taskId } : {})
}

export const PAGE_VERBS: VerbSpec[] = [
  {
    name: "page-publish",
    brief: "Publish an HTML file to the page server and return its link.",
    group: "drive",
    summary:
      "Publish a self-contained HTML file (inline CSS, scripts and images, at most 4 MB) to the page server in `pages.server` and return { page } with `url`: the link to send. Publishing the same file from the same task again is a new round behind the same link. Readers leave notes on the page; new ones go to the owner's Inbox, and you get the ones the owner sends on. Without --task-id it publishes for your own task. Fails with PAGES_NOT_CONFIGURED when no server is set.",
    flags: [
      {
        name: "file",
        type: "string",
        required: true,
        file: "sent",
        placeholder: "PATH",
        description: "The HTML file to publish.",
      },
      {
        name: "title",
        type: "string",
        placeholder: "TEXT",
        description: "Shown beside the round. Default: the file name.",
      },
      F.taskId(false),
      {
        name: "tab",
        type: "string",
        placeholder: "tab-N",
        description: "The tab that gets the notes. Default: the tab you run in.",
      },
    ],
    handler: pagePublish,
  },
  {
    name: "page-list",
    brief: "List published pages, every task's or one task's.",
    group: "read",
    summary: "List published pages (slug, url, title, round, task), every task's or one task's with --task-id.",
    flags: [F.taskId(false)],
    handler: pageList,
  },
]
