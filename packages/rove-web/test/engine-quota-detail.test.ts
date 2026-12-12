import { expect, test } from "bun:test"
import { engineQuotaDetail } from "../src/engine-quota-detail.ts"
import { t } from "../src/i18n/index.ts"

const now = Date.UTC(2026, 11, 12, 17)
const row = {
  vendor: "codex",
  name: "Codex",
  capturedAt: now,
  windows: [
    { kind: "primary", label: "5h", percent: 25, resetsAt: now + 60_000 },
    { kind: "secondary", label: "7d", percent: 91, resetsAt: now + 120_000 },
  ],
}

test("the bot switcher shows the tightest live window for that engine only", () => {
  expect(engineQuotaDetail([row], "claude", now, "used")).toBeUndefined()
  expect(engineQuotaDetail([row], "codex", now, "used")).toContain(`7d · ${t("usage.engineUsed", { percent: "91%" })}`)
  expect(engineQuotaDetail([row], "codex", now, "left")).toContain("9%")
  expect(engineQuotaDetail([row], "codex", now + 120_000, "left")).toBe(t("usage.stale"))
})

test("failed account reads never expose account names, errors or old numbers", () => {
  const accounts = [
    {
      id: "account",
      label: "private",
      source: "direct" as const,
      error: "secret",
      windows: row.windows,
      capturedAt: now,
    },
  ]
  expect(engineQuotaDetail([{ ...row, accounts }], "codex", now, "used")).toBe(t("usage.readFailed"))
})
