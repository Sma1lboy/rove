const FLAG = 0x1f3f4
const TAG_END = 0xe007f
const ZWNJ = 0x200c
const ZWJ = 0x200d

const isTag = (cp: number): boolean => cp >= 0xe0000 && cp <= 0xe007f
const isVariationSelector = (cp: number): boolean => (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef)
const isSkinTone = (cp: number): boolean => cp >= 0x1f3fb && cp <= 0x1f3ff

function isAlwaysHidden(cp: number): boolean {
  return (
    cp === 0x200b ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2064) ||
    (cp >= 0x2066 && cp <= 0x2069) ||
    cp === 0xfeff ||
    cp === 0x180e
  )
}

const PICTOGRAPHIC = /\p{Extended_Pictographic}/u
const LETTER = /[\p{L}\p{M}]/u
const isPictographic = (cp: number | undefined): boolean =>
  cp !== undefined && PICTOGRAPHIC.test(String.fromCodePoint(cp))
const isLetter = (cp: number | undefined): boolean => cp !== undefined && LETTER.test(String.fromCodePoint(cp))

function joinsEmoji(cps: readonly number[], i: number): boolean {
  let before = i - 1
  while (before >= 0 && (isVariationSelector(cps[before] ?? 0) || isSkinTone(cps[before] ?? 0))) before--
  return isPictographic(cps[before]) && isPictographic(cps[i + 1])
}

function flagTagRunEnd(cps: readonly number[], i: number): number {
  let j = i
  while (j < cps.length && isTag(cps[j] ?? 0) && cps[j] !== TAG_END) j++
  return cps[j] === TAG_END && j > i ? j : -1
}

export interface HiddenCharsResult {
  readonly text: string
  readonly removed: number
}

export function stripHiddenChars(input: string): HiddenCharsResult {
  const cps = Array.from(input, (ch) => ch.codePointAt(0) ?? 0)
  const out: number[] = []
  let removed = 0
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i] ?? 0
    if (isTag(cp)) {
      const end = cps[i - 1] === FLAG ? flagTagRunEnd(cps, i) : -1
      if (end >= 0) {
        out.push(...cps.slice(i, end + 1))
        i = end
      } else removed++
      continue
    }
    const keep = isVariationSelector(cp)
      ? i > 0 && !isVariationSelector(cps[i - 1] ?? 0) && !isAlwaysHidden(cps[i - 1] ?? 0)
      : cp === ZWJ
        ? joinsEmoji(cps, i) || (isLetter(cps[i - 1]) && isLetter(cps[i + 1]))
        : cp === ZWNJ
          ? isLetter(cps[i - 1]) && isLetter(cps[i + 1])
          : !isAlwaysHidden(cp)
    if (keep) out.push(cp)
    else removed++
  }
  return removed === 0
    ? { text: input, removed: 0 }
    : { text: out.map((cp) => String.fromCodePoint(cp)).join(""), removed }
}
