"use client"
import { SHOWCASE_COPY } from "@/components/showcase/copy"
import { useLang } from "@/lib/use-lang"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"
import type { IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { Choice, Group, IntRow, ReadOnlyRow, Row, TextRow, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { type ReactNode, useState } from "react"

const SECTIONS = [
  ["general", "settings"],
  ["look", "palette"],
  ["agents", "robot"],
  ["account", "shield-lock"],
] as const satisfies readonly (readonly [string, IconName])[]
type SectionId = (typeof SECTIONS)[number][0]

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "antigravity", label: "Antigravity" },
  { value: "opencode", label: "OpenCode" },
  { value: "gemini", label: "Gemini" },
] as const
const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "zh", label: "中文" },
] as const

function General() {
  const { lang } = useLang()
  const all = SHOWCASE_COPY[lang]
  const t = all.settings
  const [name, setName] = useState("rove")
  const [language, setLanguage] = useState<string>("en")
  const [notify, setNotify] = useState(true)
  const [sound, setSound] = useState(false)
  const [updates, setUpdates] = useState(true)
  return (
    <>
      <Group title={t.workspace}>
        <TextRow
          settingId="show-name"
          label={t.name}
          hint={t.nameHint}
          clearLabel={all.clear}
          value={name}
          onCommit={setName}
        />
        <Choice label={t.language} value={language} picks={LANGUAGES} onPick={setLanguage} />
        <ReadOnlyRow label={t.folder} value="~/code/rove" note={t.folderNote} />
      </Group>
      <Group title={t.notifications} hint={t.notificationsHint}>
        <Toggle label={t.notifyDone} checked={notify} onChange={setNotify} />
        <Toggle
          label={t.sound}
          hint={t.soundHint}
          checked={sound}
          disabled={!notify}
          onChange={setSound}
        />
        <Toggle label={t.updates} checked={updates} onChange={setUpdates} />
      </Group>
    </>
  )
}

function Look() {
  const { lang } = useLang()
  const t = SHOWCASE_COPY[lang].settings
  const [theme, setTheme] = useState<string>("system")
  const [rows, setRows] = useState<string>("roomy")
  const [size, setSize] = useState(13)
  const [motion, setMotion] = useState(true)
  const themes = [
    { value: "system", label: t.system },
    { value: "light", label: t.light },
    { value: "dark", label: t.dark },
  ]
  const density = [
    { value: "roomy", label: t.roomy },
    { value: "tight", label: t.tight },
  ]
  return (
    <Group title={t.look}>
      <Choice label={t.theme} value={theme} picks={themes} onPick={setTheme} />
      <Choice label={t.rows} hint={t.rowsHint} value={rows} picks={density} onPick={setRows} />
      <IntRow settingId="show-font-size" label={t.fontSize} value={size} min={10} max={24} onCommit={setSize} />
      <Toggle
        label={t.motion}
        hint={t.motionHint}
        checked={motion}
        onChange={setMotion}
      />
    </Group>
  )
}

function Agents() {
  const { lang } = useLang()
  const all = SHOWCASE_COPY[lang]
  const t = all.settings
  const [engine, setEngine] = useState<string>("claude")
  const [parallel, setParallel] = useState(4)
  const [approve, setApprove] = useState(false)
  const [prompt, setPrompt] = useState(t.promptValue)
  return (
    <Group title={t.agents} hint={t.agentsHint}>
      <Choice label={t.defaultEngine} value={engine} picks={ENGINES} onPick={setEngine} />
      <IntRow
        settingId="show-parallel"
        label={t.parallel}
        hint={t.parallelHint}
        value={parallel}
        min={1}
        max={16}
        onCommit={setParallel}
      />
      <Toggle
        label={t.approve}
        hint={t.approveHint}
        checked={approve}
        onChange={setApprove}
      />
      <TextRow
        settingId="show-prompt"
        label={t.prompt}
        placeholder={t.nothing}
        clearLabel={all.clear}
        value={prompt}
        onCommit={setPrompt}
      />
    </Group>
  )
}

function Account() {
  const { lang, t: { site: c } } = useLang()
  const t = SHOWCASE_COPY[lang].settings
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Group title={t.account}>
        <ReadOnlyRow label={t.signedIn} value="ada@example.com" />
        <ReadOnlyRow label={t.plan} value={t.planValue} note={t.planNote} />
      </Group>
      <Group title={t.danger}>
        <Row label={t.wipe} hint={t.wipeHint} stack={asking}>
          {asking ? (
            <ConfirmInline
              title={t.wipeTitle}
              body={t.wipeBody}
              action={t.wipeAction}
              cancelLabel={c.cancel}
              busy={busy}
              onCancel={() => setAsking(false)}
              onConfirm={() => {
                setBusy(true)
                setTimeout(() => {
                  setBusy(false)
                  setAsking(false)
                  showToast({ id: "wipe", tone: "success", text: t.wiped })
                }, 900)
              }}
            />
          ) : (
            <Button tone="dangerQuiet" onClick={() => setAsking(true)}>
              {t.wipeAsk}
            </Button>
          )}
        </Row>
      </Group>
    </>
  )
}

const PANES: Record<SectionId, () => ReactNode> = { general: General, look: Look, agents: Agents, account: Account }

export function SettingsPage() {
  const { lang, t: { site: c } } = useLang()
  const t = SHOWCASE_COPY[lang].settings
  const [section, setSection] = useState<SectionId>("general")
  const sections = SECTIONS.map(([id, icon]) => ({ id, icon, label: t[id] }))
  const Pane = PANES[section]
  return (
    <div className="flex h-dvh min-h-0 flex-col bg-canvas text-body text-foreground">
      <header className="mx-auto flex w-full max-w-240 flex-none flex-col gap-1 px-6 pt-6 pb-4 w-narrow:px-4 w-narrow:pt-4">
        <h1 className="font-semibold text-2xl tracking-tight">{c.settings}</h1>
        <p className="text-muted-foreground">{t.lead}</p>
      </header>
      <div className="mx-auto flex min-h-0 w-full max-w-240 flex-1 gap-6 px-6 max-md:flex-col max-md:gap-4 w-narrow:px-4">
        <nav aria-label={t.sections} className="flex w-48 flex-none flex-col gap-0.5 max-md:hidden">
          {sections.map((each) => (
            <NavRow key={each.id} icon={each.icon} active={section === each.id} onSelect={() => setSection(each.id)}>
              {each.label}
            </NavRow>
          ))}
        </nav>
        <div className="flex-none md:hidden">
          <Tabs label={t.sections} full tabs={sections} value={section} onChange={setSection} />
        </div>
        <div key={section} className="flex min-h-0 min-w-0 flex-1 flex-col gap-6 overflow-y-auto pb-6 scrollbar-none motion-safe:animate-rise-in">
          <Pane />
        </div>
      </div>
    </div>
  )
}
