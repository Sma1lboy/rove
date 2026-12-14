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

export const GROUP_WHY = ["asked", "expertise", "adds", "answer", "covered", "not-mine", "nothing-new"] as const
export type GroupWhy = (typeof GROUP_WHY)[number]

export interface GroupReply {
  readonly member: GroupMember
  readonly state: "pending" | "done" | "silent" | "unavailable" | "failed" | "interrupted" | "stopped"
  readonly stage?: "judge" | "reply"
  readonly why?: GroupWhy
  readonly text?: string
  /** Legacy: turns saved before members judged for themselves ran fixed discussion rounds. */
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
}

export interface GroupTurn extends GroupPost {
  readonly seq: number
  readonly replies: readonly GroupReply[]
  readonly open?: true
  readonly calls?: number
  readonly ended?: "quiet" | "fuse" | "stopped" | "interrupted"
  /** Legacy, read only: see GroupReply.round. */
  readonly rounds?: number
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
export const GROUP_CALLS = 24
export const GROUP_TURN_MS = 10 * 60_000
export const GROUP_JUDGE_MS = 45_000
export const GROUP_QUEUE = 5
export const GROUP_FILES = 5
export const GROUP_FILE_TEXT = 32000
export const GROUP_TEXT_FILE_BYTES = 256 * 1024
export const groupBusy = (turn: GroupTurn | null) =>
  !!turn && (turn.open === true || turn.replies.some((row) => row.state === "pending"))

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

/** Members the owner named; a hint for each bot's own judgment, never a route. */
export function groupMentions(members: readonly GroupMember[], text: string): GroupMember[] {
  const named = new Set<GroupMember>()
  for (const match of text.matchAll(/(?:^|[\s,，、。：:；;!！?？(（])@([\p{L}\p{M}\p{N}_-]+)/gu)) {
    if (text[match.index + match[0].length] === "/") continue
    const handle = match[1]?.toLowerCase()
    const member = members.find((m) => m.handle.toLowerCase() === handle)
    if (member) named.add(member)
  }
  return [...named]
}

export const mentionsEveryone = (text: string) =>
  /(?:^|[\s,，、。：:；;!！?？(（])@everyone(?![\p{L}\p{M}\p{N}_/-])/iu.test(text)

/** Who judges first: named members, then the rest rotated by message number so nobody always leads. */
export function groupOrder(members: readonly GroupMember[], text: string, seq: number): GroupMember[] {
  const named = groupMentions(members, text)
  const rest = members.filter((m) => !named.includes(m))
  const at = rest.length ? seq % rest.length : 0
  return [...named, ...rest.slice(at), ...rest.slice(0, at)]
}
