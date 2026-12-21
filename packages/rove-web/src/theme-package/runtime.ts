import type {
  SlotDataMap,
  ThemePackageManifest,
  ThemeSlotId,
  ThemeSlotSpec,
  ThemeValidationIssue,
} from "@sma1lboy/rove-core/theme/package/index.ts"
import { DEFAULT_THEME } from "@sma1lboy/rove-core/theme/theme-data.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import * as React from "react"
import type { ComponentType, ReactNode } from "react"
import * as jsxRuntime from "react/jsx-runtime"
import type { BridgeClient } from "../bridge.ts"
import { importOutsideBuild } from "../desktop/version-reload.ts"
import { bridgeScriptUrl } from "../relay/relay-transport.ts"
import { setPref } from "../settings/prefs.ts"
import { useNarrow } from "../shell/layout.ts"
import { createStore, useSelector, useStore } from "../store.ts"
import { EngineIcon } from "../ui/brand/engine-icon.tsx"
import { Chip } from "../ui/controls/chip.tsx"
import { StatusDots } from "../ui/status/status-dots.tsx"
import { HOST_CONTROLS } from "./host-controls.tsx"

export interface ThemeBundleError {
  readonly id: string
  readonly file: string
  readonly slot?: ThemeSlotId
  readonly line?: number
  readonly column?: number
  readonly message: string
}

export interface ThemeLoadFailure {
  readonly id: string
  readonly dir: string
  readonly file: string
  readonly slot?: ThemeSlotId
  readonly kind: "io" | "json" | "manifest" | "component"
  readonly message: string
  readonly issues?: readonly ThemeValidationIssue[]
}

export interface ThemePackageSummary {
  readonly id: string
  readonly manifest: ThemePackageManifest
  readonly fingerprint: string
  readonly hasComponents: boolean
  readonly bundleUrl: string | null
  readonly bundleError?: ThemeBundleError
}

export interface ThemePackagesReply {
  readonly dir: string
  readonly active: string | null
  readonly light: string
  readonly dark: string
  readonly packs: readonly ThemePackageSummary[]
  readonly errors: readonly ThemeLoadFailure[]
}

export interface ThemePackageRuntimeError {
  readonly packId: string
  readonly phase: "manifest" | "bundle" | "import" | "render" | "shell"
  readonly file?: string
  readonly slot?: ThemeSlotId
  readonly message: string
  readonly stack?: string
  readonly issues?: readonly ThemeValidationIssue[]
  readonly timestamp: number
}

export interface ThemeSlotComponentProps<K extends ThemeSlotId = ThemeSlotId> {
  readonly slot: K
  readonly data: SlotDataMap[K]
  readonly defaultNode: ReactNode
  readonly children?: ReactNode
  readonly spec: ThemeSlotSpec
  readonly tokens: Readonly<Record<string, string>>
  readonly mode: "dark" | "light"
  readonly locale: "en" | "zh"
}

export type SlotComponentMap = Readonly<Partial<{ [K in ThemeSlotId]: ComponentType<ThemeSlotComponentProps<K>> }>>

export interface ThemePackageState {
  readonly loaded: boolean
  readonly dir: string
  readonly activeId: string | null
  readonly activePack: ThemePackageSummary | null
  readonly packs: readonly ThemePackageSummary[]
  readonly loadErrors: readonly ThemeLoadFailure[]
  readonly slotComponents: SlotComponentMap
  readonly runtimeErrors: readonly ThemePackageRuntimeError[]
  readonly disabledByCrash: boolean
}

const INITIAL_STATE: ThemePackageState = {
  loaded: false,
  dir: "",
  activeId: null,
  activePack: null,
  packs: [],
  loadErrors: [],
  slotComponents: {},
  runtimeErrors: [],
  disabledByCrash: false,
}

export const themePackageStore = createStore<ThemePackageState>(INITIAL_STATE)

export const themeTokensStore = createStore<Readonly<Record<string, string>>>({})

const PAGE_BOOT_NONCE = String(Date.now())

