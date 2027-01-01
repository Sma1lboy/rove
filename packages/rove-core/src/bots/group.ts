import type { HeadlessAsk } from "../engine/headless/live.ts"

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
  readonly last?: string
  readonly lastBy?: string
  readonly lastPlain?: true
  readonly busy?: true
  readonly writing?: true
}

export const GROUP_WHY = ["asked", "expertise", "adds", "answer", "covered", "not-mine", "nothing-new"] as const
export type GroupWhy = (typeof GROUP_WHY)[number]

export type GroupFault = "auth" | "timeout" | "answer" | "engine" | "declined" | "quota"

export interface GroupReply {
  readonly id?: number
  readonly member: GroupMember
  readonly state: "pending" | "done" | "silent" | "unavailable" | "failed" | "interrupted" | "stopped"
  readonly stage?: "judge" | "queued" | "reply"
  readonly fault?: GroupFault
  readonly typing?: true
  readonly partial?: string
  readonly why?: GroupWhy
  readonly fit?: number
  readonly at?: number
  readonly board?: readonly string[]
  readonly offer?: GroupOffer
  readonly pages?: readonly GroupPage[]
  readonly text?: string
  readonly round?: number
  readonly ask?: HeadlessAsk
}

export interface GroupOffer {
  readonly items: readonly { readonly kind: BoardKind; readonly text: string; readonly url?: string }[]
  readonly closed?: "declined"
  readonly full?: true
}

export interface GroupTook {
  readonly state: "added" | "declined" | "unclear"
  readonly ref?: string
  readonly member?: GroupMember
  readonly board?: readonly string[]
  readonly left?: number
}

export const GROUP_TEXT_MARK = "\u0000rove-group-added:"
export const GROUP_ASK_MARK = "\u0000rove-group-ask:"
export const GROUP_PASS = "PASS"

export interface GroupFile {
  readonly name: string
  readonly path: string
  readonly kind: "text" | "image" | "pdf" | "file"
  readonly bytes: number
}

export interface GroupPage {
  readonly taskId: string
  readonly view: "browser" | "files" | "diff"
  readonly url?: string
  readonly path?: string
}

export interface GroupQuote {
  readonly ref: string
  readonly member?: GroupMember
  readonly excerpt: string
}

export interface GroupPost {
  readonly text: string
  readonly files?: readonly GroupFile[]
  readonly pages?: readonly GroupPage[]
  readonly quote?: GroupQuote
  readonly thread?: string
}

export interface GroupTurn extends GroupPost {
  readonly seq: number
  readonly at?: number
  readonly author?: GroupMember
  readonly call?: string
  readonly status?: "failed" | "stopped" | "silent"
  readonly fault?: GroupFault
  readonly replies: readonly GroupReply[]
  readonly open?: true
  readonly calls?: number
  readonly ended?: "quiet" | "fuse" | "stopped" | "interrupted"
  readonly rounds?: number
  readonly took?: GroupTook
}

export interface GroupQueued extends GroupPost {
  readonly id: string
  readonly members: readonly string[]
  readonly state?: "stale"
}

export const BOARD_ITEMS = 100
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

export type HandoffTarget =
  | { readonly kind: "issue"; readonly repo: string; readonly issue: number; readonly title: string }
  | { readonly kind: "session"; readonly task: string; readonly name: string }

export interface GroupHandoff {
  readonly id: string
  readonly from?: string
  readonly item?: string
  readonly to: HandoffTarget
  readonly at: number
}

export interface GroupBoard {
  readonly next: number
  readonly items: readonly BoardItem[]
  readonly sent?: readonly GroupHandoff[]
}

export interface GroupRun {
  readonly member: GroupMember
  readonly working: boolean
  readonly typing?: true
  readonly trigger?: number
  readonly ask?: HeadlessAsk
}

export interface GroupThread {
  readonly group: BotGroup
  readonly turn: GroupTurn | null
  readonly queue?: readonly GroupQueued[]
  readonly runs?: readonly GroupRun[]
}

