/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { TextAttributes } from "@opentui/core"
import { type ReactNode, useEffect } from "react"
import { IssueDetailDialog } from "../../src/bundled-mods/kanban/issue-detail-dialog"
import { AutomationComposer } from "../../src/tui-react/component/automation-composer-dialog"
import { GateDecisionDialogView } from "../../src/tui-react/component/gate-decision-dialog"
import { type DialogContext, showDialog, useDialog } from "../../src/tui-react/ui/dialog"
import { DialogConfirm } from "../../src/tui-react/ui/dialog-confirm"
import { type RenderHandle, act, renderComponent, settle } from "./harness"

function Opener(props: { open: (dialog: DialogContext) => void }): ReactNode {
  const dialog = useDialog()
  // biome-ignore lint/correctness/useExhaustiveDependencies: opens once
  useEffect(() => props.open(dialog), [])
  return null
}

const story = (mode: "create" | undefined, taskId?: string) => (dialog: DialogContext) =>
  void IssueDetailDialog.show(dialog, {
    draftKey: crypto.randomUUID(),
    issue: { id: 1, title: "A story", status: "open", created: "2026-08-15", body: "", ...(taskId ? { taskId } : {}) },
    ...(mode ? { mode } : {}),
    engines: ["claude", "codex", "copilot"],
    defaultVendor: "claude",
    engineLabel: (vendor: string) => vendor,
  } as Parameters<typeof IssueDetailDialog.show>[1])

async function focusedLabel(r: RenderHandle): Promise<string> {
  for (const line of (await r.spans()).lines)
    for (const span of line.spans)
      if (span.attributes & TextAttributes.UNDERLINE && span.text.trim().length > 3) return span.text.trim()
  return "off screen"
}

const forms: [string, (dialog: DialogContext) => void, string[], string][] = [
  [
    "new routine",
    (dialog) => void AutomationComposer.show(dialog, { repos: Array.from({ length: 3 }, (_, i) => `/r/repo-${i}`) }),
    ["NAME", "WORKSPACE", "DELIVER TO", "PROMPT", "TRIGGER", "SCHEDULE (FIVE-FIELD CRON)"],
    "[ create ]",
  ],
  [
    "new story",
    story("create"),
    ["TITLE", "DESCRIPTION", "ENGINE", "MODEL", "EFFORT", "WORKSPACE", "AFTER START"],
    "esc ",
  ],
  [
    "story",
    story(undefined),
    ["WORKSPACE", "AFTER START", "TITLE", "DESCRIPTION", "STATUS", "ENGINE", "MODEL", "EFFORT"],
    "esc ",
  ],
  [
    "decision",
    (dialog) =>
      void showDialog(dialog, () => (
        <GateDecisionDialogView
          gate={
            {
              id: "g-1",
              question: "Ship it?",
              context: "why it matters ".repeat(130),
              options: ["a", "b", "c"].map((key) => ({ key, label: `Pick ${key}` })),
              recommended: "c",
            } as unknown as Parameters<typeof GateDecisionDialogView>[0]["gate"]
          }
          taskTitle="Task"
          onSubmit={() => {}}
          onCancel={() => {}}
        />
      )),
    ["choose", "note"],
    "esc ",
  ],
]

for (const [width, height] of [
  [80, 24],
  [60, 20],
] as const)
  for (const [name, open, stops, footer] of forms)
    test(`${name}: every field Tab reaches is on screen at ${width}x${height}, with its keys below`, async () => {
      const r = await renderComponent(<Opener open={open} />, { width, height, providers: { dialog: true } })
      await act(async () => void (await settle()))
      const seen: string[] = []
      for (const _ of stops) {
        seen.push(await focusedLabel(r))
        const frame = await r.frame()
        expect(frame).toMatch(/[↑↓] \d+ more rows/)
        expect(frame.split("\n").slice(-9).join("\n")).toContain(footer)
        await act(async () => {
          r.mockInput.pressTab()
          await settle()
        })
      }
      expect(seen).toEqual(stops)
    })

test("a confirmation longer than the window keeps its buttons and says how much is below", async () => {
  const body = "This file changed and has not been committed yet. ".repeat(16)
  const r = await renderComponent(
    <Opener open={(dialog) => void DialogConfirm.show(dialog, "Delete session?", body)} />,
    {
      width: 60,
      height: 20,
      providers: { dialog: true },
    },
  )
  await act(async () => void (await settle()))
  const frame = await r.frame()
  expect(frame).toMatch(/Cancel +Confirm/)
  expect(frame).toMatch(/↓ \d+ more rows/)
})