function readHostTokens(): Readonly<Record<string, string>> {
  return themeTokensStore.get()
}

function useHostTokens(): Readonly<Record<string, string>> {
  return useStore(themeTokensStore)
}

export function ensureThemeHostGlobal(): void {
  const g = globalThis as Record<string, unknown>
  if (g.__ROVE_THEME_HOST__) return
  g.__ROVE_THEME_HOST__ = Object.freeze({
    React,
    jsxRuntime,
    ui: Object.freeze({ Button, Chip, StatusDots, EngineIcon, Chevron, ...HOST_CONTROLS }),
    getTokens: readHostTokens,
    useTokens: useHostTokens,
  })
}

ensureThemeHostGlobal()

let loadedBundleKey = ""
let cachedSlots: SlotComponentMap = {}

async function importPackComponents(pack: ThemePackageSummary): Promise<{
  slots: SlotComponentMap
  error?: ThemePackageRuntimeError
}> {
  if (!pack.hasComponents || !pack.bundleUrl) return { slots: {} }
  const key = `${pack.id}@${pack.fingerprint}`
  if (loadedBundleKey === key) return { slots: cachedSlots }

  ensureThemeHostGlobal()
  const sep = pack.bundleUrl.includes("?") ? "&" : "?"
  const url = `${pack.bundleUrl}${sep}boot=${PAGE_BOOT_NONCE}`
  try {
    const mod = (await importOutsideBuild(await bridgeScriptUrl(url))) as { slots?: unknown }
    if (!mod || typeof mod.slots !== "object" || mod.slots === null) {
      return {
        slots: {},
        error: {
          packId: pack.id,
          phase: "import",
          file: pack.bundleUrl,
          message: "theme bundle exported no slots map",
          timestamp: Date.now(),
        },
      }
    }
    const rawSlots = mod.slots as Record<string, unknown>
    const validated: Record<string, ComponentType<ThemeSlotComponentProps>> = {}
    for (const [slotId, comp] of Object.entries(rawSlots)) {
      if (typeof comp !== "function") {
        const spec = pack.manifest.slots?.[slotId as ThemeSlotId]
        return {
          slots: {},
          error: {
            packId: pack.id,
            phase: "import",
            slot: slotId as ThemeSlotId,
            file: spec?.component ?? pack.bundleUrl,
            message: `slot "${slotId}" export "${spec?.export ?? "default"}" is not a React component function`,
            timestamp: Date.now(),
          },
        }
      }
      validated[slotId] = comp as ComponentType<ThemeSlotComponentProps>
    }
    loadedBundleKey = key
    cachedSlots = validated as SlotComponentMap
    return { slots: cachedSlots }
  } catch (err) {
    return {
      slots: {},
      error: {
        packId: pack.id,
        phase: "import",
        file: pack.bundleUrl,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
        timestamp: Date.now(),
      },
    }
  }
}

let shownMode: "dark" | "light" = "dark"
let lastReply: ThemePackagesReply | null = null

export function setThemePackageMode(mode: "dark" | "light"): void {
  if (mode === shownMode) return
  shownMode = mode
  if (lastReply) void applyListReply(lastReply)
}

