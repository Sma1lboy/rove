import type { Thumb } from "@sma1lboy/rove-ui/attach.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ChatBar, ChatChip, ContextRing, JumpToLatest, SendOrStop, chatTool } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PairDigits } from "@sma1lboy/rove-ui/pair-digits.tsx"
import {
  PhoneActions,
  PhoneBar,
  PhoneFact,
  PhoneGroup,
  PhoneGroupHead,
  PhoneStatusRow,
  PhoneTitle,
} from "@sma1lboy/rove-ui/phone.tsx"
import { useState } from "react"
import { AttachSheet, AttachTrigger } from "../ui/chat/attach-sheet.tsx"
import { AttachThumbs } from "../ui/chat/attach-thumbs.tsx"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { ComputerSwitch } from "../ui/phone/phone-rows.tsx"
import { PhoneTabBar } from "../ui/phone/phone.tsx"

import { ComposerToggle } from "../ui/chat/composer-toggle.tsx"
import { Chip } from "../ui/controls/chip.tsx"
import {
  PairCodeButton,
  PhoneConnectorActionRow,
  PhoneConnectorHeader,
  PhoneConnectorInlineEdit,
  PhoneConnectorLink,
  PhoneConnectorRow,
  PhoneConnectorSection,
  PhoneConnectorStackRow,
} from "../ui/pages/connectors-phone.tsx"

import { COMPOSER_LAYER, ClipGlyph, SendButton, TermComposerBar, composerAttach } from "../ui/chat/term-composer.tsx"
import { projectHead } from "../ui/rail/rail.ts"
import { StatusDots } from "../ui/status/status-dots.tsx"

import { Tile } from "./tile.tsx"

const FILES: readonly Thumb[] = [
  { id: "a", name: "refund-rounding.png", size: 48_200 },
  { id: "b", name: "failing-test.log", size: 3_100 },
  { id: "c", name: "screen-recording.mov", size: 9_400_000, pending: true },
]

function Echo({ text }: { text: string }) {
  return <span className="font-mono text-meta text-subtle">{text}</span>
}

