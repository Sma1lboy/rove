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
  readonly id?: number
  readonly member: GroupMember
  readonly state: "pending" | "done" | "silent" | "unavailable" | "failed" | "interrupted" | "stopped"
  readonly stage?: "judge" | "queued" | "reply"
  readonly typing?: true
  readonly why?: GroupWhy
  readonly fit?: number
  readonly at?: number
  readonly board?: readonly string[]
  readonly text?: string
  readonly round?: number
}

export const GROUP_TYPING_MARK = "\u0000rove-group-typing\n"

export interface GroupFile {
  readonly name: string
  readonly path: string
  readonly kind: "text" | "image" | "pdf" | "file"
  readonly bytes: number
}

export interface GroupQuote {
  readonly ref: string
  readonly member?: GroupMember
  readonly excerpt: string
}

export interface GroupPost {
  readonly text: string
  readonly files?: readonly GroupFile[]
  readonly quote?: GroupQuote
  readonly thread?: string
}

export interface GroupTurn extends GroupPost {
  readonly seq: number
  readonly at?: number
  readonly replies: readonly GroupReply[]
  readonly open?: true
  readonly calls?: number
  readonly ended?: "quiet" | "fuse" | "stopped" | "interrupted"
  readonly rounds?: number
}

export interface GroupQueued extends GroupPost {
  readonly id: string
  readonly members: readonly string[]
  readonly state?: "stale"
}

export const BOARD_KINDS = ["point", "todo", "decision", "link"] as const
export type BoardKind = (typeof BOARD_KINDS)[number]
export type BoardAuthor = { readonly kind: "owner" } | { readonly kind: "bot"; readonly member: GroupMember }

export interface BoardItem {
  readonly id: string
  readonly kind: BoardKind
  readonly text: string
  readonly url?: string
  readonly by: BoardAuthor
  readonly at: number
  readonly from?: string
  readonly done?: { readonly by: BoardAuthor; readonly at: number }
}

export interface GroupBoard {
  readonly next: number
  readonly items: readonly BoardItem[]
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
export const GROUP_QUOTE = 200

export const replyRef = (turn: GroupTurn, index: number) => `${turn.seq}.${turn.replies[index]?.id ?? index + 1}`

export function messageAt(turn: GroupTurn, n: number): GroupReply | undefined {
  return turn.replies.some((r) => r.id !== undefined) ? turn.replies.find((r) => r.id === n) : turn.replies[n - 1]
}

export const excerpt = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > GROUP_QUOTE ? `${flat.slice(0, GROUP_QUOTE)}…` : flat
}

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

