import { randomBytes, randomUUID } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { AutomationRunStatus } from "../../automations/automation-contracts.ts"
import { runAutomationOnce } from "../../automations/automation-runner.ts"
import { botChannelPrompt, externalMessagePrompt } from "../../automations/routine-prompt.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import {
  type InboxBotBinding,
  type InboxImage,
  type InboxToken,
  defaultInboxDir,
  defaultInboxImagesDir,
} from "../../stores/inbox/relay-inbox.ts"
import type { DaemonHandlerContext } from "../handlers.ts"
import { runnerDepsOf } from "../work/handlers-automations.ts"
import { inboxStore, messages } from "./handlers-inbox-edit.ts"

const QUEUED: ReadonlySet<AutomationRunStatus> = new Set(["dispatched", "revived", "ran", "skipped_precheck"])

export interface Accepted {
  readonly token: InboxToken
  readonly text: string
  readonly agent: boolean
  readonly images: readonly InboxImage[]
  readonly at: number
}

export const fromToken = (name: string): string => `inbox token \`${name}\``
export const INBOX_CONNECTOR = "inbox"

const titleNow = (from: string): string => `${from} ${new Date().toLocaleString("sv-SE").slice(5, 16)}`

async function openMessageTask(ctx: DaemonHandlerContext, from: string): Promise<string> {
  const dir = defaultInboxDir()
  await mkdir(dir, { recursive: true })
  const task = await ctx.orch.openDirectoryTask({ dir, title: titleNow(from) })
  await ctx.orch.setConnector(task.id, INBOX_CONNECTOR)
  return task.id
}

async function saveImages(images: readonly InboxImage[]): Promise<string[]> {
  if (images.length === 0) return []
  const dir = defaultInboxImagesDir()
  await mkdir(dir, { recursive: true })
  return Promise.all(
    images.map(async (image) => {
      const ext = image.type === "image/jpeg" ? "jpg" : image.type.slice("image/".length)
      const path = join(dir, `inbox-${randomBytes(8).toString("hex")}.${ext}`)
      await writeFile(path, Buffer.from(image.data, "base64"), { mode: 0o600 })
      return path
    }),
  )
}

async function threadTask(ctx: DaemonHandlerContext, t: InboxToken): Promise<string> {
  const { tokens } = await inboxStore().read()
  const open = (await messages().threadsOf(t, tokens)).find((id) => {
    const task = ctx.orch.getTask(id)
    return task && !task.archived && !ctx.tabs?.get(id).state?.tabs.length
  })
  return open ?? openMessageTask(ctx, t.name)
}

export async function startOn(ctx: DaemonHandlerContext, taskId: string, prompt: string): Promise<void> {
  const outcome = await ctx.runtime.startTaskSessionWithPrompt(ctx.selfLink, taskId, prompt)
  if (!outcome.started) throw new Error(outcome.error ?? "the engine did not start")
}

export function boundBot(ctx: DaemonHandlerContext, binding: InboxBotBinding | undefined) {
  if (!binding) return null
  const bot = ctx.runtime.botInfo?.(binding.id) ?? null
  const ready = bot?.createdAt === binding.createdAt && !bot.paused
  return {
    id: binding.id,
    createdAt: binding.createdAt,
    name: bot?.createdAt === binding.createdAt ? bot.name : null,
    ready,
    taskId: ready ? (bot.taskId ?? null) : null,
  }
}

export async function routeAccepted(
  ctx: DaemonHandlerContext,
  verdict: Accepted,
  via: "token" | "webhook" = "token",
): Promise<{ status: number; reason: string }> {
  const name = verdict.token.name
  const bot = verdict.token.bot
  if (bot && ctx.runtime.deliverToBot) {
    const images = await saveImages(verdict.images)
    const marker = `[Rove inbox ${verdict.token.id} ${randomUUID()}]`
    const text = images.length ? `${verdict.text}\n\nPictures sent with it: ${images.join(", ")}` : verdict.text
    try {
      await ctx.runtime.deliverToBot(ctx.daemon.socketPath, bot, botChannelPrompt(marker, name, text), {
        marker,
        tokenId: verdict.token.id,
        createdAt: verdict.token.createdAt,
        sender: name,
        ...(verdict.token.icon ? { icon: verdict.token.icon } : {}),
        text: verdict.text,
        images,
      })
    } catch (err) {
      const gone = (err as { code?: unknown }).code === "BOT_UNAVAILABLE"
      const reason = gone ? "bot_unavailable" : "bot_unreachable"
      logDaemonError("relay-inbox", err)
      if (via !== "webhook") await inboxStore().refuseAccepted(verdict.token.id, verdict.at, reason)
      return { status: gone ? 409 : 503, reason }
    }
    return { status: 202, reason: "accepted" }
  }
  const external = { from: via === "webhook" ? `webhook \`${name}\`` : fromToken(name), text: verdict.text }
  if (!verdict.agent || !verdict.token.routineId) {
    const taskId = verdict.agent ? await openMessageTask(ctx, name) : await threadTask(ctx, verdict.token)
    const images = await saveImages(verdict.images)
    const channel = { id: verdict.token.id, createdAt: verdict.token.createdAt }
    const icon = verdict.token.icon ? { icon: verdict.token.icon } : {}
    await messages().add({
      id: taskId,
      from: name,
      ...icon,
      channel,
      text: verdict.text,
      ...(images.length ? { images } : {}),
    })
    await ctx.orch.setTitle(taskId, titleNow(name))
    if (!verdict.agent) await ctx.inbox.record(taskId, "turn-complete", undefined, null)
    if (verdict.agent)
      void startOn(ctx, taskId, externalMessagePrompt(external, true)).catch((err: unknown) =>
        logDaemonError("relay-inbox", err),
      )
    return { status: 202, reason: "accepted" }
  }
  const automation = ctx.automations.get(verdict.token.routineId)
  if (!automation) return { status: 409, reason: "routine_unavailable" }
  const run = runAutomationOnce(runnerDepsOf(ctx), automation, {
    scheduledFor: Date.now(),
    trigger: "webhook",
    event: {
      name: "inbox",
      summary: via === "webhook" ? `webhook "${name}"` : `inbox token "${name}"`,
      external,
    },
  })
  if (via !== "webhook") {
    void run.catch((err: unknown) => logDaemonError("relay-inbox", err))
    return { status: 202, reason: "accepted" }
  }
  const status = await run.catch((err: unknown) => {
    logDaemonError("relay-inbox", err)
    return "dispatch_failed" as const
  })
  return QUEUED.has(status) ? { status: 202, reason: "accepted" } : { status: 503, reason: "routine_not_queued" }
}
