export const ENCODINGS = [
  "utf-8",
  "gb18030",
  "big5",
  "shift_jis",
  "euc-kr",
  "windows-1252",
  "utf-16le",
  "utf-16be",
] as const
export type Encoding = (typeof ENCODINGS)[number]

export const ENCODING_NAMES: Readonly<Record<Encoding, string>> = {
  "utf-8": "UTF-8",
  gb18030: "GBK / GB18030",
  big5: "Big5",
  shift_jis: "Shift JIS",
  "euc-kr": "EUC-KR",
  "windows-1252": "Windows-1252",
  "utf-16le": "UTF-16 LE",
  "utf-16be": "UTF-16 BE",
}

const SAMPLE_BYTES = 256 * 1024

function fits(bytes: Uint8Array, encoding: Encoding): boolean {
  try {
    new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: true })
    return true
  } catch {
    return false
  }
}

function pairedShare(bytes: Uint8Array): number {
  let high = 0
  let paired = 0
  for (let i = 0; i < Math.min(bytes.length, SAMPLE_BYTES); i++) {
    if ((bytes[i] as number) < 0x80) continue
    let run = 1
    while ((bytes[i + run] ?? 0) >= 0x80) run++
    high += run
    if (run > 1) paired += run
    i += run - 1
  }
  return high === 0 ? 1 : paired / high
}

export function guessEncoding(bytes: Uint8Array): Encoding {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le"
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be"
  if (fits(bytes, "utf-8")) return "utf-8"
  return pairedShare(bytes) > 0.6 && fits(bytes, "gb18030") ? "gb18030" : "windows-1252"
}

export function decodeBytes(
  bytes: Uint8Array,
  asked: Encoding | "auto" = "auto",
): { readonly text: string; readonly encoding: Encoding } {
  const encoding = asked === "auto" ? guessEncoding(bytes) : asked
  return { text: new TextDecoder(encoding).decode(bytes), encoding }
}
