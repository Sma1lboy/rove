import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { remember } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { dialog, toast } from "../ui.ts"
import { ConfirmDialog } from "../ui/controls/dialogs.tsx"

export interface ChatRows {
  readonly connectors: readonly {
    readonly id: string
    readonly connected: boolean
    readonly account?: string
    readonly botTaskId?: string
    readonly botName?: string
  }[]
}

export type HandoffKind = "give" | "take" | "release" | "none"

export function handoffKind(from: string | null | undefined, to: string | null): HandoffKind {
  if ((from ?? null) === to) return "none"
  if (to === null) return "release"
  return from ? "take" : "give"
}

const c = (key: string, params?: Record<string, string>): string => t(`settings.connectors.${key}`, params)
const said = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export function releaseCopy(names: { name: string; from: string }) {
  return { title: c("handReleaseTitle", names), body: c("handReleaseBody", names), confirm: c("handReleaseOk", names) }
}

const holder = (rows: ChatRows, id: string) => rows.connectors.find((row) => row.id === id)
export const landed = (rows: ChatRows, id: string, to: string | null): boolean =>
  (holder(rows, id)?.botTaskId ?? null) === to

interface Party {
  readonly id: string
  readonly name: string
}
interface Handoff {
  readonly id: string
  readonly name: string
  readonly from: Party | null
  readonly to: Party | null
  readonly nameOf?: (taskId: string, fallback?: string) => string
}
type Ask = <T>(op: string, params?: Record<string, unknown>) => Promise<T>

export class HandoffChanged extends Error {
  constructor(
    message: string,
    readonly rows: ChatRows,
  ) {
    super(message)
  }
}

export async function moveConnector(ask: Ask, o: Handoff): Promise<ChatRows> {
  const names = { name: o.name, from: o.from?.name ?? "", to: o.to?.name ?? "" }
  const who = (rows: ChatRows): string => {
    const row = holder(rows, o.id)
    return row?.botTaskId ? (o.nameOf?.(row.botTaskId, row.botName) ?? row.botName ?? row.botTaskId) : ""
  }
  const goes = (rows: ChatRows): string =>
    who(rows) ? c("handGoes", { name: o.name, who: who(rows) }) : c("handGoesNone", names)
  const before = await ask<ChatRows>("connectors.chat").catch((err) => {
    throw new Error(`${c("handNotTried", names)} (${said(err)})`)
  })
  if (!landed(before, o.id, o.from?.id ?? null))
    throw new HandoffChanged(`${c("handChanged", names)} ${goes(before)}`, before)
  try {
    /* act-ok: 1 the picker or switch holds the pick */
    await ask("connectors.chatUpdate", { id: o.id, botTaskId: o.to?.id ?? null })
  } catch (err) {
    if (err instanceof BridgeRequestError && err.code !== "NOT_CONNECTED")
      throw new Error(`${c(o.from ? "handStays" : "handStaysNone", names)} (${said(err)})`)
    throw new Error(`${c("handUnknown", names)} (${said(err)})`)
  }
  const after = await ask<ChatRows>("connectors.chat").catch((err) => {
    throw new Error(`${c("handUnknown", names)} (${said(err)})`)
  })
  if (!landed(after, o.id, o.to?.id ?? null))
    throw new HandoffChanged(`${c("handNotThere", names)} ${goes(after)}`, after)
  return after
}

export function handConnector(
  model: AppModel,
  o: Handoff & { readonly done: (rows: ChatRows) => void },
): Promise<void> | undefined {
  const kind = handoffKind(o.from?.id, o.to?.id ?? null)
  if (kind === "none") return
  const names = { name: o.name, from: o.from?.name ?? "", to: o.to?.name ?? "" }
  const keep = (rows: ChatRows): void => {
    remember(model, "connectors.chat", undefined, rows)
    o.done(rows)
  }
  const move = async (): Promise<void> => {
    try {
      keep(await moveConnector((op, params) => model.client.request(op as never, params), o))
    } catch (err) {
      if (err instanceof HandoffChanged) keep(err.rows)
      throw err
    }
    if (kind === "take")
      toast(c("handMoved", names), "info", {
        label: c("handUndo"),
        run: () => void handConnector(model, { ...o, from: o.to, to: o.from })?.catch(() => {}),
      })
  }
  if (kind !== "release")
    return move().catch((err) => {
      toast(said(err), "error")
      throw err
    })
  const copy = releaseCopy(names)
  dialog.set(
    <ConfirmDialog tone="primary" title={copy.title} body={copy.body} confirmLabel={copy.confirm} onConfirm={move} />,
  )
}
