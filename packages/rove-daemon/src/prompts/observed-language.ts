export type ObservedLanguage = "en" | "zh"

const CJK = /[぀-ヿ㐀-䶿一-鿿豈-﫿]/u
const ALPHA = /[a-zA-ZÀ-ɏͰ-ϿЀ-ӿ]/u

export function detectLanguage(text: string): ObservedLanguage | null {
  let cjk = 0
  let alpha = 0
  for (const ch of text) {
    if (CJK.test(ch)) cjk += 1
    else if (ALPHA.test(ch)) alpha += 1
  }
  if (cjk === 0 && alpha === 0) return null
  return cjk * 10 > alpha ? "zh" : "en"
}
