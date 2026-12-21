import { en as upEn, zh as upZh } from "@sma1lboy/rove-core/i18n/messages/update.ts"
import {
  type BumpGroup,
  type NoteScope,
  WEB_NOTE_CLIENTS,
  groupReleaseNotes,
} from "@sma1lboy/rove-core/lib/pure/release-note-clients.ts"
import { useLocale } from "../i18n/index.ts"
import { MarkdownBody } from "../transcript/markdown/markdown-body.tsx"
import {
  RELEASE_BUMP,
  RELEASE_BUMP_HEAD,
  RELEASE_MD,
  RELEASE_OTHER,
  RELEASE_OTHER_BODY,
  RELEASE_SCOPE,
  RELEASE_SCOPE_COUNT,
  RELEASE_SCOPE_HEAD,
  RELEASE_SCOPE_TITLE,
} from "../ui/pages/update.ts"

type Block = { kind: "heading" | "item" | "para"; text: string; id: number }

function trimEntry(text: string): string {
  return text
    .replace(/\[`[0-9a-f]{7,40}`\]\([^)]*\)\s*/g, "")
    .replace(/\s+[—-]\s+\[@[^\]]+\]\([^)]*\)\s*$/, "")
    .trim()
}

export function parseReleaseNotes(body: string): Block[] {
  const blocks: Block[] = []
  const push = (kind: Block["kind"], text: string) => blocks.push({ kind, text, id: blocks.length })
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trimEnd()
    if (line.trim() === "") continue
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    if (heading) {
      push("heading", heading[1] ?? "")
      continue
    }
    const item = /^\s*[-*]\s+(.*)$/.exec(line)
    if (item) {
      push("item", item[1] ?? "")
      continue
    }
    const last = blocks.at(-1)
    if (last && last.kind !== "heading") last.text = `${last.text} ${line.trim()}`
    else push("para", line.trim())
  }
  return blocks.map((block) => (block.kind === "item" ? { ...block, text: trimEntry(block.text) } : block))
}

export function ReleaseNotes({ body }: { body: string }) {
  const u = useLocale() === "zh" ? upZh : upEn
  const notes = groupReleaseNotes(body, WEB_NOTE_CLIENTS)
  const scopeLabel = (scope: NoteScope) => u.scopes[scope]
  return (
    <div className={RELEASE_MD}>
      {notes.preface && <NotesBlocks body={notes.preface} />}
      <GroupedSections groups={notes.own} scopeLabel={scopeLabel} showScopeHeading={notes.hasScopedEntries} />
      {notes.otherCount > 0 && (
        <details className={RELEASE_OTHER} open={notes.ownCount === 0}>
          <summary>{u.otherClients.replace("{count}", String(notes.otherCount))}</summary>
          <div className={RELEASE_OTHER_BODY}>
            <GroupedSections groups={notes.other} scopeLabel={scopeLabel} showScopeHeading={notes.hasScopedEntries} />
          </div>
        </details>
      )}
    </div>
  )
}

function GroupedSections({
  groups,
  scopeLabel,
  showScopeHeading,
}: {
  groups: readonly BumpGroup[]
  scopeLabel: (scope: NoteScope) => string
  showScopeHeading: boolean
}) {
  return groups.map((group) => {
    const sections = group.sections.map((section) => (
      <section key={section.scope} className={RELEASE_SCOPE}>
        {showScopeHeading && (
          <div className={RELEASE_SCOPE_HEAD}>
            <span className={RELEASE_SCOPE_TITLE}>{scopeLabel(section.scope)}</span>
            <span className={RELEASE_SCOPE_COUNT}>{section.count}</span>
          </div>
        )}
        <NotesBlocks body={section.entries.join("\n\n")} />
      </section>
    ))
    const key = group.heading ?? group.sections.map((s) => s.scope).join(",")
    if (!group.heading) return <div key={key}>{sections}</div>
    return (
      <div key={key} className={RELEASE_BUMP}>
        <h3 className={RELEASE_BUMP_HEAD}>{group.heading}</h3>
        {sections}
      </div>
    )
  })
}

function NotesBlocks({ body }: { body: string }) {
  const blocks = parseReleaseNotes(body)
  const source = blocks
    .map((block, i) => {
      const line =
        block.kind === "heading" ? `### ${block.text}` : block.kind === "item" ? `- ${block.text}` : block.text
      const tight = block.kind === "item" && blocks[i - 1]?.kind === "item"
      return i === 0 ? line : `${tight ? "\n" : "\n\n"}${line}`
    })
    .join("")
  return <MarkdownBody source={source} />
}
