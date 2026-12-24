import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useMemo, useState } from "react"
import type { DiskText } from "rove-bridge/protocol"
import { RichEditor, SourceEditor } from "../editor/lazy-editor.ts"
import { ConflictBar, SaveNote } from "../editor/save-bar.tsx"
import { type TextSource, useTextDoc } from "../editor/text-doc.ts"
import { t } from "../i18n/index.ts"
import { DocGroup, DocTool, openBelow } from "../ui/controls/doc-bar.tsx"
import { DOC_PAPER } from "../ui/controls/doc-paper.ts"
import { BROWSER_BAR } from "../ui/shell/panel.ts"
import { Tile } from "./tile.tsx"

const SAMPLE = `---
owner: web
---

# Release plan

Ship the **document editor** to everyone who edits \`docs/\`, and keep every byte of what they did not touch.

## Before the release

- [x] Round trip every file in the repository
- [ ] Try it with a Chinese input method
- [ ] Read [the guide](WEB-DOCS.md) and https://rove.run

1. Build
2. Check
   * on a phone
   * on a desktop

| Step | Owner | Days |
|:-----|:-----:|-----:|
| Build | web | 2 |
| Check | 手机 | 1 |

> Nothing merges without a green gate.

\`\`\`ts
const saved = await doc.write(text, base)
if ("conflict" in saved) ask(saved.conflict)
\`\`\`

<div align="center"><b>Old notes</b> kept as written</div>

---

See [the ticket][t] for the rest.

[t]: https://github.com/Sma1lboy/rove/issues/1
`

export interface Memory extends TextSource {
  change(edit: (text: string) => string): void
  text(): string
}

export function memory(first: string): Memory {
  let text = first
  let rev = 1
  const disk = (): DiskText => ({ text, rev: String(rev) })
  return {
    key: "gallery:plan.md",
    name: "plan.md",
    text: () => text,
    change(edit) {
      text = edit(text)
      rev++
    },
    async read(known) {
      return known === String(rev) ? "unchanged" : disk()
    },
    async write(next, base) {
      if (base !== String(rev)) return { conflict: disk() }
      text = next
      rev++
      return { rev: String(rev) }
    },
  }
}

export function Documents() {
  const source = useMemo(() => {
    const made = memory(SAMPLE)
    Object.assign(window, { richDoc: made })
    return made
  }, [])
  const { doc, state } = useTextDoc(source, true)
  const [plain, setPlain] = useState(false)
  return (
    <Tile name="RichEditor · SourceEditor · ConflictBar · SaveNote" from="editor/rich/rich-editor.tsx" wide>
      <div className="flex h-130 w-full max-w-180 flex-col" data-rich-tile="">
        <div className={`${BROWSER_BAR} px-2`}>
          <SaveNote doc={doc} />
          <Button
            size="sm"
            onClick={() => {
              source.change((text) => text.replace("| 2 |", "| 3 |"))
              void doc.refresh()
            }}
          >
            Change it from outside
          </Button>
          <Button size="sm" onClick={() => setPlain((now) => !now)}>
            {plain ? "Formatted" : "Markdown"}
          </Button>
        </div>
        <div className={DOC_PAPER}>
          <ConflictBar doc={doc} />
          {state.phase !== "ready" ? null : plain ? (
            <SourceEditor doc={doc} label="plan.md" />
          ) : (
            <RichEditor
              doc={doc}
              label="plan.md"
              lead={(items) => (
                <DocGroup>
                  <DocTool look="mode" icon="page" menu label={t("docs.mode")} onClick={(e) => openBelow(e, items())} />
                </DocGroup>
              )}
            />
          )}
        </div>
      </div>
    </Tile>
  )
}
