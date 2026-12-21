import { PREFIX_KEY_ID } from "@sma1lboy/rove-client/keys/chord-recorder.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Group, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import { DEFAULT_USER_KEYS, loadUserKeys, userKeys } from "../keys/user-keys.ts"
import type { AppModel } from "../model.ts"
import { askAgent } from "../sessions/ask-agent.ts"
import { useStore } from "../store.ts"
import { Choice } from "../ui/controls/settings-rows.tsx"
import { setPref, usePrefs } from "./prefs.ts"
import { ts } from "./settings-copy.ts"
import { BindingCaps, BindingRows, bindingHint, useBindingEditor } from "./settings-keys-editor.tsx"

export function KeysSection({ model }: { model: AppModel }) {
  const { client } = model
  const { prefs } = usePrefs()
  const keys = useStore(userKeys)
  const [askFailed, setAskFailed] = useState(false)
  useEffect(() => void loadUserKeys(client), [client])
  const prefix = keys.prefix.key ?? ts("keybindings.prefixDisabled")
  const editor = useBindingEditor(client)
  const defaultPrefix = DEFAULT_USER_KEYS.prefix.firstStrokes
  const prefixChanged = keys.prefix.firstStrokes.join() !== defaultPrefix.join()
  return (
    <>
      <Group hint={t("keys.editHint")}>
        <Choice
          settingId="keys.tapPresentation"
          label={ts("keybindings.tapPresentation")}
          hint={ts("keybindings.tapPresentationHint")}
          value={prefs.prefixTap}
          picks={[
            { value: "local", label: ts("keybindings.tapPresentationLocal") },
            { value: "guide", label: ts("keybindings.tapPresentationGuide") },
          ]}
          onPick={(next) => void setPref(client, "prefixTap", next)}
        />
        <Row
          settingId="keys.prefix"
          label={ts("keybindings.prefixTitle", { prefix })}
          hint={bindingHint(
            editor,
            PREFIX_KEY_ID,
            prefixChanged ? defaultPrefix.join(" / ") : null,
            ts("keybindings.prefixHint", { prefix, timeout: keys.prefix.timeoutMs }),
          )}
        >
          <BindingCaps
            editor={editor}
            id={PREFIX_KEY_ID}
            name={ts("keybindings.prefixKey")}
            direct={keys.prefix.firstStrokes}
            prefixName={prefix}
            changed={prefixChanged}
          />
        </Row>
      </Group>
      {keys.warnings.length > 0 && (
        <Group title={ts("keybindings.warnings")}>
          {keys.warnings.map((w) => (
            <Row key={w} label={<span className="text-warning">{w}</span>} />
          ))}
        </Group>
      )}
      <BindingRows editor={editor} keys={keys} />
      {keys.mods.length > 0 && (
        <Group title={t("keys.modChords")}>
          {keys.mods.map((p) => (
            <Row
              key={p.chord}
              label={<span className="font-mono">{p.chord}</span>}
              hint={<span className="font-mono">{`${p.kind}:${p.target}`}</span>}
            />
          ))}
        </Group>
      )}
      <Group settingId="keys.configFile" title={ts("keybindings.configFile")} hint={t("prefs.keysYaml")}>
        <Row
          label={
            <span data-full className="font-mono wrap-anywhere">
              {keys.path}
            </span>
          }
          hint={
            <>
              {!keys.exists && <span className="block">{ts("keybindings.notCreated")}</span>}
              {askFailed ? t("keys.agentFailed") : t("keys.agentHint")}
            </>
          }
        >
          <Button
            onClick={() => {
              setAskFailed(false)
              askAgent(model, t("keys.agentPrompt", { path: keys.path })).catch(() => setAskFailed(true))
            }}
          >
            {t("keys.agent")}
          </Button>
        </Row>
      </Group>
    </>
  )
}
