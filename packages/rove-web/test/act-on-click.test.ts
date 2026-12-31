import { expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import ts from "typescript"
import { EDITED_OPS } from "../src/lib/optimistic.ts"

const opsOutsideTypecheck = ["rove-bridge", "ops"].join("/")
const { AREA_OPS } = (await import(opsOutsideTypecheck)) as { AREA_OPS: Record<string, { kind: "read" | "write" }> }

const HANDLE_WRITES = [
  "term.paste",
  "term.input",
  "term.card",
  "term.revive",
  "task.create",
  "task.delete",
  "task.land",
  "tab.new",
  "tab.close",
  "attention.dismiss",
]

const EXPLAINED: Readonly<Record<string, string>> = {
  "bridge.ts attachment.part": "names which writes the client re-sends, not a click",
  "bridge.ts attachment.put": "names which writes the client re-sends, not a click",
  "bridge.ts bots.groupSend": "names which writes the client re-sends, not a click",
  "bridge.ts tab.send": "names which writes the client re-sends, not a click",
  "bridge.ts task.create": "names which writes the client re-sends, not a click",
  "bridge.ts task.openScratch": "names which writes the client re-sends, not a click",
  "bridge.ts task.spawn": "names which writes the client re-sends, not a click",
  "bridge.ts term.input": "names which writes the client re-sends, not a click",
  "mods/rove-api-brief.ts inbox.tokenAdd": "copy keys that happen to be op names, not a call",
  "mods/rove-api-brief.ts inbox.tokenEdit": "copy keys that happen to be op names, not a call",
  "mods/rove-api-brief.ts inbox.tokenIssue": "copy keys that happen to be op names, not a call",
  "mods/rove-api-brief.ts inbox.tokenRevoke": "copy keys that happen to be op names, not a call",
  "mods/rove-api-brief.ts inbox.tokenWebhook": "copy keys that happen to be op names, not a call",
  "settings/prefs.ts prefs.set": "draws on the click and holds each waiting key",
  "bots/bot-group-handoff.tsx bots.handOff": "dry-run preview read; the submit inside the dialog is handled",
  "bots/bot-start.ts bots.create": "op name chosen by botOp, not a call",
  "bots/bot-start.ts bots.createAsking": "op name chosen by botOp, not a call",
  "bots/bots-dialog.tsx bots.create": "translation labels, not a call",
  "browser/browser-deliver.ts term.input": "terminal bytes delivered to a tab, not a click",
  "docs/doc-source.ts doc.write": "autosave write",
  "files/file-source.ts files.save": "autosave save",
  "inbox/inbox-peek.ts term.input": "peek sends terminal key bytes, not a click",
  "keys/prefix.tsx task.openEditor": "keybinding command id, not a call",
  "machines/machine-sheet-phone.tsx machines.remove": "sheet label key, not a call",
  "machines/machine-sheet-phone.tsx machines.rename": "sheet label key, not a call",
  "machines/machine-sheet-phone.tsx machines.update": "sheet label key, not a call",
  "machines/machines-dialog.tsx machines.remove": "menu label key, not a call",
  "machines/machines-dialog.tsx machines.rename": "menu label key, not a call",
  "machines/machines-dialog.tsx machines.update": "menu label key, not a call",
  "machines/machines-phone.tsx machines.add": "label key, not a call",
  "rail/row-actions.tsx bots.roleSave": "menu label key; the save runs in bot-roles",
  "review/review-tray.tsx review.send": "button label key; send runs in preview-controls",
  "settings/settings-search.ts dev.reset": "search item id, not a call",
  "shell/first-run/sign-in.ts welcome.signedIn": "asks again until the sign-in is done, not a click",
  "shell/workspace-view.tsx term.input": "terminal key row bytes, not a click",
  "spaces/kept-writes.ts space.write": "kept write queue flush, not a click",
  "spaces/open-space.tsx space.report": "load report, automatic",
  "spaces/space-checks.tsx space.report": "load report, automatic",
  "spaces/space-live.ts space.write": "live space page write, not an app control",
  "terminal/composer/stop-turn.ts tab.send": "names the kept message, no request here",
  "terminal/composer/stop-turn.ts term.input": "stop-turn screen reclaim bytes, not a click",
  "terminal/input/keys-out.ts term.input": "queued terminal input bytes, not a click",
  "transcript/live/card-press.ts term.card": "the card locks the pick; the same op reads the card's id",
  "transcript/live/card-press.ts term.input": "the same press on an older bridge; the card locks the pick",
  "transcript/outbox-store.ts tab.send": "outbox bookkeeping and internal resend, not a click",
  "transcript/outbox-store.ts task.ensureWorktree": "outbox wake before delivery, internal",
  "transcript/outbox-store.ts term.revive": "outbox wake before delivery, internal",
  "transcript/outbox.tsx live.control": "useEffect yields the ask automatically",
  "transcript/prompt-dialog.tsx ui.promptReply": "cleanup auto-answer; the submit is handled",
  "transcript/rewind/set-aside.ts queue.cancel": "background aside cleanup",
  "transcript/uploads/engine.ts attachment.part": "upload chunk protocol, not a click",
  "transcript/uploads/engine.ts attachment.put": "upload body protocol, not a click",
  "ui/review/note-row.tsx review.edit": "button label keys, not a call",
  "unsent/claim.ts bots.groupSend": "unsent resend claim, not a click",
  "unsent/opening.ts tab.send": "holds the prompt text, no request here",
  "unsent/take-back.ts bots.groupSend": "names the kept message, no request here",
  "unsent/take-back.ts tab.send": "names the kept message, no request here",
  "voice/dictation.ts voice.send": "dictation speech send/retry, not a click",
  "voice/learn.ts voice.learn": "learns after a sent dictation, not a click",
}

const TODO_ONLY_SHRINKS: readonly string[] = []

const WRITES = new Set([...Object.keys(AREA_OPS).filter((op) => AREA_OPS[op]?.kind === "write"), ...HANDLE_WRITES])
const EDITED = new Set([...EDITED_OPS, "tab.close", "tab.rename"])
const SUBMIT_DIALOGS = /^(TextDialog|ConfirmDialog|ChoiceDialog)$/
const DRAWS_EDITS = /^(act|sendAll|eachThenForce|closeTab|renameTab)$/
const COMPARE = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken])

