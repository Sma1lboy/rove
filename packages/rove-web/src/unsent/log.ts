import { createStore } from "../store.ts"
import { keepPage } from "./pages.ts"

export interface Send {
  readonly once: string
  readonly at: number
  readonly op: string
  readonly args: Readonly<Record<string, unknown>>
  readonly box?: string
  readonly failed?: true
  readonly files?: string
  readonly left?: true
  readonly taking?: { readonly op: string; readonly args: Readonly<Record<string, unknown>>; readonly since?: number }
}

export interface PageRecord<Chat> {
  readonly sends: readonly Send[]
  readonly chat: Chat | null
}

export const sends = createStore<readonly Send[]>([])
let chat: unknown = null

export const onceKey = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

function save(): boolean {
  const list = sends.get()
  return keepPage(list.length || chat ? { sends: list, chat } : null)
}

export function keepChat(part: unknown): void {
  if (!part && !chat) return
  chat = part
  save()
}

export function recordSend(send: Send): boolean {
  sends.set([...sends.get().filter((one) => one.once !== send.once), send])
  return save()
}

export function dropSends(gone: (send: Send) => boolean): void {
  const rest = sends.get().filter((one) => !gone(one))
  if (rest.length === sends.get().length) return
  sends.set(rest)
  save()
}

export const dropSend = (once: string): void => dropSends((one) => one.once === once)
export const dropFailed = (box: string): void => dropSends((one) => one.box === box && one.failed === true && !one.left)
export const logged = (once: string): boolean => sends.get().some((one) => one.once === once)
