import { Group, IntRow, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { SnapshotGroup } from "../desktop/desktop-snapshot.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { phoneChatFirst, setPhoneChatFirst } from "../panels/phone-chat-first.ts"
import { relayed } from "../relay/relay-transport.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { coverEngineInput, setCoverEngineInput } from "../terminal/composer/input-cover.ts"
import { hasDesktopTerminal, nativeGhosttyPref, setNativeGhosttyPref } from "../terminal/desktop/desktop-terminal.ts"
import { toast } from "../ui.ts"
import { Choice, TextRow } from "../ui/controls/settings-rows.tsx"
import { type PrefKey, type Prefs, choicesOf, setPref, usePrefs } from "./prefs.ts"
import { ts } from "./settings-copy.ts"

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "zh", label: "中文" },
] as const

const WORKTREE_LABEL = {
  default: "general.worktreeKindDefault",
  nextToProject: "general.worktreeKindNext",
  custom: "general.worktreeKindCustom",
} as const

const TERM_ENGINES: readonly Prefs["termEngine"][] = ["ghostty", "xterm"]

export function pickWorktreeBase(
  client: BridgeClient,
  next: Prefs["worktreeBase"],
  prefs: Pick<Prefs, "worktreeCustom">,
  openCustom: (open: boolean) => void,
) {
  const unset = next === "custom" && !prefs.worktreeCustom
  openCustom(unset)
  if (!unset) void setPref(client, "worktreeBase", next)
}

function textPrefError(key: "worktreeCustom" | "shell", err: unknown): string {
  const setting = t(key === "worktreeCustom" ? "settings.general.worktreeCustom" : "settings.general.shell")
  const reason = t(
    key === "worktreeCustom" ? "settings.general.worktreeCustomInvalid" : "settings.general.shellInvalid",
    { setting },
  )
  return err instanceof BridgeRequestError && err.code !== "BAD_ARGS" ? err.message : reason
}

export function commitWorktreeCustom(client: BridgeClient, next: string, closeCustom: () => void) {
  if (!next) closeCustom()
  void setPref(client, "worktreeCustom", next, {
    optimistic: false,
    onError: (err) => toast(textPrefError("worktreeCustom", err), "error"),
  })
}

export function GeneralSection({ model }: { model: AppModel }) {
  const { client } = model
  const state = usePrefs()
  const { prefs, info } = state
  const set = <K extends PrefKey>(key: K, value: Prefs[K]) => void setPref(client, key, value)
  const commitShell = (value: string) =>
    void setPref(client, "shell", value, {
      optimistic: false,
      onError: (err) => toast(textPrefError("shell", err), "error"),
    })
  const [customOpen, setCustomOpen] = useState(false)
  const custom = prefs.worktreeBase === "custom" || customOpen
  const kinds: Prefs["worktreeBase"][] = ["default", "nextToProject", "custom"]
  const worktreeKinds = kinds.map((value) => ({ value, label: ts(WORKTREE_LABEL[value]) }))
  return (
    <>
      <Group title={t("settings.general.groupInterface")}>
        <Choice
          settingId="general.language"
          label={ts("general.language")}
          value={prefs.locale}
          picks={LANGUAGES}
          onPick={(next) => set("locale", next)}
        />
        <Choice
          settingId="general.tabStrip"
          label={t("settings.general.tabStrip")}
          value={prefs.tabStrip}
          picks={(choicesOf(state, "tabStrip") as Prefs["tabStrip"][]).map((value) => ({
            value,
            label: ts(`general.tabStripMode.${value}`),
          }))}
          onPick={(next) => set("tabStrip", next)}
        />
        <ChatFirstRow model={model} />
        <Toggle
          settingId="general.autoContinue"
          label={ts("general.autoContinueShow")}
          hint={ts("general.autoContinueHint")}
          checked={prefs.autoContinue}
          onChange={(next) => set("autoContinue", next)}
        />
      </Group>
      <Group title={t("settings.general.groupFiles")}>
        <Choice
          settingId="general.worktree"
          label={ts("general.worktree")}
          value={custom ? "custom" : prefs.worktreeBase}
          picks={worktreeKinds}
          onPick={(next) => pickWorktreeBase(client, next, prefs, setCustomOpen)}
        />
        {custom && (
          <TextRow
            settingId="general.worktreeCustom"
            label={t("settings.general.worktreeCustom")}
            hint={t("settings.general.worktreeCustomNote")}
            placeholder="~/worktrees"
            clearLabel={t("settings.general.clearField")}
            value={prefs.worktreeCustom}
            onCommit={(next) => commitWorktreeCustom(client, next, () => setCustomOpen(false))}
          />
        )}
      </Group>
      <Group title={t("settings.general.groupTerminal")} hint={ts("general.terminalHint")}>
        <TextRow
          settingId="general.shell"
          label={t("settings.general.shell")}
          hint={t("settings.general.shellNote")}
          placeholder={
            info.shellDefault ? t("settings.general.shellPlaceholder", { shell: info.shellDefault }) : undefined
          }
          clearLabel={t("settings.general.clearField")}
          value={prefs.shell}
          suggest={info.shells}
          onCommit={commitShell}
        />
        <ScrollbackRow client={client} />
        <Choice<Prefs["termEngine"]>
          settingId="general.termEngine"
          label={t("settings.general.termEngine")}
          hint={relayed ? t("settings.general.termEngineRelay") : undefined}
          value={prefs.termEngine}
          picks={TERM_ENGINES.map((value) => ({
            value,
            label: t(`settings.general.termEngine_${value}`),
          }))}
          onPick={(next) => set("termEngine", next)}
        />
        {hasDesktopTerminal() && <NativeTerminalRow />}
        <CoverInputRow />
      </Group>
      <SnapshotGroup />
    </>
  )
}

function ChatFirstRow({ model }: { model: AppModel }) {
  const on = useStore(phoneChatFirst)
  if (!useNarrow()) return null
  return (
    <Toggle
      settingId="general.phoneChatFirst"
      label={t("settings.general.phoneChatFirst")}
      hint={t("settings.general.phoneChatFirstNote")}
      checked={on}
      onChange={(next) => setPhoneChatFirst(model, next)}
    />
  )
}

function CoverInputRow() {
  const on = useStore(coverEngineInput)
  if (!useNarrow()) return null
  return (
    <Toggle
      settingId="general.coverEngineInput"
      label={t("settings.general.coverEngineInput")}
      hint={t("settings.general.coverEngineInputNote")}
      checked={on}
      onChange={setCoverEngineInput}
    />
  )
}

function NativeTerminalRow() {
  const enabled = useStore(nativeGhosttyPref)
  return (
    <Toggle
      settingId="general.nativeTerminal"
      label={t("settings.general.nativeTerminal")}
      hint={t("settings.general.nativeTerminalNote")}
      checked={enabled}
      onChange={setNativeGhosttyPref}
    />
  )
}

function ScrollbackRow({ client }: { client: BridgeClient }) {
  const state = usePrefs()
  const range = state.options.scrollbackRows
  const bounds = range && "min" in range ? range : { min: 100, max: 100000 }
  return (
    <IntRow
      settingId="general.scrollback"
      label={t("settings.general.scrollback")}
      hint={ts("general.scrollbackRowHint")}
      ariaLabel={ts("general.scrollbackTitle")}
      value={state.prefs.scrollbackRows}
      min={bounds.min}
      max={bounds.max}
      step={100}
      onCommit={(rows) => void setPref(client, "scrollbackRows", rows)}
    />
  )
}