const CODE = /```[\s\S]*?(?:```|$)|`[^`\n]*`/g
const LINK = /\b(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi
const QUOTED = /^\s*>.*$|[「『“"][^」』”"\n]*[」』”"]/gm

export const plainText = (text: string) => text.replace(CODE, " ").replace(LINK, " ").replace(QUOTED, " ")

const sentences = (text: string) =>
  plainText(text)
    .split(/[。！？!?\n]+|\.(?:\s|$)/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

const CLOSING =
  /^(?:谢谢|感谢|多谢|辛苦|再见|拜拜|晚安|先这样|就这样|thanks|thank you|thx|cheers|bye|good ?night|see you|that'?s all)|(?:辛苦了|再见|拜拜|晚安)$/
const GREET = "(?:(?:hi|hello|hey|yo|morning|good (?:morning|afternoon|evening))\\b|嗨|哈喽|早上好|晚上好|下午好|早)"
const ALL = [
  new RegExp(
    `^(?:${GREET}[，,、\\s]*)?(?:大家|各位|诸位|你们|全体成员|全体)[，,、\\s]*(?:好|早|早上好|晚上好|下午好|在吗|在不在|怎么看|觉得|认为|看看|说说|聊聊|有什么|有没有|谁|能|可以|帮|一起|都来|呢|$)`,
  ),
  /^(?:大家|各位|诸位|你们|全体成员|全体)\s*[，,：:、]/,
  /^(?:all|everyone|everybody|folks|team|y'?all|guys)\s*[,:，]/,
  /^(?:all|everyone|everybody|folks|team|y'?all|guys)\s*[?？!！.]*$/i,
  /(?:^|[，,、\s])(?:大家|各位|你们)(?:觉得|怎么看|认为)?(?:呢|吗)?$/,
  /(?:大家|各位|你们)(?:觉得|怎么看|认为|意下)(?:呢|吗|如何|怎么样)?$/,
  new RegExp(`^${GREET}\\s*,?\\s*(?:everyone|everybody|all|y'?all|folks|team|guys|people)\\b`),
  /\b(?:what do|do|does|did|can|could|would|how do|anyone of) (?:you all|y'?all|all of you|everyone|everybody)\b/,
  /^(?:(?:こんにちは|おはよう(?:ございます)?|こんばんは)[、,\s]*)?(?:皆さん|みなさん|皆様|みんな)(?:、|,|は|こんにちは|おはよう|どう思|$)/,
  /^(?:hola|buenos días|bonjour|salut|hallo|ciao)[,\s]+(?:a )?(?:todos|à tous|tous|tout le monde|zusammen|alle|leute|a tutti|tutti)\b/,
]

const CALL_ASK = /^(?:everyone|everybody|y'?all|folks|guys)\b[^?？.。!！\n]*[?？]/i

export const addressesEveryone = (text: string) =>
  CALL_ASK.test(plainText(text).trim()) || sentences(text).some((s) => !CLOSING.test(s) && ALL.some((re) => re.test(s)))

const ACK =
  /^(?:好的?|嗯+|行|收到|了解|知道了|明白了?|ok(?:ay)?|k|got it|noted|thanks?|thank you|thx|👍|🙏|👌)[\s.!。！~～]*$/i
const SKIP =
  /不用回(?:复|应|答|我|了|(?=$|[\s，,。.!！~～]))|无需回复|不必回复|别回复|no need to (?:reply|answer|respond)|don'?t (?:reply|answer)/i
const QUESTION = /(?:[?？]|吗|呢|么)[\s。.]*$/

export function wantsNoReply(text: string): boolean {
  const plain = plainText(text).trim()
  return ACK.test(plain) || (SKIP.test(plain) && !QUESTION.test(plain))
}
const ASKS = [
  /[?？]\s*$/,
  /(?:吗|呢|么)[\s。.]*$/,
  /^(?:你好|您好|嗨|哈喽|早上好|晚上好|下午好|在吗|有人在吗|有人吗)|^(?:hi|hello|hey|anyone (?:here|there|around)|is anyone)\b/i,
  /^(?:how|what|why|who|where|when|which|can|could|would|should|please|help)\b/i,
  /^(?:谁|什么|怎么|为什么|哪|是否|请)/,
  /(?:能不能|可不可以|能否|帮我|帮忙|麻烦你|请你)/,
]

export function asksForReply(text: string): boolean {
  const plain = plainText(text).trim()
  if (!plain || wantsNoReply(text)) return false
  return ASKS.some((re) => re.test(plain))
}

export function groupMentions(members: readonly GroupMember[], raw: string): GroupMember[] {
  const named = new Set<GroupMember>()
  const text = plainText(raw)
  for (const match of text.matchAll(/(?:^|[\s,，、。：:；;!！?？(（])@([\p{L}\p{M}\p{N}_-]+)/gu)) {
    if (text[match.index + match[0].length] === "/") continue
    const handle = match[1]?.toLowerCase()
    const member = members.find((m) => m.handle.toLowerCase() === handle)
    if (member) named.add(member)
  }
  return [...named]
}

export const mentionsEveryone = (text: string) =>
  /(?:^|[\s,，、。：:；;!！?？(（])@everyone(?![\p{L}\p{M}\p{N}_/-])/iu.test(plainText(text))

const closesOnly = (text: string) =>
  plainText(text)
    .split(/[，,。.!！~～\s]+/)
    .filter(Boolean)
    .every((part) => ACK.test(part) || CLOSING.test(part))

export function groupOwed(members: readonly GroupMember[], post: GroupPost): readonly GroupMember[] {
  if (mentionsEveryone(post.text)) return members
  if (!wantsNoReply(post.text) && addressesEveryone(post.text)) return members
  const named = groupMentions(members, post.text)
  if (named.length) return named
  if (wantsNoReply(post.text) || closesOnly(post.text)) return []
  const quoted = post.quote?.member && members.find((m) => m.taskId === post.quote?.member?.taskId)
  return quoted ? [quoted] : []
}

export function groupOrder(members: readonly GroupMember[], post: GroupPost, seq: number): GroupMember[] {
  const owed = groupOwed(members, post)
  const named = owed.length === members.length ? [] : owed
  const rest = members.filter((m) => !named.includes(m))
  const at = rest.length ? seq % rest.length : 0
  return [...named, ...rest.slice(at), ...rest.slice(0, at)]
}