const calleeName = (call: ts.CallExpression): string =>
  ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : call.expression.getText()

function handled(node: ts.Node, op: string): boolean {
  for (let at = node.parent; at; at = at.parent) {
    if (ts.isCallExpression(at)) {
      const name = calleeName(at)
      if (name === "optimistic") return true
      if (EDITED.has(op) ? DRAWS_EDITS.test(name) : name === "once" || name === "submit" || name === "ahead")
        return true
    }
    if (ts.isJsxAttribute(at)) {
      const name = at.name.getText()
      const element = at.parent.parent.tagName.getText()
      if (
        !EDITED.has(op) &&
        (name === "onFlip" ||
          name === "onPick" ||
          (name === "onChange" && element === "Toggle") ||
          SUBMIT_DIALOGS.test(element))
      )
        return true
    }
  }
  return false
}

function unhandled(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const lines = text.split("\n")
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) && WRITES.has(node.text)) {
      const parent = node.parent
      const named =
        ts.isLiteralTypeNode(parent) ||
        ts.isCaseClause(parent) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isBinaryExpression(parent) && COMPARE.has(parent.operatorToken.kind))
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line
      const excused = [lines[line], lines[line - 1]].some((l) => l?.includes("act-ok:"))
      if (!named && !excused && !handled(node, node.text)) found.push(`${file} ${node.text}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

const src = join(import.meta.dir, "../src")
const found = new Set(
  (readdirSync(src, { recursive: true }) as string[])
    .filter((name) => /\.tsx?$/.test(name) && !/^(demo|i18n|gallery)\//.test(name) && name !== "model.ts")
    .flatMap((name) => unhandled(name, readFileSync(join(src, name), "utf8"))),
)

test("every write the page sends shows on the click, or says why not", () => {
  const known = new Set([...TODO_ONLY_SHRINKS, ...Object.keys(EXPLAINED)])
  expect([...found].filter((site) => !known.has(site))).toEqual([])
})

test("the lists only shrink: an entry that is fixed or gone is removed", () => {
  expect([...TODO_ONLY_SHRINKS, ...Object.keys(EXPLAINED)].filter((site) => !found.has(site))).toEqual([])
})

const actOkProblems = (text: string): number[] =>
  text.split("\n").flatMap((line, i) => (line.includes("act-ok:") && !/act-ok:\s*[1-4]\b/.test(line) ? [i + 1] : []))

test("every act-ok comment names the kind 1-4", () => {
  const bad = (readdirSync(src, { recursive: true }) as string[])
    .filter((name) => /\.tsx?$/.test(name))
    .flatMap((name) => actOkProblems(readFileSync(join(src, name), "utf8")).map((line) => `${name}:${line}`))
  expect(bad).toEqual([])
  expect(actOkProblems("// act-ok: old reason")).toEqual([1])
  expect(actOkProblems("// act-ok: 3 form has busy")).toEqual([])
})
