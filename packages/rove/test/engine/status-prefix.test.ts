import { stripEngineStatusPrefix } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { describe, expect, it } from "vitest"

describe("stripEngineStatusPrefix", () => {
  it("strips claude's resting and animated prefixes", () => {
    expect(stripEngineStatusPrefix("✳ 运行本地Codex处理图片", "claude")).toBe("运行本地Codex处理图片")
    expect(stripEngineStatusPrefix("⠂ fixing the watcher", "claude")).toBe("fixing the watcher")
    expect(stripEngineStatusPrefix("⠐ fixing the watcher", "claude")).toBe("fixing the watcher")
    expect(stripEngineStatusPrefix("◐ 准备golden test集", "claude")).toBe("准备golden test集")
    expect(stripEngineStatusPrefix("◑ fixing the watcher", "claude")).toBe("fixing the watcher")
  })

  it("does not strip one engine's glyphs from another's title", () => {
    expect(stripEngineStatusPrefix("✳ literal", "codex")).toBe("✳ literal")
  })

  it("strips without a vendor too — an unanswered probe must not leak the prefix", () => {
    expect(stripEngineStatusPrefix("✳ 运行本地Codex处理图片", null)).toBe("运行本地Codex处理图片")
    expect(stripEngineStatusPrefix("✳ whatever", undefined)).toBe("whatever")
    expect(stripEngineStatusPrefix("vim", undefined)).toBe("vim")
    expect(stripEngineStatusPrefix("✳", undefined)).toBe("✳")
  })

  it("falls back to every built-in's glyphs for a vendor that declares none", () => {
    expect(stripEngineStatusPrefix("⠂ 多Agent协作技巧分享", "claudecpa" as never)).toBe("多Agent协作技巧分享")
    expect(stripEngineStatusPrefix("✳ whatever", "copilot")).toBe("whatever")
    expect(stripEngineStatusPrefix("⠂", "claudecpa" as never)).toBe("⠂")
  })

  it("only strips at the START — a glyph inside the name survives", () => {
    expect(stripEngineStatusPrefix("build ✳ step", "claude")).toBe("build ✳ step")
  })

  it("drops the Nerd Font icons a title leads with, which draw as a box without that font", () => {
    expect(stripEngineStatusPrefix("π > \u{F00F0} NEXT: Fix the label", "omp")).toBe("NEXT: Fix the label")
    expect(stripEngineStatusPrefix("π ⠋ \u{F062F}\uE0A0 修复标题", "omp")).toBe("修复标题")
    expect(stripEngineStatusPrefix("\u{F00F0} Fix the label", "claude")).toBe("Fix the label")
    expect(stripEngineStatusPrefix("\u{F00F0}", "omp")).toBe("\u{F00F0}")
    expect(stripEngineStatusPrefix("🚀 ship \u{F00F0} it", "omp")).toBe("🚀 ship \u{F00F0} it")
  })
})
