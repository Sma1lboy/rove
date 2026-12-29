import type { ReactNode } from "react"
import { SaveNote, useSaveNote } from "../editor/save-bar.tsx"
import type { TextDoc } from "../editor/text-doc.ts"
import { t } from "../i18n/index.ts"
import { useNarrow } from "../shell/layout.ts"
import type { MenuItem } from "../ui.ts"
import { DocGroup, DocTool, DocTop, openBelow } from "../ui/controls/doc-bar.tsx"
import { DOC_ALERT, DOC_BELOW, DOC_FITS, DOC_ROOMY, DOC_STATE } from "../ui/controls/doc-paper.ts"

export type DocMode = "read" | "edit" | "history"

export function DocLead(props: {
  mode: DocMode
  picks: readonly DocMode[]
  onPick: (mode: DocMode) => void
  back: DocMode | null
  items: () => MenuItem[]
}) {
  const { mode, picks, onPick, back } = props
  const modes = (): MenuItem[] =>
    picks.map((pick) => ({
      label: t(`docs.${pick}`),
      section: "mode",
      checked: pick === mode,
      run: () => onPick(pick),
    }))
  return (
    <>
      <DocGroup>
        <DocTool
          look="mode"
          icon="page"
          menu
          label={t("docs.mode")}
          onClick={(e) => openBelow(e, [...modes(), ...props.items()])}
        />
      </DocGroup>
      {back && (
        <DocGroup>
          <DocTool look="words" label={t(`docs.${back}`)} text={t(`docs.${back}`)} onClick={() => onPick(back)} />
        </DocGroup>
      )}
    </>
  )
}

export function DocTrail(props: {
  doc: TextDoc
  writing: boolean
  followers: ReactNode
  onNote?: () => void
  onSend: () => void
  onShare: () => void
}) {
  const { doc, writing, followers, onNote, onSend, onShare } = props
  const note = useSaveNote(doc)
  const narrow = useNarrow()
  return (
    <>
      {writing && note && !note.tone && (
        <span className={DOC_ROOMY}>
          <DocGroup>
            <span className={DOC_STATE}>
              <SaveNote doc={doc} />
            </span>
          </DocGroup>
        </span>
      )}
      <span className={onNote ? DOC_FITS : DOC_ROOMY}>
        <DocGroup>
          {onNote && <DocTool icon="message" label={t("docNotes.actionTitle")} onClick={onNote} />}
          <span className={DOC_ROOMY}>
            <DocTool icon="send" label={t("docs.mention")} onClick={onSend} />
            {!narrow && followers}
          </span>
        </DocGroup>
      </span>
      <span className={DOC_ROOMY}>
        <DocGroup>
          <DocTool look="words" icon="share" label={t("docs.share")} text={t("docs.shareShort")} onClick={onShare} />
        </DocGroup>
      </span>
    </>
  )
}

export function SaveAlert({ doc }: { doc: TextDoc }) {
  return useSaveNote(doc)?.tone ? (
    <div className={DOC_ALERT}>
      <SaveNote doc={doc} />
    </div>
  ) : null
}

export const DocBelow = ({ lead, trail, children }: { lead?: ReactNode; trail?: ReactNode; children: ReactNode }) => (
  <div className={DOC_BELOW}>
    <DocTop trail={trail}>{lead}</DocTop>
    {children}
  </div>
)
