import type { TileKind, WindIndex } from "./mahjong-rules.ts"

const ZH_NUM = ["一", "二", "三", "四", "五", "六", "七", "八", "九"] as const
const ZH_WINDS = ["东", "南", "西", "北"] as const
const EN_WINDS_SHORT = ["E", "S", "W", "N"] as const
const EN_WINDS_FULL = ["East", "South", "West", "North"] as const
const ZH_DRAGONS = ["中", "发", "白"] as const
const EN_DRAGONS = ["Red Dragon", "Green Dragon", "White Dragon"] as const

const WORDS = {
  zh: {
    tab: "麻将",
    you: "你",
    dealerMark: "庄",
    wall: "余牌",
    handLabel: (n: number) => `第 ${n} 局`,
    newHand: "新局",
    nextHand: "下一局",
    wins: (n: number) => `胜 ${n}`,
    yourTurn: "轮到你 · 点牌选中，再点打出",
    confirmHint: (tile: string) => `已选 ${tile} · 再点一次打出`,
    discardBtn: (tile: string) => `打出 ${tile}`,
    thinking: (who: string) => `${who} 思考中…`,
    claimPrompt: (who: string, tile: string) => `${who} 打出 ${tile}`,
    selfWinBtn: "自摸胡牌",
    winBtn: "胡",
    pongBtn: "碰",
    chowBtn: (seq: string) => `吃 ${seq}`,
    passBtn: "过",
    selfWinBanner: (who: string, tile: string) => `${who} 自摸胡牌 (${tile})`,
    discardWinBanner: (who: string, from: string, tile: string) => `${who} 胡了 ${from} 的 ${tile}`,
    drawBanner: "流局 · 牌墙已摸完",
    lastPong: (who: string, tile: string) => `${who} 碰了 ${tile}`,
    lastChow: (who: string, tile: string) => `${who} 吃了 ${tile}`,
    lastDiscard: (who: string, tile: string) => `${who} 打出 ${tile}`,
    meldsLabel: "副露",
    rulesLine: "136 张 · 吃碰胡 · 四组一将",
    livePrefix: "会话动态",
    windShort: ZH_WINDS,
    windFull: ["东风位", "南风位", "西风位", "北风位"] as const,
  },
  en: {
    tab: "Mahjong",
    you: "You",
    dealerMark: "D",
    wall: "Wall",
    handLabel: (n: number) => `Hand ${n}`,
    newHand: "New hand",
    nextHand: "Next hand",
    wins: (n: number) => `${n} ${n === 1 ? "win" : "wins"}`,
    yourTurn: "Your turn · click a tile to select, again to discard",
    confirmHint: (tile: string) => `Selected ${tile} · click again to discard`,
    discardBtn: (tile: string) => `Discard ${tile}`,
    thinking: (who: string) => `${who} thinking…`,
    claimPrompt: (who: string, tile: string) => `${who} discarded ${tile}`,
    selfWinBtn: "Win (Self-draw)",
    winBtn: "Win",
    pongBtn: "Pong",
    chowBtn: (seq: string) => `Chow ${seq}`,
    passBtn: "Pass",
    selfWinBanner: (who: string, tile: string) => `${who} wins by self-draw (${tile})`,
    discardWinBanner: (who: string, from: string, tile: string) => `${who} wins on ${from}'s ${tile}`,
    drawBanner: "Drawn hand · wall empty",
    lastPong: (who: string, tile: string) => `${who} called Pong on ${tile}`,
    lastChow: (who: string, tile: string) => `${who} called Chow on ${tile}`,
    lastDiscard: (who: string, tile: string) => `${who} discarded ${tile}`,
    meldsLabel: "Melds",
    rulesLine: "136 tiles · Chow / Pong / Win · 4 sets + pair",
    livePrefix: "Live",
    windShort: EN_WINDS_SHORT,
    windFull: EN_WINDS_FULL,
  },
} as const

export type Words = (typeof WORDS)["en"] | (typeof WORDS)["zh"]

export const words = (locale: string | undefined): Words => (locale === "zh" ? WORDS.zh : WORDS.en)

export function tileName(kind: TileKind, locale: string | undefined): string {
  const zh = locale === "zh"
  if (kind < 9) return zh ? `${ZH_NUM[kind]}万` : `${kind + 1} Wan`
  if (kind < 18) return zh ? `${ZH_NUM[kind - 9]}筒` : `${kind - 8} Dot`
  if (kind < 27) return zh ? `${ZH_NUM[kind - 18]}条` : `${kind - 17} Bam`
  if (kind < 31) return zh ? `${ZH_WINDS[kind - 27]}风` : `${EN_WINDS_FULL[kind - 27]}`
  return zh ? `${ZH_DRAGONS[kind - 31]}` : `${EN_DRAGONS[kind - 31]}`
}

export function chowLabel(kinds: readonly [TileKind, TileKind, TileKind], locale: string | undefined): string {
  const nums = kinds.map((k) => (k % 9) + 1)
  if (locale === "zh") {
    const suit = kinds[0] < 9 ? "万" : kinds[0] < 18 ? "筒" : "条"
    return `${nums.map((n) => ZH_NUM[n - 1]).join("")}${suit}`
  }
  const suit = kinds[0] < 9 ? "W" : kinds[0] < 18 ? "D" : "B"
  return `${nums.join("-")}${suit}`
}

export function seatTitle(
  wind: WindIndex,
  isHuman: boolean,
  engineName: string | undefined,
  locale: string | undefined,
): string {
  const w = words(locale)
  if (isHuman) return `${w.windShort[wind]} · ${w.you}`
  if (engineName) return `${w.windShort[wind]} · ${engineName}`
  return w.windFull[wind]
}
