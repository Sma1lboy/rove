import { detectLanguage } from "@sma1lboy/rove-daemon/prompts/observed-language.ts"
import { describe, expect, test } from "vitest"

describe("detectLanguage", () => {
  test("Chinese prose stays Chinese through identifiers, paths and flags", () => {
    expect(detectLanguage("修一下 auth.login 的 bug，跑 bun run test:fast 验证")).toBe("zh")
    expect(detectLanguage("帮我看下这段:\n```\nconst x = doSomething(withAVeryLongName)\n```\n哪里错了")).toBe("zh")
  })

  test("English prose quoting a CJK term is still English", () => {
    expect(detectLanguage("The variable 名前 is misnamed")).toBe("en")
  })

  test("kana lands on the non-English side", () => {
    expect(detectLanguage("ログインモジュールをリファクタして")).toBe("zh")
  })

  test("text with no letters at all carries no opinion", () => {
    expect(detectLanguage("")).toBeNull()
    expect(detectLanguage("   \n\t ")).toBeNull()
    expect(detectLanguage("12345 —— 6789 ...")).toBeNull()
  })

  test("a bare path is English, not no-opinion", () => {
    expect(detectLanguage("/path/to/x.ts --flag")).toBe("en")
  })
})
