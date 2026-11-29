/**
 * Settings → Appearance → Theme as small tiles: each one a miniature window in that theme's own colours.
 * Plain themes and theme packages share the grid; a package is tagged, and its errors show under it.
 * Pointing at a tile (or focusing it) paints the whole page in that theme; leaving the grid puts the
 * saved one back, and a click saves it. Detected local terminal configs (Ghostty, Kitty, Alacritty,
 * WezTerm) appear for one-click import/sync with the same live preview. Behind a disclosure, the
 * rove.run themes not yet installed: the same preview, and a click installs one (`theme.install`, as
 * `rove theme add`) and switches to it. Last, a Scratch session whose agent is asked to write a new
 * theme into the themes directory; it shows here on reopening.
 * Inline colours are the point here: every card shows a different theme.
 */

import { type ReactNode, useEffect, useState } from "react"
import { askAgent } from "./ask-agent.ts"
import { t } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { type Mode, type PreviewTheme, themePreview } from "./prefs-theme.ts"
import { type ThemeEntry, loadPrefs, setPref } from "./prefs.ts"
import { Row } from "./settings-rows.tsx"
import { createStore, useStore } from "./store.ts"
import { useThemePackages } from "./theme-package/runtime.ts"
import { ThemePackageNotes } from "./theme-package/settings-errors.tsx"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import {
  SETTINGS_NAV_CHEVRON,
  SETTINGS_NOTE,
  THEME_BROWSE_PHONE,
  THEME_CARD_NAME,
  THEME_GRID,
  THEME_GROUP_LABEL,
  THEME_SWATCH,
  THEME_SWATCH_BAR,
  THEME_SWATCH_DOT,
  THEME_SWATCH_DOTS,
  THEME_SWATCH_PANE,
  THEME_SWATCH_RAIL,
  themeCardClass,
} from "./ui/settings.ts"

interface HostedTheme extends PreviewTheme {
  readonly installed: boolean
  /** A theme package: its layout and components come with it. */
  readonly package?: boolean
  readonly description?: string
}

interface TerminalTheme extends PreviewTheme {
  readonly id: string
  readonly label: string
  readonly configPath: string
  readonly sourceTheme?: string
  readonly installed: boolean
}

/** `theme.hosted`: the catalogue and the themes directory (`null` from a bridge that predates it). */
interface Hosted {
  readonly themes: readonly HostedTheme[]
  readonly dir: string | null
}

/** Kept for the page's life so reopening Settings draws the catalogue at once; `null` until asked. */
const hostedStore = createStore<Hosted | null>(null)

function Swatch({ theme, mode }: { theme: PreviewTheme; mode: Mode }) {
  const p = theme[mode]
  const bar = (color: string | undefined, width: string) => ({ background: color, width })
  return (
    <span className={THEME_SWATCH} style={{ background: p.background, borderColor: p.border }} aria-hidden>
      <span className={THEME_SWATCH_RAIL} style={{ background: p.backgroundPanel }}>
        <span className={THEME_SWATCH_BAR} style={bar(p.primary, "70%")} />
        <span className={THEME_SWATCH_BAR} style={bar(p.textMuted, "85%")} />
        <span className={THEME_SWATCH_BAR} style={bar(p.textMuted, "55%")} />
      </span>
      <span className={THEME_SWATCH_PANE}>
        <span className={THEME_SWATCH_BAR} style={bar(p.text, "90%")} />
        <span className={THEME_SWATCH_BAR} style={bar(p.textMuted, "65%")} />
        <span className={THEME_SWATCH_BAR} style={bar(p.accent ?? p.primary, "40%")} />
        <span className={THEME_SWATCH_DOTS}>
          {[p.success, p.warning, p.error, p.info].map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: four fixed slots
            <span key={i} className={THEME_SWATCH_DOT} style={{ background: c }} />
          ))}
        </span>
      </span>
    </span>
  )
}

function Card(props: {
  theme: PreviewTheme
  label?: string
  title?: string
  mode: Mode
  active: boolean
  tag?: string
  onClick: () => void
}) {
  return (
    <Button
      variant="card"
      title={props.title}
      aria-pressed={props.active}
      className={themeCardClass(props.active)}
      onMouseEnter={() => themePreview.set(props.theme)}
      onFocus={() => themePreview.set(props.theme)}
      onClick={props.onClick}
    >
      <Swatch theme={props.theme} mode={props.mode} />
      <span className={THEME_CARD_NAME}>
        <span className="truncate text-ink">{props.label ?? props.theme.name}</span>
        {props.tag && <span className="text-subtle">{props.tag}</span>}
      </span>
    </Button>
  )
}

/** Leaving the grid (pointer or keyboard focus) drops the preview. */
function Grid({ children }: { children: ReactNode }) {
  return (
    <div
      className={THEME_GRID}
      onMouseLeave={() => themePreview.set(null)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) themePreview.set(null)
      }}
    >
      {children}
    </div>
  )
}