function Composer() {
  const [text, setText] = useState("")
  const [sent, setSent] = useState("nothing yet")
  const [running, setRunning] = useState(false)
  const [plan, setPlan] = useState(false)
  const [percent, setPercent] = useState(64)
  const [files, setFiles] = useState(FILES)
  const [sheet, setSheet] = useState(false)
  const [term, setTerm] = useState("")
  return (
    <>
      <Tile
        name="ChatBar, ChatChip, ContextRing, SendOrStop, ComposerToggle"
        from="packages/rove-ui/src/chat-composer.tsx"
        wide
      >
        <form
          className="flex w-full flex-col gap-1 rounded-overlay border-hairline border-line bg-popover p-2"
          onSubmit={(e) => {
            e.preventDefault()
            setSent(text)
            setText("")
            setRunning(true)
          }}
        >
          <input
            className={INPUT}
            aria-label="Message"
            placeholder="Type, then send. The send button becomes stop."
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <ChatBar
            start={
              <>
                <ChatChip
                  icon={<Icon name="slash" size="md" />}
                  label="Commands"
                  title="Commands"
                  part="composer-commands"
                  onClick={() => setText(`${text}/`)}
                />
                <ChatChip
                  icon={<Icon name="at" size="md" />}
                  label="Mention a file"
                  title="Mention a file"
                  part="composer-mention"
                  onClick={() => setText(`${text}@`)}
                />
                <ComposerToggle on={plan} onClick={() => setPlan(!plan)}>
                  Plan first
                </ComposerToggle>
              </>
            }
            end={
              <>
                <ContextRing
                  percent={percent}
                  label={`${percent}% of the context used`}
                  onClick={() => setPercent(percent >= 90 ? 20 : percent + 15)}
                />
                <SendOrStop
                  stops={running}
                  ready={text.trim() !== ""}
                  busy={false}
                  sendLabel="Send"
                  stopLabel="Stop"
                  onStop={() => setRunning(false)}
                />
              </>
            }
          />
        </form>
        <Echo text={`sent: ${sent} · context ${percent}% (click the ring)`} />
      </Tile>
      <Tile name="TermComposerBar (the app shows it on touch screens)" from="ui/chat/term-composer.tsx" wide>
        <div className="w-full">
          <TermComposerBar
            value={term}
            placeholder="Message the terminal session"
            busy={false}
            inPackage={{ send: <SendButton label="Send" disabled={term.trim() === ""} /> }}
            layer={
              <div
                className={`${COMPOSER_LAYER} pointer-events-none absolute inset-0 whitespace-pre-wrap text-ink`}
                aria-hidden="true"
              >
                {term}
              </div>
            }
            attach={
              <AttachTrigger className={composerAttach()} title="Attach" onClick={() => setSheet(true)}>
                <ClipGlyph />
              </AttachTrigger>
            }
            onChange={(e) => setTerm(e.target.value)}
            onPaste={() => {}}
            onSend={() => {
              setSent(term)
              setTerm("")
            }}
          />
        </div>
      </Tile>
      <Tile name="AttachThumbs, AttachTrigger, AttachSheet" from="ui/chat/attach-thumbs.tsx, ui/chat/attach-sheet.tsx">
        <AttachThumbs items={files} onRemove={(id) => setFiles(files.filter((file) => file.id !== id))} />
        <AttachTrigger className={chatTool()} title="Attach" onClick={() => setSheet(true)}>
          <ClipGlyph />
        </AttachTrigger>
        {files.length < FILES.length && (
          <Button variant="link" onClick={() => setFiles(FILES)}>
            put them back
          </Button>
        )}
        {sheet && (
          <AttachSheet
            onFiles={(picked) => setFiles([...files, ...picked.map((file) => ({ id: file.name, name: file.name }))])}
            onClose={() => setSheet(false)}
          />
        )}
      </Tile>
      <Tile name="JumpToLatest" from="packages/rove-ui/src/chat-composer.tsx">
        <JumpToLatest label="Jump to latest" onClick={() => setSent("jumped to latest")} />
      </Tile>
    </>
  )
}

