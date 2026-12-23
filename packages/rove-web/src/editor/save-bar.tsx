import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { t, useLocale } from "../i18n/index.ts"
import { useStore } from "../store.ts"
import { dialog, toast } from "../ui.ts"
import { SAVE_NOTE } from "../ui/controls/editor.ts"
import { PANEL_BANNER } from "../ui/shell/panel.ts"
import { CompareDialog } from "./lazy-editor.ts"
import { type TextDoc, unsaved, withKept } from "./text-doc.ts"

export function SaveNote({ doc }: { doc: TextDoc }) {
  useLocale()
  const s = useStore(doc.state)
  const unstored = useStore(doc.unstored).has(doc.slot) && unsaved(s)
  if (s.phase !== "ready" || ((s.conflict || s.locked) && !s.error && !unstored)) return null
  const text = unstored
    ? t("editor.unstored")
    : s.error
      ? t(s.conflict ? "editor.notSaved" : "editor.failed", { error: s.error })
      : s.held
        ? t("editor.held")
        : unsaved(s)
          ? t("editor.saving")
          : t("editor.saved")
  return (
    <output className={SAVE_NOTE} data-tone={s.error || unstored ? "error" : undefined} title={text}>
      {text}
    </output>
  )
}

export function ConflictBar({ doc }: { doc: TextDoc }) {
  useLocale()
  const state = useStore(doc.state)
  const { conflict, text, saving, locked } = state
  if (!conflict && locked && unsaved(state))
    return (
      <Arrive fresh plain leave={() => true}>
        <div className={PANEL_BANNER} role="alert" data-text-locked="">
          <span>{t("editor.locked")}</span>
          <Button size="sm" disabled={saving} onClick={() => void doc.saveAnyway()}>
            {t("editor.saveAnyway")}
          </Button>
        </div>
      </Arrive>
    )
  if (!conflict) return null
  const { disk } = conflict
  const reload = () => {
    const before = doc.reload()
    if (before) toast(t("editor.reloaded"), "info", { label: t("editor.undo"), run: () => doc.undoReload(before) })
  }
  return (
    <Arrive fresh plain leave={() => true}>
      <div className={PANEL_BANNER} role="alert" data-text-conflict="">
        <span>{withKept(t(disk ? "editor.conflict" : "editor.conflictGone"), conflict.kept)}</span>
        <div className="flex flex-wrap gap-1.5">
          {disk && !disk.readOnly && (
            <Button
              size="sm"
              onClick={() => dialog.set(<CompareDialog name={doc.source.name} disk={disk.text} mine={text} />)}
            >
              {t("editor.compare")}
            </Button>
          )}
          <Button size="sm" onClick={reload}>
            {t(disk ? "editor.reload" : "editor.discard")}
          </Button>
          {!disk?.readOnly && (
            <Button size="sm" disabled={saving} onClick={() => void doc.overwrite()}>
              {t(disk ? "editor.overwrite" : "editor.recreate")}
            </Button>
          )}
          {disk && !disk.readOnly && (
            <Button size="sm" title={t("editor.keepHint")} onClick={() => doc.keepMine()}>
              {t("editor.keep")}
            </Button>
          )}
        </div>
      </div>
    </Arrive>
  )
}
