import { PREFIX_KEY_ID, type Recording } from "@sma1lboy/rove-client/keys/chord-recorder.ts"
import { editableBindings } from "@sma1lboy/rove-client/keys/editable-bindings.ts"
import { groupBindings } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { recordSlotLabels } from "@sma1lboy/rove-client/keys/keymap-overrides.ts"
import { macDesktopStoredChord } from "@sma1lboy/rove-client/keys/mac-desktop-keys.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Keycap } from "@sma1lboy/rove-ui/keycap.tsx"
import { Group, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { type ReactNode, useEffect, useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { MAC_DESKTOP } from "../browser/desktop-browser.ts"
import { t } from "../i18n/index.ts"
import { recordPress } from "../keys/chord.ts"
import { actionDesc, categoryName } from "../keys/keymap-text.ts"
import { type UserKeys, loadUserKeys, userKeys, withUserKeysChange } from "../keys/user-keys.ts"
import { toast } from "../ui.ts"
import { ts } from "./settings-copy.ts"

const TERMINAL_ONLY: ReadonlySet<string> = new Set(["app.quit", "view.redraw"])
const GROUPS = groupBindings(editableBindings().filter((binding) => !TERMINAL_ONLY.has(binding.id)))

type Keys = readonly string[] | "default"
type Change = { direct?: Keys; prefix?: Keys }

export interface BindingEditor {
  readonly recording: Recording | null
  readonly notice: { id: string; lines: readonly string[] } | null
  record(id: string): void
  cancel(): void
  save(id: string, change: Change): void
}

export function useBindingEditor(client: BridgeClient): BindingEditor {
  const [recording, setRecording] = useState<Recording | null>(null)
  const [notice, setNotice] = useState<BindingEditor["notice"]>(null)
  const live = useRef(recording)
  live.current = recording

  const save = async (id: string, change: Change) => {
    const before = userKeys.get()
    userKeys.set(withUserKeysChange(before, id, change))
    try {
      /* act-ok: 1 recorded binding shows at once */
      const saved = await client.request<{ lines: string[] }>("keybindings.set", { id, ...change })
      setNotice({ id, lines: saved.lines })
      await loadUserKeys(client)
    } catch (err) {
      userKeys.set(before)
      toast(errorText(err), "error")
    }
  }
  const saveNow = useRef(save)
  saveNow.current = save

  const active = recording !== null
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      const now = live.current
      if (!now || ["Control", "Shift", "Alt", "Meta"].includes(e.key)) return
      const prefixStrokes = now.id === PREFIX_KEY_ID ? [] : userKeys.get().prefix.firstStrokes
      const step = recordPress(now, e, prefixStrokes)
      if (step.kind === "refused") return setNotice({ id: now.id, lines: [t("keys.refused", { keys: step.keys })] })
      setNotice(null)
      if (step.kind === "more") return setRecording(step.recording)
      setRecording(null)
      if (step.kind !== "done") return
      const shared = MAC_DESKTOP && step.mode === "direct" && now.id !== PREFIX_KEY_ID
      void saveNow.current(now.id, { [step.mode]: shared ? step.keys.map(macDesktopStoredChord) : step.keys })
    }
    window.addEventListener("keydown", onKey, { capture: true })
    return () => window.removeEventListener("keydown", onKey, { capture: true })
  }, [active])

  return {
    recording,
    notice,
    record: (id) => {
      setNotice(null)
      setRecording({ id, slots: Math.max(1, recordSlotLabels(id).length), got: [], prefixArmed: false })
    },
    cancel: () => {
      setNotice(null)
      setRecording(null)
    },
    save: (id, change) => void save(id, change),
  }
}

function prompt(now: Recording, prefixName: string): string {
  if (now.prefixArmed) return ts("keybindings.recordingPrefix", { prefix: prefixName })
  const slot = recordSlotLabels(now.id)[now.got.length]
  return slot ? ts("keybindings.recordingSlot", { slot }) : ts("keybindings.recording")
}

export function BindingCaps(props: {
  editor: BindingEditor
  id: string
  name: string
  direct: readonly string[]
  prefix?: readonly string[]
  prefixName: string
  changed: boolean
}) {
  const { editor, id } = props
  const record = () => editor.record(id)
  const label = t("keys.recordFor", { name: props.name })
  if (editor.recording?.id === id) {
    return (
      <Keycap tone="active" label={label} onPress={editor.cancel}>
        {prompt(editor.recording, props.prefixName)}
      </Keycap>
    )
  }
  const tone = props.changed ? "changed" : "idle"
  const justSaved = editor.notice?.id === id
  const prefix = props.prefix ?? []
  if (props.direct.length === 0 && prefix.length === 0) {
    return (
      <Keycap tone="empty" label={label} onPress={record}>
        {ts("keybindings.unbound")}
      </Keycap>
    )
  }
  return (
    <>
      {props.direct.length > 0 && (
        <Keycap
          tone={tone}
          label={label}
          onPress={record}
          onRemove={() => editor.save(id, { direct: [] })}
          removeLabel={t("keys.removeFor", { name: props.name })}
          removeShown={justSaved}
        >
          {props.direct.join(" / ")}
        </Keycap>
      )}
      {prefix.length > 0 && (
        <Keycap
          tone={tone}
          label={label}
          onPress={record}
          onRemove={() => editor.save(id, { prefix: [] })}
          removeLabel={t("keys.removeFor", { name: props.name })}
          removeShown={justSaved}
        >
          {prefix.map((stroke) => `${props.prefixName} ${stroke}`).join(" / ")}
        </Keycap>
      )}
    </>
  )
}

export function bindingHint(editor: BindingEditor, id: string, defaults: string | null, fallback?: string): ReactNode {
  const lines = editor.notice?.id === id ? editor.notice.lines : []
  if (lines.length > 0) return <span className="text-warning">{lines.join(" ")}</span>
  if (defaults === null) return fallback
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      {ts("keybindings.defaultKeys", { keys: defaults })}
      <Button hit="tight" onClick={() => editor.save(id, { direct: "default", prefix: "default" })}>
        {t("keys.reset")}
      </Button>
    </span>
  )
}

export function BindingRows({ editor, keys }: { editor: BindingEditor; keys: UserKeys }) {
  const prefixName = keys.prefix.key ?? ts("keybindings.prefixDisabled")
  const spelled = (direct: readonly string[], prefix: readonly string[] = []) =>
    [...direct, ...prefix.map((stroke) => `${prefixName} ${stroke}`)].join(" / ")
  return (
    <>
      {GROUPS.map((group) => (
        <Group key={group.category} title={categoryName(group.category)}>
          {group.rows.map((binding) => {
            const mine = keys.rows.find((candidate) => candidate.id === binding.id)
            const name = actionDesc(binding.id)
            return (
              <Row
                key={binding.id}
                settingId={`keys.binding:${binding.id}`}
                label={name}
                hint={bindingHint(editor, binding.id, mine ? spelled(binding.keys, binding.prefixKeys) : null)}
              >
                <BindingCaps
                  editor={editor}
                  id={binding.id}
                  name={name}
                  direct={mine?.keys ?? binding.keys}
                  prefix={mine ? mine.prefixKeys : binding.prefixKeys}
                  prefixName={prefixName}
                  changed={mine !== undefined}
                />
              </Row>
            )
          })}
        </Group>
      ))}
    </>
  )
}
