import { CARDS, CARD_KINDS, type CardKind } from "@sma1lboy/rove-core/cards/cards.ts"
import { BOT_REACTIONS } from "@sma1lboy/rove-core/cards/react.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { Section } from "@sma1lboy/rove-ui/section.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"
import type { DesktopBrowserImportSourceId } from "../browser/desktop-browser.ts"
import { CardView } from "../cards/card-view.tsx"
import { RowTokens } from "../rail/row-tokens.tsx"
import { MarkdownView } from "../transcript/markdown-view.tsx"
import { ScreenBlocks } from "../transcript/screen-chat-view.tsx"
import { Thinking, ToolRow, ToolsFold } from "../transcript/transcript-parts.tsx"
import { BrowserLogo } from "../ui/brand/browser-logo.tsx"
import { RoveMark, RoveWordmark } from "../ui/brand/rove-mark.tsx"
import { GROUP_REACTION, GROUP_REACTION_EMOJI } from "../ui/chat/bot.ts"
import { CHAT, CHAT_BUBBLE, CHAT_REACTION, REACTION } from "../ui/chat/transcript.ts"
import { CopyButton } from "../ui/controls/copy-button.tsx"
import { BrowserPickerRow } from "../ui/pages/browser-picker-row.tsx"
import { DiagramTile } from "./diagram-tile.tsx"
import { Tile } from "./tile.tsx"

const QUESTIONS = [
  { label: "Install", title: "How do others install Rove UI?" },
  { label: "Docs site", title: "Where do the docs live?" },
  { label: "Name", title: "What is the package called?" },
]

const MARKDOWN = `## Refund rounding

The total was off by a cent because each line was rounded **before** the sum. Two changes:

1. Sum first, round once in \`refund.ts\`.
2. Keep cents as integers through the whole path.

- [x] unit test for the 3-line case
- [ ] backfill the 41 affected orders
  * [x] dry run on staging

\`\`\`ts
const total = Math.round(lines.reduce((sum, line) => sum + line.cents, 0))
\`\`\`

\`\`\`
Avant-garde techwear poster, side profile of a model in a matte black shell jacket, harsh rim light, acid green accents, grainy film texture, wide margins
\`\`\`

\`\`\`
液态金属尖爪、钴蓝底、杂志封面排版，模特侧脸占画面三分之二，标题用拉长的镀铬字体放版本号，背景留大片空白
\`\`\`

\`\`\`py
def refund(lines):
    for line in lines:
        if line.cents < 0:
            raise ValueError(line)
    return sum(line.cents for line in lines)
\`\`\`

\`\`\`
sha256-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08e3b0c44298fc1c149afbf4c8996fb924
\`\`\`

| Order | Before | After |
| --- | --- | --- |
| 1042 | 19.99 | 20.00 |
| 1043 | 7.49 | 7.50 |

> Nothing else reads the rounded lines. See [the migration notes](https://example.com/notes).
`

const SHOW = { thinking: true, output: true, duration: true, edits: true }

const BROWSERS: readonly { id: DesktopBrowserImportSourceId; name: string; subtitle: string }[] = [
  { id: "chrome", name: "Chrome", subtitle: "3 profiles" },
  { id: "arc", name: "Arc", subtitle: "1 profile" },
  { id: "brave", name: "Brave", subtitle: "not signed in anywhere" },
]

function Transcript() {
  const [needle, setNeedle] = useState("")
  const [kind, setKind] = useState<CardKind>("chart")
  return (
    <>
      <Tile name="MarkdownView" from="markdown-view.tsx" wide>
        <div className="flex w-full flex-col gap-2">
          <Segmented
            label="Highlight"
            value={needle}
            picks={[
              { value: "", label: "No search" },
              { value: "round", label: 'Highlight "round"' },
            ]}
            onPick={setNeedle}
          />
          <MarkdownView source={MARKDOWN} needle={needle} />
        </div>
      </Tile>
      <DiagramTile />
      <Tile name="CardView and the six cards" from="cards/card-view.tsx" wide>
        <div className="flex w-full flex-col gap-2">
          <Segmented
            label="Card"
            value={kind}
            picks={CARD_KINDS.map((value) => ({ value, label: value }))}
            onPick={(value) => setKind(value as CardKind)}
          />
          <CardView key={kind} kind={kind} body={JSON.stringify(CARDS[kind].example)} open={false} />
        </div>
      </Tile>
      <Tile name="ToolsFold, ToolRow, Thinking" from="transcript-parts.tsx" wide>
        <div className="flex w-full flex-col">
          <Thinking
            text={
              "The sum is rounded per line.\nRounding once at the end fixes the cent, and nothing else reads the rounded lines."
            }
          />
          <ToolsFold count={3} bad={1} open>
            <ToolRow
              tool={{ callId: "1", name: "Read", summary: "src/refund.ts" }}
              failed={false}
              output={"export function refund(lines: Line[]) {\n  return lines.map(round).reduce(add, 0)\n}"}
              ran={120}
              show={SHOW}
            />
            <ToolRow
              tool={{ callId: "2", name: "Bash", summary: "bun test refund" }}
              failed
              output={"refund › three lines\n  expected 20.00, received 19.99"}
              ran={2300}
              show={SHOW}
            />
            <ToolRow
              tool={{ callId: "3", name: "Edit", summary: "src/refund.ts" }}
              failed={false}
              running
              began={Date.now()}
              show={SHOW}
            />
          </ToolsFold>
        </div>
      </Tile>
    </>
  )
}