function PhonePieces() {
  const [said, setSaid] = useState("nothing yet")
  const [folded, setFolded] = useState(false)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState("Scout")
  const [confirm, setConfirm] = useState(false)
  const [linked, setLinked] = useState(true)
  return (
    <>
      <Tile name="PhoneBar, PhoneTitle, PhoneActions, PhoneFact" from="ui/phone/phone.tsx">
        <div className="flex w-full max-w-90 flex-col gap-2">
          <PhoneBar back={{ label: "Back", onClick: () => setSaid("Back") }} title="Refund flow" />
          <PhoneTitle>Routines</PhoneTitle>
          <PhoneGroup label="About">
            <PhoneFact label="Engine">Claude Code</PhoneFact>
            <PhoneFact label="Branch">fix/refund-rounding</PhoneFact>
          </PhoneGroup>
          <PhoneActions
            actions={[
              { label: "Run now", tone: "accent", onClick: () => setSaid("Run now") },
              { label: "Edit", onClick: () => setSaid("Edit") },
              { label: "Paused", disabled: true },
            ]}
          />
          <Echo text={`pressed: ${said}`} />
        </div>
      </Tile>
      <Tile name="PhoneGroupHead, PhoneStatusRow" from="ui/phone/phone-rows.tsx">
        <div className="flex w-full max-w-90 flex-col">
          <div className={projectHead({ moving: false, dragging: false, grab: false, section: false })}>
            <PhoneGroupHead
              label="payments-api"
              collapsed={folded}
              foldLabel={folded ? "Show sessions" : "Hide sessions"}
              onToggle={() => setFolded(!folded)}
              add={{ label: "New session", onClick: () => setSaid("New session in payments-api") }}
            />
          </div>
          {!folded &&
            (
              [
                ["Fix the flaky login test", "running", "editing auth.test.ts"],
                ["Refund rounding", "needs-input", "asks: run the migration?"],
                ["Upgrade to React 19", "idle", "done 2h ago"],
              ] as const
            ).map(([title, status, line2]) => (
              <PhoneStatusRow
                key={title}
                mark={<StatusDots status={{ kind: status, since: 0 }} />}
                title={title}
                line2={line2}
                status={<span className="text-meta text-subtle">{status}</span>}
                dim={status === "idle"}
                onClick={() => setSaid(title)}
              />
            ))}
        </div>
      </Tile>
      <Tile name="PhoneTabBar" from="ui/phone/phone.tsx">
        <div className="w-full max-w-97.5">
          <PhoneTabBar
            label="Pages"
            tabs={(
              [
                ["sessions", "Sessions", "message"],
                ["bots", "Bots", "ghost"],
                ["new", "New session", "add"],
                ["inbox", "Inbox", "inbox"],
                ["more", "More", "apps"],
              ] as const
            ).map(([id, label, icon]) => ({
              id,
              label,
              icon,
              active: said === label,
              count: id === "inbox" ? 9 : id === "more" ? 2 : 0,
              lead: id === "new",
              onClick: () => setSaid(label),
            }))}
          />
        </div>
      </Tile>
      <Tile name="ComputerSwitch, PairDigits" from="ui/phone/phone-rows.tsx">
        <ComputerSwitch name="studio-mac" label="Switch computer" onClick={() => setSaid("Switch computer")} />
        <PairDigits verify="482913" label="Pairing code" />
      </Tile>
      <Tile name="PhoneConnector pieces, ConfirmInline" from="ui/pages/connectors-phone.tsx">
        <div className="flex w-full max-w-90 flex-col gap-2">
          <PhoneConnectorSection label="GitHub" hint="Issues and pull requests come from this account.">
            <PhoneConnectorHeader
              icon={<Icon name="brand-github" size="lg" />}
              title="GitHub"
              badge={<Chip tone={linked ? "success" : "muted"}>{linked ? "connected" : "not connected"}</Chip>}
              note="octo-dev"
            />
            <PhoneConnectorRow label="Account" value="octo-dev" chevron onClick={() => setSaid("Account")} />
            <PhoneConnectorStackRow
              label="Bot name"
              trailing={
                !editing && (
                  <PhoneConnectorLink tone="accent" onClick={() => setEditing(true)}>
                    Rename
                  </PhoneConnectorLink>
                )
              }
            >
              {editing ? (
                <PhoneConnectorInlineEdit
                  initial={name}
                  saveLabel="Save"
                  cancelLabel="Cancel"
                  onCommit={(next) => {
                    setName(next)
                    return true
                  }}
                  onDone={() => setEditing(false)}
                />
              ) : (
                name
              )}
            </PhoneConnectorStackRow>
            <PhoneConnectorRow
              label="Pair code"
              value={
                <PairCodeButton label="Copy" onClick={() => setSaid("copied 482 913")}>
                  482 913
                </PairCodeButton>
              }
            />
            {linked ? (
              <PhoneConnectorActionRow tone="danger" onClick={() => setConfirm(true)}>
                Disconnect
              </PhoneConnectorActionRow>
            ) : (
              <PhoneConnectorActionRow tone="accent" onClick={() => setLinked(true)}>
                <Icon name="plug" size="md" /> Connect
              </PhoneConnectorActionRow>
            )}
          </PhoneConnectorSection>
          {confirm && (
            <ConfirmInline
              title="Disconnect GitHub?"
              body="Issues and pull requests stop loading until you connect again."
              action="Disconnect"
              onConfirm={() => {
                setLinked(false)
                setConfirm(false)
              }}
              onCancel={() => setConfirm(false)}
            />
          )}
        </div>
      </Tile>
    </>
  )
}

export function ComposerTiles() {
  return <Composer />
}

export function PhoneTiles() {
  return <PhonePieces />
}