async function applyListReply(reply: ThemePackagesReply): Promise<void> {
  lastReply = reply
  const activeId = reply[shownMode] ?? reply.active
  const failure = reply.errors.find((e) => e.id === activeId)
  const pack = reply.packs.find((p) => p.id === activeId) ?? null
  if (!activeId || !pack) {
    loadedBundleKey = ""
    cachedSlots = {}
    themePackageStore.set({
      loaded: true,
      dir: reply.dir,
      activeId,
      activePack: null,
      packs: reply.packs,
      loadErrors: reply.errors,
      slotComponents: {},
      runtimeErrors:
        activeId && failure
          ? [
              {
                packId: activeId,
                phase: "manifest",
                file: failure.file,
                slot: failure.slot,
                message: failure.message,
                issues: failure.issues,
                timestamp: Date.now(),
              },
            ]
          : [],
      disabledByCrash: false,
    })
    return
  }

  if (pack.bundleError) {
    const lineInfo = pack.bundleError.line ? `:${pack.bundleError.line}` : ""
    themePackageStore.set({
      loaded: true,
      dir: reply.dir,
      activeId,
      activePack: null,
      packs: reply.packs,
      loadErrors: reply.errors,
      slotComponents: {},
      runtimeErrors: [
        {
          packId: activeId,
          phase: "bundle",
          file: `${pack.bundleError.file}${lineInfo}`,
          slot: pack.bundleError.slot,
          message: pack.bundleError.message,
          timestamp: Date.now(),
        },
      ],
      disabledByCrash: false,
    })
    return
  }

  const imported = await importPackComponents(pack)
  if (imported.error) {
    themePackageStore.set({
      loaded: true,
      dir: reply.dir,
      activeId,
      activePack: null,
      packs: reply.packs,
      loadErrors: reply.errors,
      slotComponents: {},
      runtimeErrors: [imported.error],
      disabledByCrash: false,
    })
    return
  }

  const prev = themePackageStore.get()
  const samePack = prev.activePack?.id === pack.id && prev.activePack?.fingerprint === pack.fingerprint
  const keptRenderErrors = samePack
    ? prev.runtimeErrors.filter((e) => e.packId === pack.id && (e.phase === "render" || e.phase === "shell"))
    : []

  themePackageStore.set({
    loaded: true,
    dir: reply.dir,
    activeId,
    activePack: samePack && prev.disabledByCrash ? null : pack,
    packs: reply.packs,
    loadErrors: reply.errors,
    slotComponents: samePack && prev.disabledByCrash ? {} : imported.slots,
    runtimeErrors: keptRenderErrors,
    disabledByCrash: samePack ? prev.disabledByCrash : false,
  })
}

export async function loadThemePackages(client: BridgeClient): Promise<void> {
  await applyListReply(await client.request<ThemePackagesReply>("theme.packages"))
}

export async function switchToDefaultTheme(client: BridgeClient): Promise<void> {
  await setPref(client, shownMode === "light" ? "themeLight" : "themeDark", DEFAULT_THEME)
  await loadThemePackages(client)
}

export function reportSlotCrash(
  packId: string,
  slot: ThemeSlotId,
  file: string | undefined,
  error: Error,
  componentStack?: string,
): void {
  const cur = themePackageStore.get()
  const stack = [error.stack, componentStack].filter(Boolean).join("\n")
  const duplicate = cur.runtimeErrors.some(
    (e) => e.packId === packId && e.slot === slot && e.phase === "render" && e.message === error.message,
  )
  if (duplicate) return
  themePackageStore.set({
    ...cur,
    runtimeErrors: [
      ...cur.runtimeErrors,
      {
        packId,
        phase: "render",
        slot,
        file,
        message: error.message,
        stack,
        timestamp: Date.now(),
      },
    ],
  })
}

export function disableThemePackageAfterCrash(error: Error, componentStack?: string): void {
  const cur = themePackageStore.get()
  const stack = [error.stack, componentStack].filter(Boolean).join("\n")
  themePackageStore.set({
    ...cur,
    activePack: null,
    slotComponents: {},
    disabledByCrash: true,
    runtimeErrors: [
      ...cur.runtimeErrors,
      {
        packId: cur.activeId ?? "",
        phase: "shell",
        message: error.message,
        stack,
        timestamp: Date.now(),
      },
    ],
  })
}

export function useThemePackages(): ThemePackageState {
  return useStore(themePackageStore)
}

export function useActiveThemePackage(): ThemePackageSummary | null {
  const active = useSelector(themePackageStore, (state) => (state.disabledByCrash ? null : state.activePack))
  const narrow = useNarrow()
  return narrow ? null : active
}

export function useSlotSpec(slot: ThemeSlotId): ThemeSlotSpec | undefined {
  const pack = useActiveThemePackage()
  return pack?.manifest.slots?.[slot]
}
