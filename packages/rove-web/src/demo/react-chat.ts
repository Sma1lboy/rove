import type { Locale } from "../i18n/index.ts"
import type { RawMessage, ReadReply, TranscriptUpdateEvent } from "../transcript/transcript-data.ts"

export const REACT_CHAT = "B-MOMO"
export const REACT_CASES = ["ok", "joke", "news", "ask", "pair"] as const
export type ReactCase = (typeof REACT_CASES)[number]

type Step = readonly [afterMs: number, role: "user" | "assistant", text: string]
type Push = (data: TranscriptUpdateEvent) => void

const READS = 1100
const WRITES = 900

const SCRIPT: Record<Locale, Record<ReactCase, readonly Step[]>> = {
  zh: {
    ok: [
      [0, "user", "以后回我都先说结论,别铺垫。"],
      [READS, "assistant", "[react 👌]"],
    ],
    joke: [
      [0, "user", "哈哈哈我刚发现我们有个测试叫 test_final_final_v2_really"],
      [READS, "assistant", "[react 😂]"],
      [WRITES, "assistant", "这名字一看就是改到怀疑人生之后起的。"],
    ],
    news: [
      [0, "user", "上线了!首日 500 个注册"],
      [READS, "assistant", "[react 🎉]"],
    ],
    ask: [
      [0, "user", "周五下午三点和周六上午,哪个发版更稳?"],
      [READS + WRITES, "assistant", "周六上午。周五下午出了问题,回滚的人已经下班了。"],
    ],
    pair: [
      [0, "user", "对了,昨天那个建议很好用,谢谢"],
      [700, "user", "把 notes.txt 的第一行读给我"],
      [READS, "assistant", '[react ❤️ "昨天那个建议"]'],
      [WRITES, "assistant", "第一行是:周四前把发版清单发给 Jo。"],
    ],
  },
  en: {
    ok: [
      [0, "user", "From now on, lead with the conclusion."],
      [READS, "assistant", "[react 👌]"],
    ],
    joke: [
      [0, "user", "Ha, I just found a test called test_final_final_v2_really"],
      [READS, "assistant", "[react 😂]"],
      [WRITES, "assistant", "That name was written at 2 a.m. by someone who had given up."],
    ],
    news: [
      [0, "user", "We shipped! 500 sign-ups on day one"],
      [READS, "assistant", "[react 🎉]"],
    ],
    ask: [
      [0, "user", "Friday 3 pm or Saturday morning: which is safer for the release?"],
      [
        READS + WRITES,
        "assistant",
        "Saturday morning. On Friday afternoon the people who can roll back have gone home.",
      ],
    ],
    pair: [
      [0, "user", "By the way, yesterday's suggestion worked well, thanks"],
      [700, "user", "Read me the first line of notes.txt"],
      [READS, "assistant", '[react ❤️ "yesterday\'s suggestion"]'],
      [WRITES, "assistant", "The first line is: send Jo the release checklist by Thursday."],
    ],
  },
}

const played: RawMessage[] = []
let push: Push = () => {}

export function reactChatWire(to: Push): void {
  push = to
}

function add(role: string, text: string): TranscriptUpdateEvent {
  const firstIndex = played.length
  const said = { role, blocks: [{ type: "text", text }], index: firstIndex, timestamp: new Date().toISOString() }
  played.push(said)
  return {
    taskId: REACT_CHAT,
    tab: "tab-1",
    source: "history",
    history: { messages: [said], firstIndex },
    cursor: `new:${played.length}`,
  }
}

export const reactChatRead = (): ReadReply => ({
  source: "history",
  history: { messages: [...played], firstIndex: 0 },
  cursor: `new:${played.length}`,
  olderCursor: null,
})

function run(steps: readonly Step[]): void {
  let wait = 0
  for (const [after, role, text] of steps) {
    wait += after
    setTimeout(() => push(add(role, text)), wait)
  }
}

export const reactChatPlay = (which: ReactCase, lang: Locale): void => run(SCRIPT[lang][which])

const FEELS: readonly (readonly [RegExp, string])[] = [
  [/[?？]\s*$/, ""],
  [/哈哈|笑死|lol|haha/i, "😂"],
  [/上线|过了|成了|搞定|shipped|merged|passed/i, "🎉"],
  [/谢|辛苦|thank/i, "❤️"],
  [/挂了|加班|坏了|failed|broke/i, "😢"],
]

export function reactChatHeard(prompt: string): void {
  const emoji = FEELS.find(([said]) => said.test(prompt))?.[1] ?? "👌"
  run([[0, "user", prompt], emoji ? [READS, "assistant", `[react ${emoji}]`] : [READS + WRITES, "assistant", "…"]])
}
