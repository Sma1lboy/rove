import type { ReactNode } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { addToMessage } from "../docs/doc-actions.tsx"
import type { SourceTools } from "../editor/editor-tools.tsx"
import { SaveNote, useSaveNote } from "../editor/save-bar.tsx"
import type { TextDoc } from "../editor/text-doc.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import type { MenuItem } from "../ui.ts"
import { DocGroup, DocTool, DocTop, openBelow } from "../ui/controls/doc-bar.tsx"
import { DOC_BELOW, DOC_FITS, DOC_GROUP_NAME, DOC_PAPER, DOC_ROOMY, DOC_STATE } from "../ui/controls/doc-paper.ts"
import { copy } from "../ui/copy-text.ts"

export interface FileHeadProps {
  readonly model: AppModel
  readonly task: TaskRow
  readonly path: string
  readonly face?: { readonly drawn: boolean; readonly page: boolean; readonly flip: () => void } | undefined
  readonly items: readonly MenuItem[]
}

function Saved({ doc }: { doc: TextDoc }) {
  const note = useSaveNote(doc)
  return note && !note.tone ? (
    <span className={DOC_FITS}>
      <DocGroup>
        <span className={DOC_STATE}>
          <SaveNote doc={doc} />
        </span>
      </DocGroup>
    </span>
  ) : null
}

export function FileHead(
  props: FileHeadProps & { doc?: TextDoc; tools?: SourceTools | null; onNote?: () => void; onSend?: () => void },
) {
  useLocale()
  const { model, task, path, face, items, doc, tools, onNote, onSend } = props
  const name = path.slice(path.lastIndexOf("/") + 1)
  const menu = (): MenuItem[] => [
    ...(tools?.canUndo ? [{ label: t("rich.undo"), section: "edit", run: tools.undo }] : []),
    ...(tools?.canRedo ? [{ label: t("rich.redo"), section: "edit", run: tools.redo }] : []),
    ...(tools ? [{ label: t("editor.findReplace"), section: "edit", run: tools.find }] : []),
    ...items,
    { label: t("docs.mention"), section: "file", run: () => void addToMessage(model, task, `${path} `, true) },
    { label: t("docs.copyPath"), section: "file", run: () => void copy(path, name) },
  ]
  const other = face && t(face.drawn ? "artifact.source" : "artifact.preview")
  return (
    <DocTop
      trail={
        <>
          {doc && <Saved doc={doc} />}
          {onNote && (
            <span className={DOC_ROOMY}>
              <DocGroup>
                <DocTool icon="message" label={t("docNotes.actionTitle")} onClick={onNote} />
                <DocTool icon="send" label={t("docs.mention")} onClick={onSend} />
              </DocGroup>
            </span>
          )}
          {face && other && (
            <DocGroup>
              <DocTool
                look="words"
                icon={face.page ? "world" : face.drawn ? "code" : "eye"}
                label={other}
                text={other}
                onClick={face.flip}
              />
            </DocGroup>
          )}
        </>
      }
    >
      <div className={DOC_GROUP_NAME}>
        <DocTool look="words" icon="file" menu label={name} text={name} onClick={(e) => openBelow(e, menu())} />
      </div>
    </DocTop>
  )
}

export const FilePaper = ({ children }: { children: ReactNode }) => (
  <div className={`${DOC_PAPER} [--syntax-comment:var(--doc-quiet)]`} data-file-paper="">
    {children}
  </div>
)

export const FileBelow = ({ children }: { children: ReactNode }) => <div className={DOC_BELOW}>{children}</div>
