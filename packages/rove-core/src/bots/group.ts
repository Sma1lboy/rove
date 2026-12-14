export interface GroupMember {
  readonly id: string
  readonly taskId: string
  readonly name: string
  readonly handle: string
}

export interface BotGroup {
  readonly id: string
  readonly name: string
  readonly members: readonly GroupMember[]
  readonly seq: number
  readonly updated: number
  readonly dissolved?: number
}

export interface GroupReply {
  readonly member: GroupMember
  readonly state: "pending" | "done" | "unavailable" | "failed" | "interrupted" | "stopped"
  readonly text?: string
  readonly round?: number
}

export interface GroupFile {
  readonly name: string
  readonly path: string
  readonly kind: "text" | "image" | "pdf" | "file"
  readonly bytes: number
}

export interface GroupPost {
  readonly text: string
  readonly files?: readonly GroupFile[]
  readonly rounds?: number
}

export interface GroupTurn extends GroupPost {
  readonly seq: number
  readonly replies: readonly GroupReply[]
}

export interface GroupQueued extends GroupPost {
  readonly id: string
  readonly members: readonly string[]
  readonly state?: "stale"
}

export interface GroupThread {
  readonly group: BotGroup
  readonly turn: GroupTurn | null
  readonly queue?: readonly GroupQueued[]
}

export const GROUP_LIMIT = 6
export const GROUP_MESSAGE_LIMIT = 12000
export const GROUP_ROUNDS = 2
export const GROUP_QUEUE = 5
export const GROUP_FILES = 5
export const GROUP_FILE_TEXT = 32000
export const GROUP_TEXT_FILE_BYTES = 256 * 1024
export const groupBusy = (turn: GroupTurn | null) => !!turn?.replies.some((row) => row.state === "pending")

export function groupMembers(bots: readonly Omit<GroupMember, "handle">[]): GroupMember[] {
  const used = new Set(["everyone"])
  return bots.map((bot) => {
    const stem = bot.name.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || bot.id
    let handle = stem
    for (let n = 2; used.has(handle.toLowerCase()); n++) handle = `${stem}-${n}`
    used.add(handle.toLowerCase())
    return { ...bot, handle }
  })
}

export function memberLabel(member: GroupMember): string {
  return member.name === member.handle ? member.name : `${member.name} (@${member.handle})`
}

export function groupTargets(members: readonly GroupMember[], text: string, rounds = 1): GroupMember[] {
  const named = groupRecipients(members, text)
  return rounds > 1 && named.length === 1 && !/(?:^|[\s,，、。：:；;!！?？(（])@[\p{L}\p{M}\p{N}_-]/u.test(text)
    ? [...members]
    : named
}

export function groupRecipients(members: readonly GroupMember[], text: string): GroupMember[] {
  const targets = new Set<GroupMember>()
  for (const match of text.matchAll(/(?:^|[\s,，、。：:；;!！?？(（])@([\p{L}\p{M}\p{N}_-]+)/gu)) {
    if (text[match.index + match[0].length] === "/") continue
    const handle = match[1]?.toLowerCase()
    if (handle === "everyone") {
      for (const member of members) targets.add(member)
      continue
    }
    const selected = members.find((member) => member.handle.toLowerCase() === handle)
    if (!selected) return []
    targets.add(selected)
  }
  return targets.size ? [...targets] : members.slice(0, 1)
}
