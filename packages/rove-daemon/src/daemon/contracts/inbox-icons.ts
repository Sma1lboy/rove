export const INBOX_ICONS = [
  "inbox",
  "bell",
  "alert-triangle",
  "chart",
  "hammer",
  "git-pull-request",
  "robot",
  "mail",
] as const

export type InboxIcon = (typeof INBOX_ICONS)[number]

export const inboxIcon = (value: unknown): InboxIcon =>
  INBOX_ICONS.includes(value as InboxIcon) ? (value as InboxIcon) : "inbox"

export const INBOX_LOGO = /^logo:([0-9a-f]{64})$/

export const logoHash = (value: unknown): string | null =>
  typeof value === "string" ? (INBOX_LOGO.exec(value)?.[1] ?? null) : null
