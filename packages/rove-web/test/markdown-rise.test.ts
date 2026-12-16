import { expect, test } from "bun:test"
import { risePieces } from "../src/transcript/markdown-view.tsx"

test("a streamed reply never lets CJK punctuation wrap away from the character it belongs to", () => {
  const text = "一直在用旧地址撑着。万一 cloudflared 重启，就会「彻底」连不上(Cloudflare 隧道)访问的“解析”…"
  const pieces = risePieces(text)
  expect(pieces.join("")).toBe(text)
  expect(pieces).toContain("着。")
  expect(pieces).toContain("启，")
  expect(pieces).toContain("「彻")
  expect(pieces).toContain("底」")
  expect(pieces).toContain("道)")
  expect(pieces).toContain("“解")
  expect(pieces).toContain("析”…")
  expect(pieces).toContain("cloudflared")
})