function More() {
  const [picked, setPicked] = useState<readonly string[]>(["chrome"])
  const [rows, setRows] = useState<readonly number[]>([1, 2])
  const [asked, setAsked] = useState(1)
  return (
    <>
      <Tile
        name="CheckRow, BrowserPickerRow, BrowserLogo"
        from="ui/check-row.tsx, ui/browser-picker-row.tsx, ui/browser-logo.tsx"
      >
        <div className="flex w-full flex-col gap-1">
          {BROWSERS.map((browser) => (
            <BrowserPickerRow
              key={browser.id}
              sourceId={browser.id}
              name={browser.name}
              subtitle={browser.subtitle}
              checked={picked.includes(browser.id)}
              disabled={browser.id === "brave"}
              onToggle={() =>
                setPicked(
                  picked.includes(browser.id) ? picked.filter((id) => id !== browser.id) : [...picked, browser.id],
                )
              }
            />
          ))}
          <span className="flex items-center gap-2 pt-1">
            <BrowserLogo id="chrome" size="sm" />
            <BrowserLogo id="arc" size="sm" />
            <BrowserLogo id="brave" size="sm" />
          </span>
        </div>
      </Tile>
      <Tile name="RoveMark, RoveWordmark" from="ui/brand/rove-mark.tsx">
        <span className="flex items-center gap-4">
          <RoveMark size={16} />
          <RoveMark size={48} />
          <RoveWordmark />
        </span>
      </Tile>
      <Tile name="Section, RowTokens" from="packages/rove-ui/src/section.tsx, row-tokens.tsx">
        <div className="flex w-full flex-col gap-2">
          <Section title="Working on" trailing={<Button variant="link">See all</Button>}>
            <p className="m-0 text-muted-foreground">Two sessions, one waiting on you.</p>
          </Section>
          <span className="flex items-center gap-2 font-mono text-meta">
            <RowTokens
              tokens={[
                { text: "CI red", tone: "error", source: "github-flow", expiresAt: 0 },
                { text: "2 reviews", tone: "warning", source: "github-flow", expiresAt: 0 },
                { text: "v1.4.2", source: "release", expiresAt: 0 },
              ]}
            />
          </span>
        </div>
      </Tile>
      <Tile name="Question card, several questions" from="screen-chat-view.tsx" wide>
        <div className="flex w-full flex-col gap-4">
          {[false, true].map((bot) => (
            <div key={String(bot)} className={CHAT} data-bot={bot ? "" : undefined}>
              <ScreenBlocks
                blocks={[]}
                details={new Map()}
                skip=""
                onAnswer={(keys) => keys && setAsked(Number(keys))}
                menu={{
                  title: QUESTIONS[asked]?.title ?? "",
                  body: [],
                  tabs: QUESTIONS.map((q, i) => ({
                    label: q.label,
                    keys: String(i),
                    ...(i === asked && { current: true as const }),
                    ...(i < 1 && { done: true as const }),
                  })),
                  options: [
                    {
                      label: "Reuse shadcn's CLI",
                      detail: "Publish a registry and let npx shadcn add fetch it",
                      keys: "",
                    },
                    { label: "A GitHub repo", detail: "A manifest at the repo root, no site to host", keys: "" },
                  ],
                }}
              />
            </div>
          ))}
        </div>
      </Tile>
      <Tile name="CopyButton, useCopied" from="ui/controls/copy-button.tsx">
        <span className="flex items-center gap-3">
          <CopyButton label="Copy" text="A reply worth keeping." />
          <CopyButton label="Copy link" text="https://example.com/share">
            Copy link
          </CopyButton>
          <CopyButton tone="primary" label="Copy report" text="Error: example">
            Copy report
          </CopyButton>
        </span>
      </Tile>
      <Tile name="Arrive" from="packages/rove-ui/src/motion.tsx">
        <div className="flex w-full flex-col gap-1">
          <span className="flex gap-2">
            <Button onClick={() => setRows([...rows, (rows.at(-1) ?? 0) + 1])}>Add a row</Button>
            <Button onClick={() => setRows(rows.slice(0, -1))}>Remove one</Button>
          </span>
          {rows.map((row, i) => (
            <Arrive key={row} fresh={i === rows.length - 1 && row > 2}>
              <div className="rounded-item bg-inset px-2 py-1">Row {row}</div>
            </Arrive>
          ))}
        </div>
      </Tile>
      <Tile name="Reactions" from="ui/chat/transcript.ts, ui/chat/bot.ts" wide>
        <div className="flex w-full flex-col gap-2 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            {BOT_REACTIONS.map((emoji) => (
              <span key={emoji} className={REACTION}>
                {emoji}
              </span>
            ))}
            <span className={GROUP_REACTION}>
              <span className={GROUP_REACTION_EMOJI}>🎉</span>
            </span>
          </div>
          <div className={`${CHAT} items-start pl-3`} data-bot="">
            <div className={CHAT_BUBBLE}>
              We shipped it
              <span className={CHAT_REACTION}>🎉</span>
            </div>
          </div>
        </div>
      </Tile>
    </>
  )
}

export function ChatTiles() {
  return (
    <>
      <Transcript />
      <More />
    </>
  )
}