export function ThemeGallery(props: {
  model: AppModel
  label: string
  themes: readonly ThemeEntry[]
  value: string
  mode: Mode
}) {
  const { model } = props
  const { client } = model
  const hosted = useStore(hostedStore)
  const [terminals, setTerminals] = useState<readonly TerminalTheme[]>([])
  const [installing, setInstalling] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [importing, setImporting] = useState<string | null>(null)
  const [importFailed, setImportFailed] = useState<string | null>(null)
  const [askFailed, setAskFailed] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const narrow = useNarrow()
  const packages = new Map(useThemePackages().packs.map((p) => [p.id, p]))
  // A preview must not outlive the page: leaving Settings mid-hover would keep painting it.
  useEffect(() => () => themePreview.set(null), [])
  // A theme written under themes/ while the page kept focus (an agent's, a hand edit) shows on reopening.
  useEffect(() => void loadPrefs(client).catch(() => undefined), [client])
  useEffect(() => {
    let active = true
    client.request<{ terminals: readonly TerminalTheme[] }>("theme.terminals").then(
      (reply) => {
        if (active) setTerminals(reply.terminals)
      },
      () => {
        if (active) setTerminals([])
      },
    )
    return () => {
      active = false
    }
  }, [client])
  useEffect(() => {
    if (hostedStore.get() !== null) return
    client.request<Hosted>("theme.hosted").then(
      (reply) => hostedStore.set(reply),
      () => hostedStore.set({ themes: [], dir: null }),
    )
  }, [client])

  const askForTheme = (dir: string) => {
    setAskFailed(false)
    askAgent(model, t("prefs.themeAgentPrompt", { dir })).catch(() => setAskFailed(true))
  }

  const dir = hosted?.dir ?? null

  const install = async (name: string) => {
    setInstalling(name)
    setFailed(null)
    try {
      await client.request("theme.install", { name })
      await loadPrefs(client)
      await setPref(client, "theme", name)
    } catch {
      setFailed(name)
    } finally {
      setInstalling(null)
    }
  }

  const importTerminal = async (term: TerminalTheme) => {
    setImporting(term.id)
    setImportFailed(null)
    try {
      const reply = await client.request<{ name: string }>("theme.importTerminal", { terminal: term.id })
      await loadPrefs(client)
      await setPref(client, "theme", reply.name)
      setTerminals((prev) => prev.map((item) => (item.id === term.id ? { ...item, installed: true } : item)))
    } catch {
      setImportFailed(term.id)
    } finally {
      setImporting(null)
    }
  }

  const installedNames = new Set(props.themes.map((th) => th.name))
  const more = (hosted?.themes ?? []).filter((th) => !installedNames.has(th.name))
  return (
    <Row settingId="appearance.theme" label={props.label} hint={t("prefs.themePreviewHint")} stack>
      <div>
        <p className={THEME_GROUP_LABEL}>{t("prefs.themeInstalled")}</p>
        <Grid>
          {props.themes.map((theme) => (
            <Card
              key={theme.name}
              theme={theme}
              mode={props.mode}
              active={theme.name === props.value}
              title={[theme.name, packages.get(theme.name)?.manifest.description].filter(Boolean).join(": ")}
              tag={
                packages.has(theme.name) ? t("prefs.themePackage") : theme.bundled ? undefined : t("prefs.themeUser")
              }
              onClick={() => theme.name !== props.value && void setPref(client, "theme", theme.name)}
            />
          ))}
        </Grid>
      </div>
      <ThemePackageNotes model={model} />
      {terminals.length > 0 && (
        <div>
          <p className={THEME_GROUP_LABEL}>{t("prefs.themeTerminals")}</p>
          <p className={`${SETTINGS_NOTE} m-0 pb-2`}>{t("prefs.themeTerminalsHint")}</p>
          <Grid>
            {terminals.map((term) => (
              <Card
                key={term.id}
                theme={term}
                label={term.label}
                title={term.fontFamily ? `${term.configPath} · ${term.fontFamily}` : term.configPath}
                mode={props.mode}
                active={false}
                tag={
                  importing === term.id
                    ? t("prefs.themeImporting")
                    : importFailed === term.id
                      ? t("prefs.themeImportFailed")
                      : installedNames.has(term.name)
                        ? t("prefs.themeSync")
                        : t("prefs.themeImport")
                }
                onClick={() => importing === null && void importTerminal(term)}
              />
            ))}
          </Grid>
        </div>
      )}
      {more.length > 0 && (
        <div>
          <Button
            className={narrow ? THEME_BROWSE_PHONE : "inline-flex items-center gap-1.5"}
            aria-expanded={browsing}
            onClick={() => setBrowsing(!browsing)}
          >
            {!narrow && <Chevron right={!browsing} />}
            {browsing ? t("prefs.themeHide") : t("prefs.themeBrowse", { count: more.length })}
            {narrow && <Chevron right={!browsing} className={SETTINGS_NAV_CHEVRON} />}
          </Button>
          {browsing && (
            <>
              <p className={`${THEME_GROUP_LABEL} mt-2.5`}>{t("prefs.themeMoreHint")}</p>
              <Grid>
                {more.map((theme) => (
                  <Card
                    key={theme.name}
                    theme={theme}
                    mode={props.mode}
                    active={false}
                    title={[theme.name, theme.description].filter(Boolean).join(": ")}
                    tag={
                      installing === theme.name
                        ? t("prefs.themeInstalling")
                        : failed === theme.name
                          ? t("prefs.themeInstallFailed")
                          : theme.package
                            ? t("prefs.themePackage")
                            : t("prefs.themeGet")
                    }
                    onClick={() => installing === null && void install(theme.name)}
                  />
                ))}
              </Grid>
            </>
          )}
        </div>
      )}
      {dir && (
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="action" onClick={() => askForTheme(dir)}>
            {t("prefs.themeAgent")}
          </Button>
          <span className={SETTINGS_NOTE}>{askFailed ? t("prefs.themeAgentFailed") : t("prefs.themeAgentHint")}</span>
        </div>
      )}
    </Row>
  )
}