export const GROUP_LIMIT = 6
export const GROUP_MESSAGE_LIMIT = 12000
export const GROUP_CALLS = 24
export const GROUP_TURN_MS = 30 * 60_000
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
  /^(?:谢谢|感谢|多谢|辛苦|再见|拜拜|晚安|先这样|就这样|那就这样|就这么办|那就这么办|这么办吧?|thanks|thank you|thx|cheers|bye|good ?night|see you|that'?s all)|(?:辛苦了|再见|拜拜|晚安)$/
const GREET = "(?:(?:hi|hello|hey|yo|morning|good (?:morning|afternoon|evening))\\b|嗨|哈喽|早上好|晚上好|下午好|早)"
const ALL = [
  new RegExp(
    `^(?:${GREET}[，,、\\s]*)?(?:大家|各位|诸位|你们|全体成员|全体)[，,、\\s]*(?:好|早|早上好|晚上好|下午好|在吗|在不在|怎么看|觉得|认为|看看|说说|聊聊|有什么|能|可以|帮|一起|都来|呢|$)`,
  ),
  /^(?:麻烦|请|拜托|劳烦)?(?:大家|各位|诸位|你们|每个人|每位|每人|所有人|全员)(?:都|各自|分别|每人|一起)?(?:来|再)?(?:说|讲|聊|回答|答|报|介绍|看|想|给|发|列|写)/,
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
  /谁(?:懂|会|知道|了解|熟|能|可以|有|来|用过|做过)/,
]

export function asksForReply(text: string): boolean {
  const plain = plainText(text).trim()
  if (!plain || wantsNoReply(text)) return false
  return ASKS.some((re) => re.test(plain))
}

const AT_ALL = ["everyone", "all", "所有人", "大家", "全体成员", "全体", "全员"]
const WORD = /[A-Za-z0-9_-]/

function nameAt(members: readonly GroupMember[], text: string, all = false): [GroupMember | null, number] | null {
  const lower = text.toLowerCase()
  const names: [string, GroupMember | null][] = [
    ...members.map((m): [string, GroupMember] => [m.handle, m]),
    ...members.map((m): [string, GroupMember] => [m.name, m]),
    ...(all ? AT_ALL.map((n): [string, null] => [n, null]) : []),
  ]
  let best: [GroupMember | null, number] | null = null
  for (const [name, member] of names) {
    const next = lower[name.length] ?? ""
    if (!lower.startsWith(name.toLowerCase()) || next === "/") continue
    if (WORD.test(name.at(-1) ?? "") && WORD.test(next)) continue
    if (!best || name.length > best[1]) best = [member, name.length]
  }
  return best
}

function atNames(members: readonly GroupMember[], raw: string): { named: GroupMember[]; all: boolean } {
  const text = plainText(raw)
  const named = new Set<GroupMember>()
  let all = false
  for (const match of text.matchAll(/[@＠]/g)) {
    if (/[A-Za-z0-9_.\/-]/.test(text[match.index - 1] ?? "")) continue
    const hit = nameAt(members, text.slice(match.index + 1), true)
    if (!hit) continue
    if (hit[0]) named.add(hit[0])
    else all = true
  }
  return { named: [...named], all }
}

export const groupMentions = (members: readonly GroupMember[], raw: string) => atNames(members, raw).named

export const groupNamed = (members: readonly GroupMember[], raw: string): GroupMember[] => {
  const text = plainText(raw)
  return members.filter((m) =>
    [m.name, m.handle].some((name) => {
      const word = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      return new RegExp(`(?<![A-Za-z0-9_@＠./\\\\-])${word}(?![A-Za-z0-9_-])`, "i").test(text)
    }),
  )
}

export const mentionsEveryone = (text: string) => atNames([], text).all

const CALL_CUE =
  /^\s*(?:[，,:：]|$|(?:你|您|帮|请|麻烦|来|能|可以|怎么|觉得|俩|can|could|please|what|how|why|do you|would|will|are you|any)(?![a-z]))/i
const AND = /^\s*(?:[、,，&]|和|跟|与|and\b)\s*/i

export function groupCalled(members: readonly GroupMember[], raw: string): GroupMember[] {
  let rest = plainText(raw).trim()
  const out: GroupMember[] = []
  for (;;) {
    const hit = nameAt(members, rest)
    if (!hit?.[0]) break
    if (!out.includes(hit[0])) out.push(hit[0])
    rest = rest.slice(hit[1])
    const more = AND.exec(rest)
    if (!more || !nameAt(members, rest.slice(more[0].length))) break
    rest = rest.slice(more[0].length)
  }
  return out.length && CALL_CUE.test(rest) ? out : []
}

const closesOnly = (text: string) =>
  plainText(text)
    .split(/[，,。.!！~～\s]+/)
    .filter(Boolean)
    .every((part) => ACK.test(part) || CLOSING.test(part))

export const quietPost = (text: string) => wantsNoReply(text) || closesOnly(text)

const HALT =
  /^(?:(?:等等|等一下|等下|停一下|停下|停|先停|打住|别说了|不用说了|不对|算了|stop|wait|hold on|never ?mind)(?=$|[\s，,。.!！~～])|先别)/i

export const interrupts = (text: string) => HALT.test(plainText(text).trim())

const BOARD_ASK =
  /白板|看板|记下|记一下|记录一下|记到|记在|记上|待办|\bboard\b|\bto-?dos?\b|(?:write|note|jot) (?:it|this|that|these|those) down|keep track/i

const BOARD_NOT =
  /(?:不|别|甭|勿|\b(?:don'?t|do not|not|never|no need)\b)[^，,。.!！?？\n]{0,24}(?:记|写|放|加|贴|白板|看板|待办|board|note|add|write|track|to-?do)/i
const withholds = (text: string) => BOARD_NOT.test(plainText(text))

export const wantsBoard = (text: string) => {
  const plain = plainText(text)
  return BOARD_ASK.test(plain) && !BOARD_NOT.test(plain) && !QUESTION.test(plain.trim())
}

const TAIL = "(?:[\\s，,]*(?:吧|呗|啊|呀|了|谢谢|thanks|please))*[\\s.!。！~～]*$"
const YES = new RegExp(
  `^(?:好(?:的|呀|啊)?|行|可以|嗯+|对|是的?|要|没问题|就这(?:样|么办?)|(?:都|全部?)?(?:放|加|记|写)(?:上去?|进去|下来?)?|ok(?:ay)?|yes|yep|yeah|sure|do it|go ahead|please do|sounds good|lgtm|add (?:them|it|all|those)|put (?:them|it|those) (?:up|on|there))${TAIL}`,
  "i",
)
const NO = new RegExp(
  `^(?:(?:先)?(?:不|别)(?:用|要|必|行|放|加|记|写)?|算了|没必要|no|nope|nah|don'?t|not now|not yet|skip(?: it)?|no thanks?|leave it)${TAIL}`,
  "i",
)

export const declines = (text: string) => NO.test(plainText(text).trim()) || withholds(text)
export const acks = (text: string) => ACK.test(plainText(text).trim())
const AGREE = /^(?:好的?|行|嗯+|ok(?:ay)?)[\s.!。！~～]*$/i
export const agrees = (text: string) => AGREE.test(plainText(text).trim())
export const assents = (text: string) => !declines(text) && !acks(text) && YES.test(plainText(text).trim())

export function groupOwed(members: readonly GroupMember[], post: GroupPost): readonly GroupMember[] {
  if (mentionsEveryone(post.text)) return members
  if (!wantsNoReply(post.text) && addressesEveryone(post.text)) return members
  const named = groupMentions(members, post.text)
  if (named.length) return named
  if (quietPost(post.text)) return []
  const called = groupCalled(members, post.text)
  if (called.length) return called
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

export const foldText = (text: string) => text.normalize("NFKC").toLowerCase()
export const searchTerms = (query: string): string[] =>
  [...new Set(foldText(query).split(/\s+/).filter(Boolean))].slice(0, 6)

export interface GroupHit {
  readonly ref: string
  readonly seq: number
  readonly at?: number
  readonly member?: GroupMember
  readonly thread?: string
  readonly text: string
  readonly count: number
}

export interface GroupFound {
  readonly hits: GroupHit[]
  readonly next?: number
  readonly reached: number
  readonly reachedAt?: number
  readonly unread?: number
}

export interface GroupAround {
  readonly thread?: string
  readonly turns: GroupTurn[]
  readonly older: boolean
  readonly newer: boolean
}
