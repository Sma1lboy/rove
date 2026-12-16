import { INBOX_ICONS, type InboxIcon } from "../../contracts/inbox-icons.ts"
import { type Logo, readLogo, readLogoUrl, writeLogo } from "../../stores/inbox/inbox-logos.ts"
import { InboxMessageStore } from "../../stores/inbox/inbox-messages.ts"
import { RelayInboxStore, defaultInboxMessagesPath, defaultInboxPath } from "../../stores/inbox/relay-inbox.ts"
import { requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

export class InboxError extends Error {
  constructor(message: string, code: string) {
    super(message)
    this.name = code
  }
}

let store: RelayInboxStore | null = null
export function inboxStore(): RelayInboxStore {
  const path = defaultInboxPath()
  if (store?.path !== path) store = new RelayInboxStore(path)
  return store
}

export const messages = (): InboxMessageStore => new InboxMessageStore(defaultInboxMessagesPath())

export function nameOf(payload: Record<string, unknown>): string {
  const name = requireString(payload, "name").trim()
  if (!name || name.length > 64 || /[\p{Cc}`]/u.test(name))
    throw new InboxError("name: 1-64 characters, no backticks or control characters", "BAD_NAME")
  return name
}

export const nameTaken = (name: string) =>
  new InboxError(`another channel is already called or has the id ${name}; pick another name`, "NAME_TAKEN")

export function iconOf(payload: Record<string, unknown>): { icon: string | null | undefined; logo?: Logo } {
  if (payload.logo !== undefined) {
    if (payload.icon !== undefined) throw new InboxError("give an icon or a logo, not both", "BAD_ARGS")
    if (typeof payload.logo !== "string") throw new InboxError("logo: a PNG data URL", "BAD_LOGO")
    const logo = readLogoUrl(payload.logo)
    return { icon: logo.icon, logo }
  }
  const icon = payload.icon
  if (icon === undefined || icon === null) return { icon }
  if (!INBOX_ICONS.includes(icon as InboxIcon))
    throw new InboxError(`icon: one of ${INBOX_ICONS.join(", ")}, or null for the default`, "BAD_ICON")
  return { icon: icon as InboxIcon }
}

export const logoCommit = (logo: Logo | undefined) => (logo ? () => writeLogo(logo) : undefined)

export const INBOX_EDIT_HANDLER: DaemonRequestHandler = {
  name: "inbox.tokenEdit",
  async handle(payload) {
    const name = payload.name === undefined ? undefined : nameOf(payload)
    const { icon, logo } = iconOf(payload)
    if (name === undefined && icon === undefined)
      throw new InboxError("give a name, an icon or a logo, or both", "BAD_ARGS")
    const expect = (payload as { expect?: { createdAt?: unknown; name?: unknown; icon?: unknown } }).expect
    if (
      expect !== undefined &&
      (typeof expect?.createdAt !== "string" ||
        typeof expect.name !== "string" ||
        !(expect.icon === undefined || expect.icon === null || typeof expect.icon === "string"))
    )
      throw new InboxError("expect: {createdAt, name, icon?}", "BAD_ARGS")
    const edited = await inboxStore().editToken(
      requireString(payload, "id"),
      {
        ...(name !== undefined ? { name } : {}),
        ...(icon !== undefined ? { icon: icon === "inbox" ? null : icon } : {}),
      },
      expect as { createdAt: string; name: string; icon?: string | null } | undefined,
      (t, all) => messages().settleLegacy(t, all),
      logoCommit(logo),
    )
    if (!("error" in edited))
      return { id: edited.record.id, name: edited.record.name, icon: edited.record.icon ?? null }
    if (edited.error === "NAME_TAKEN") throw nameTaken(name ?? "")
    throw edited.error === "NOT_FOUND"
      ? new InboxError("no such channel", "TOKEN_NOT_FOUND")
      : edited.error === "AMBIGUOUS"
        ? new InboxError("more than one channel has that name; use its id", "AMBIGUOUS")
        : new InboxError("this channel changed since you looked; reload and try again", "STALE")
  },
}

export const INBOX_LOGO_HANDLER: DaemonRequestHandler = {
  name: "inbox.logo",
  async handle(payload) {
    const image = await readLogo(requireString(payload, "hash"))
    if (!image) throw new InboxError("no such logo", "LOGO_NOT_FOUND")
    return { image }
  },
}
