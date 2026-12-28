import { mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { BatchStep, BrowserActionKind } from "./browser-protocol"

export const BROWSER_KEY_CODES: Readonly<Record<string, { key: string; code: string; vk: number; text?: string }>> = {
  Enter: { key: "Enter", code: "Enter", vk: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", vk: 9 },
  Escape: { key: "Escape", code: "Escape", vk: 27 },
  Backspace: { key: "Backspace", code: "Backspace", vk: 8 },
  Delete: { key: "Delete", code: "Delete", vk: 46 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", vk: 38 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", vk: 40 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", vk: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", vk: 39 },
  Space: { key: " ", code: "Space", vk: 32, text: " " },
}

const MUTATING_BATCH_ACTIONS: ReadonlySet<BatchStep["action"]> = new Set([
  "nav",
  "click",
  "fill",
  "type",
  "press",
  "select",
  "check",
  "upload",
  "hover",
  "focus",
  "scroll",
  "eval",
])

export function isMutatingBatchStep(step: BatchStep): boolean {
  return MUTATING_BATCH_ACTIONS.has(step.action)
}

export function summarizeExpr(expr: string): string {
  return expr.replace(/\s+/g, " ").trim().slice(0, 60)
}

export function batchStepActionKind(step: BatchStep): BrowserActionKind | null {
  return step.action === "wait" ? null : step.action
}

export function batchStepDetail(step: BatchStep): string {
  switch (step.action) {
    case "nav":
      return step.url
    case "click":
    case "hover":
    case "focus":
    case "check":
    case "upload":
    case "select":
    case "fill":
    case "type":
      return step.ref ?? step.selector ?? step.action
    case "press":
      return step.key
    case "scroll":
      return step.ref ?? step.selector ?? `${step.x ?? 0},${step.y ?? 400}`
    case "eval":
      return summarizeExpr(step.expr)
    case "snap":
      return step.root ?? (step.interactive ? "interactive" : "page")
    case "screenshot":
      return step.out ?? "viewport"
    case "wait":
      return step.selector ?? step.text ?? `${step.ms ?? 250}ms`
  }
}

export function normalizeComparableUrl(raw: string | undefined): string | null {
  if (!raw) return null
  try {
    return new URL(raw).href
  } catch {
    return null
  }
}

export function pngDimensions(png: Buffer): { width: number; height: number } {
  if (png.length >= 24 && png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47) {
    return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
  }
  return { width: 0, height: 0 }
}

export function writeScreenshotPng(
  png: Buffer,
  tabId: string,
  out?: string,
): { path: string; width: number; height: number } {
  const path = out ?? join(tmpdir(), `rove-browser-${tabId}-${Date.now()}.png`)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, png)
  return { path, ...pngDimensions(png) }
}

export function ownerHumanError(tabId: string): Error {
  return new Error(
    `OWNER_HUMAN: human currently has control of tab "${tabId}" — ask the user to hand it back or pass --force`,
  )
}
