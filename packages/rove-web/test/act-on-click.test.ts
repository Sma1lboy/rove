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
}

const TODO_ONLY_SHRINKS: readonly string[] = [
  "bots/bot-file.tsx bots.fileSave",
  "bots/bot-group-actions.tsx bots.boardAdd",
  "bots/bot-group-actions.tsx bots.groupAnswer",
  "bots/bot-group-actions.tsx bots.offerDecline",
  "bots/bot-group-actions.tsx bots.offerTake",
  "bots/bot-group-activity.tsx bots.groupStop",
  "bots/bot-group-board.tsx bots.boardAdd",
  "bots/bot-group-board.tsx bots.boardDone",
  "bots/bot-group-board.tsx bots.boardRemove",
  "bots/bot-group-composer.tsx bots.groupCancel",
  "bots/bot-group-composer.tsx bots.groupResume",
  "bots/bot-group-composer.tsx bots.groupSend",
  "bots/bot-group-handoff.tsx bots.handOff",
  "bots/bot-look.tsx bots.lookSet",
  "bots/bot-model.ts bots.setModel",
  "bots/bot-owner.tsx bots.ownerLookSet",
  "bots/bot-panel.tsx bots.connectorSet",
  "bots/bot-panel.tsx routine.create",
  "bots/bot-panel.tsx routine.setEnabled",
  "bots/bot-roles.tsx bots.roleDelete",
  "bots/bot-roles.tsx bots.roleSave",
  "bots/bot-start.ts bots.create",
  "bots/bot-start.ts bots.createAsking",
  "bots/bots-dialog.tsx bots.create",
  "bots/conversations/conversations.ts bots.chatNew",
  "bots/engine/bot-engine.tsx bots.setEffort",
  "bots/engine/bot-engine.tsx bots.setEngine",
  "bots/engine/bot-engine.tsx tab.interrupt",
  "browser/browser-deliver.ts term.input",
  "connectors/connector-handoff.tsx connectors.chatUpdate",
  "desktop/update-view.tsx update.restart",
  "desktop/update-view.tsx update.run",
  "docs/doc-actions.tsx doc.remove",
  "docs/doc-actions.tsx doc.restore",
  "docs/doc-history.tsx doc.restoreVersion",
  "docs/doc-share.tsx doc.share",
  "docs/doc-source.ts doc.write",
  "docs/doc-transfer.tsx doc.export",
  "docs/notes/doc-followers.tsx doc.follow",
  "docs/notes/doc-followers.tsx doc.tell",
  "engine-pick/session-engine.tsx tab.setEngine",
  "engine-pick/session-engine.tsx task.setEngine",
  "files/file-source.ts files.save",
  "files/folder-gone.tsx task.ensureWorktree",
  "inbox/gates/gate-skip.ts gate.skip",
  "inbox/gates/gate-skip.ts gate.unskip",
  "inbox/inbox-channel.tsx inbox.tokenBind",
  "inbox/inbox-channel.tsx inbox.tokenEdit",
  "inbox/inbox-channel.tsx inbox.tokenIssue",
  "inbox/inbox-messages.tsx inbox.toAgent",
  "inbox/inbox-new-channel.tsx inbox.tokenAdd",
  "inbox/inbox-open.ts attention.update",
  "inbox/inbox-peek.ts gate.answer",
  "inbox/inbox-peek.ts gate.resend",
  "inbox/inbox-peek.ts tab.send",
  "inbox/inbox-peek.ts term.input",
  "inbox/inbox-webhook.tsx inbox.tokenWebhook",
  "inbox/interrupted.ts task.resumeInterrupted",
  "kanban/issues-view.tsx workitem.start",
  "kanban/kanban-actions.tsx issue.create",
  "kanban/kanban-actions.tsx issue.setStatus",
  "kanban/kanban-actions.tsx issue.update",
  "kanban/kanban-start.ts issue.setStatus",
  "kanban/kanban-start.ts issue.update",
  "kanban/kanban-start.ts task.create",
  "keys/mod-keys.ts plugin.chordAction",
  "keys/mod-keys.ts plugin.paneOpen",
  "keys/prefix.tsx task.openEditor",
  "machines/computers-dialog.tsx computers.forget",
  "machines/computers-dialog.tsx computers.remember",
  "machines/machine-connect.tsx machines.add",
  "machines/machine-sheet-phone.tsx machines.remove",
  "machines/machine-sheet-phone.tsx machines.rename",
  "machines/machine-sheet-phone.tsx machines.update",
  "machines/machine-work.ts machines.remove",
  "machines/machine-work.ts machines.rename",
  "machines/machine-work.ts machines.sandboxClose",
  "machines/machine-work.ts machines.sandboxNew",
  "machines/machine-work.ts machines.sandboxStart",
  "machines/machine-work.ts machines.update",
  "machines/machines-dialog.tsx machines.remove",
  "machines/machines-dialog.tsx machines.rename",
  "machines/machines-dialog.tsx machines.update",
  "machines/machines-phone.tsx machines.add",
  "mods/mods-view.tsx mod.press",
  "mods/mods-view.tsx mod.submit",
  "mods/skill-status.ts skill.install",
  "new-session/continue-chat-dialog.tsx tab.forkTask",
  "new-session/continue-chat-dialog.tsx task.spawn",
  "new-session/launches.tsx pendingStart.cancel",
  "new-session/launches.tsx pendingStart.retry",
  "new-session/new-session-machine.tsx repo.clone",
  "new-session/new-session-machine.tsx task.spawn",
  "new-session/new-session-shell.ts tab.new",
  "new-session/new-session-shell.ts task.openCheckout",
  "new-session/new-session-shell.ts task.openScratch",
  "new-session/new-session-shell.ts task.spawn",
  "new-session/new-session-submit.ts task.spawn",
  "new-session/new-session.ts tab.new",
  "new-session/new-session.ts task.openCheckout",
  "new-session/new-session.ts task.openScratch",
  "new-session/pending-starts.tsx pendingStart.cancel",
  "rail/row-actions.tsx bots.roleSave",
  "rail/row-actions.tsx task.cancelScheduledStart",
  "rail/row-actions.tsx task.startScheduledNow",
  "review/commit-run.ts tab.send",
  "review/review-queue-view.tsx review.prepare",
  "review/review-tray.tsx review.send",
  "routines/routine-actions.tsx routine.create",
  "routines/routine-actions.tsx routine.runNow",
  "routines/routine-actions.tsx routine.setEnabled",
  "routines/routine-actions.tsx routine.setEngine",
  "routines/routine-actions.tsx routine.update",
  "sessions/archive/far-archive.tsx task.archiveFarEnd",
  "sessions/ask-agent.ts task.openScratch",
  "sessions/files-view.tsx file.openExternal",
  "sessions/files-view.tsx file.openTerminal",
  "sessions/files-view.tsx file.reveal",
  "sessions/legacy-adopt-prompt.tsx worktree.legacyCleanup",
  "sessions/preview-controls.ts review.remove",
  "sessions/preview-controls.ts review.send",
  "sessions/task-dialogs.tsx tab.new",
  "sessions/task-dialogs.tsx task.openScratch",
  "sessions/task-flows.tsx task.openEditor",
  "sessions/taskops-dialogs.tsx notes.delete",
  "sessions/worktrees-view.tsx worktrees.remove",
  "settings/background-section.tsx background.stop",
  "settings/settings-bot-endpoint.tsx bots.endpointSet",
  "settings/settings-chat-connectors.tsx connectors.chatConnect",
  "settings/settings-chat-connectors.tsx connectors.chatDisconnect",
  "settings/settings-chat-connectors.tsx connectors.chatUpdate",
  "settings/settings-connectors.tsx github.login",
  "settings/settings-connectors.tsx github.logout",
  "settings/settings-connectors.tsx github.sync",
  "settings/settings-dev.tsx daemon.restart",
  "settings/settings-dev.tsx dev.reset",
  "settings/settings-engines-phone.tsx engine.rename",
  "settings/settings-engines-phone.tsx engine.reset",
  "settings/settings-engines-phone.tsx engine.setDefault",
  "settings/settings-engines.tsx engine.profile.remove",
  "settings/settings-engines.tsx engine.profile.save",
  "settings/settings-engines.tsx engine.rename",
  "settings/settings-engines.tsx engine.reset",
  "settings/settings-engines.tsx engine.setCommand",
  "settings/settings-engines.tsx engine.setDefault",
  "settings/settings-engines.tsx engine.setIcon",
  "settings/settings-engines.tsx engine.setOrder",
  "settings/settings-engines.tsx engines.hooks.install",
  "settings/settings-engines.tsx engines.hooks.uninstall",
  "settings/settings-feedback.tsx feedback.send",
  "settings/settings-inbox-connector.tsx inbox.rotate",
  "settings/settings-inbox-connector.tsx inbox.tokenRevoke",
  "settings/settings-keys-editor.tsx keybindings.set",
  "settings/settings-mcp-connector.tsx mcp.configure",
  "settings/settings-mcp-connector.tsx mcp.rotateToken",
  "settings/settings-mods.tsx builtinMod.setInstalled",
  "settings/settings-mods.tsx plugin.setEnabled",
  "settings/settings-sandbox-connector.tsx daytona.size",
  "settings/settings-search.ts dev.reset",
  "settings/settings-theme-gallery.tsx theme.importTerminal",
  "settings/settings-theme-gallery.tsx theme.install",
  "shell/workspace-view.tsx term.input",
  "spaces/kept-writes.ts space.write",
  "spaces/open-space.tsx space.report",
  "spaces/run-asks.ts space.allow",
  "spaces/run-asks.ts space.run",
  "spaces/share-dialog.tsx space.share",
  "spaces/share-dialog.tsx space.unshare",
  "spaces/space-checks.tsx space.report",
  "spaces/space-live.ts space.write",
  "spaces/space-versions.tsx space.clearShared",
  "spaces/space-versions.tsx space.restore",
  "split/split-actions.tsx tab.split",
  "terminal/composer/interrupted-notice.tsx term.revive",
  "terminal/composer/stop-turn.ts tab.interrupt",
  "terminal/composer/stop-turn.ts term.input",
  "terminal/composer/term-composer.tsx tab.send",
  "terminal/composer/term-quote.ts term.paste",
  "terminal/desktop/desktop-ghostty-surface.ts term.revive",
  "terminal/desktop/mac-terminal.tsx term.revive",
  "terminal/failure/usage-limit.tsx task.resumeQuota",
  "terminal/input/keys-out.ts term.input",
  "terminal/terminal-view.tsx term.revive",
  "transcript/chat-engine-chip.tsx bots.setEffort",
  "transcript/chat-engine-chip.tsx tab.setEngine",
  "transcript/chat-tools.tsx term.input",
  "transcript/context/context-popover.tsx context.openFile",
  "transcript/headless-live.ts live.control",
  "transcript/note-composer.tsx review.add",
  "transcript/note-composer.tsx review.edit",
  "transcript/outbox-store.ts tab.send",
  "transcript/outbox-store.ts task.ensureWorktree",
  "transcript/outbox-store.ts term.revive",
  "transcript/outbox.tsx live.control",
  "transcript/prompt-dialog.tsx ui.promptReply",
  "transcript/queue/follow-ups.ts queue.cancel",
  "transcript/queue/follow-ups.ts tab.interrupt",
  "transcript/queue/queue-list.tsx queue.cancel",
  "transcript/queue/queue-list.tsx queue.send",
  "transcript/queue/send-now.ts tab.interrupt",
  "transcript/rewind/rewind-dialog.tsx chat.rewind",
  "transcript/rewind/set-aside.ts queue.cancel",
  "transcript/rewind/use-forks.ts chat.fork",
  "transcript/rewind/use-rewinds.tsx chat.rewind",
  "transcript/transcript-live.tsx term.input",
  "transcript/uploads/engine.ts attachment.part",
  "transcript/uploads/engine.ts attachment.put",
  "ui/review/note-row.tsx review.edit",
  "unsent/claim.ts bots.groupSend",
  "unsent/left-notice.tsx bots.groupSend",
  "unsent/left-notice.tsx queue.cancel",
  "unsent/opening.ts tab.send",
  "voice/dictation.ts voice.send",
  "voice/learn.ts voice.learn",
  "voice/learn.ts voice.unlearn",
  "voice/settings-voice.tsx voice.configure",
  "voice/settings-voice.tsx voice.forgetCloud",
  "voice/settings-voice.tsx voice.install",
  "voice/settings-voice.tsx voice.uninstall",
]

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
