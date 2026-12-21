import type { ModNode } from "@sma1lboy/rove-core/lib/pure/mods-core.ts"
import {
  type SlotDataKind,
  type SlotDataMap,
  type SlotExtras,
  type ThemeSlotId,
  type ThemeSlotSpec,
  interpolateSlotTemplate,
} from "@sma1lboy/rove-core/theme/package/index.ts"
import { THEME_PACKAGE_FILE } from "@sma1lboy/rove-core/theme/package/index.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { type CSSProperties, type ReactNode, createContext, useContext, useEffect } from "react"
import { useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useMode } from "../sessions/task-colors.ts"
import { useStore } from "../store.ts"
import { modBoxClass, modTextClass } from "../ui/pages/mods.ts"
import {
  TP_DECL_PILL,
  TP_DECL_PRIMARY,
  TP_DECL_ROW_BASE,
  TP_DECL_SECONDARY,
  TP_PANEL_HEADER,
  TP_PANEL_SUMMARY,
  TP_STATUS_BAR,
  tpDensityRowClass,
  tpSlotSurfaceClass,
  tpSlotVariantClass,
} from "../ui/pages/theme-package.ts"
import { SlotErrorBoundary } from "./boundaries.tsx"
import { SessionTerminal, hostModel } from "./host-controls.tsx"
import {
  type ThemePackageSummary,
  type ThemeSlotComponentProps,
  themeTokensStore,
  useActiveThemePackage,
  useThemePackages,
} from "./runtime.ts"
import { slotDataKinds, useSlotExtras } from "./slot-extras.ts"

const SPACE_PX = [0, 4, 8, 14] as const

const isRow = (slot: ThemeSlotId): boolean => slot === "rail.row" || slot === "phone.row"
const isGroup = (slot: ThemeSlotId): boolean => slot === "rail.groupHeader" || slot === "phone.groupHeader"

export const SlotExtrasContext = createContext<SlotExtras>({})

function flattenFields<K extends ThemeSlotId>(
  slot: K,
  data: SlotDataMap[K],
): Record<string, string | number | boolean | null | undefined> {
  if (isRow(slot)) {
    const d = data as SlotDataMap["rail.row"]
    return {
      title: d.title,
      branch: d.branch ?? "",
      repo: d.repo ?? "",
      engine: d.engineName ?? d.engineId ?? "",
      status: d.statusKind,
      statusLabel: d.statusLabel,
      pr: d.pr ? `#${d.pr.number} ${d.pr.state}` : "",
      todos: d.todos ? `${d.todos.done}/${d.todos.total}` : "",
      tokens: d.tokens?.map((t) => t.text).join(" · ") ?? "",
      age: d.age ?? "",
      cloud: d.cloud ?? "",
      pinned: d.pinned ? "pinned" : "",
      diffStats: d.diffStats ? `+${d.diffStats.added} -${d.diffStats.removed}` : "",
      cost: d.cost ?? "",
    }
  }
  if (isGroup(slot)) {
    const d = data as SlotDataMap["rail.groupHeader"]
    return { label: d.label, repo: d.repo ?? "", count: d.count, collapsed: d.collapsed, kind: d.kind }
  }
  if (slot === "rail.footer") {
    const d = data as SlotDataMap["rail.footer"]
    return { usageSummary: d.usageSummary, settingsLabel: d.settingsLabel, unreadCount: d.unreadCount }
  }
  if (slot === "session.header") {
    const d = data as SlotDataMap["session.header"]
    return {
      title: d.title,
      branch: d.branch ?? "",
      repo: d.repo ?? "",
      engine: d.engineName ?? d.engineId ?? "",
      status: d.statusKind,
      tabCount: d.tabCount,
      activeTab: d.activeTab ?? "",
    }
  }
  if (slot === "panel.tabs") {
    const d = data as SlotDataMap["panel.tabs"]
    return { kind: d.kind, title: d.title, hint: d.hint, tabCount: d.tabCount, expanded: d.expanded }
  }
  if (slot === "panel.section") {
    const d = data as SlotDataMap["panel.section"]
    return {
      kind: d.kind,
      title: d.title,
      branch: d.branch ?? "",
      repo: d.repo ?? "",
      engine: d.engineName ?? d.engineId ?? "",
      status: d.statusKind,
      diffStats: d.diffStats ? `+${d.diffStats.added} -${d.diffStats.removed}` : "",
      todos: d.todos ? `${d.todos.done}/${d.todos.total}` : "",
      pr: d.pr ? `#${d.pr.number}` : "",
      cost: d.cost ?? "",
    }
  }
  if (slot === "status.bar") {
    const d = data as SlotDataMap["status.bar"]
    return {
      connection: d.connection,
      taskTitle: d.taskTitle ?? "",
      branch: d.branch ?? "",
      engine: d.engineName ?? "",
      status: d.statusKind ?? "",
      diffStats: d.diffStats ? `+${d.diffStats.added} -${d.diffStats.removed}` : "",
      usageSummary: d.usageSummary,
    }
  }
  return data as unknown as Record<string, string | number | boolean | null | undefined>
}

function DeclarativeTree({
  node,
  values,
  onAction,
}: {
  readonly node: ModNode
  readonly values: Readonly<Record<string, string | number | boolean | null | undefined>>
  readonly onAction?: (key: string) => void
}): ReactNode {
  if (node.type === "text") {
    const text = interpolateSlotTemplate(node.text, values)
    if (!text) return null
    return <span className={modTextClass(node.tone, node.bold === true)}>{text}</span>
  }
  if (node.type === "button") {
    return <Button onClick={() => onAction?.(node.key)}>{interpolateSlotTemplate(node.label, values)}</Button>
  }
  if (node.type === "input" || node.type === "menu") return null
  return (
    <div
      className={modBoxClass(node.direction === "row", node.border === true)}
      style={{
        flexDirection: node.direction ?? "column",
        gap: SPACE_PX[node.gap ?? 0],
        padding: SPACE_PX[node.padding ?? 0],
      }}
    >
      {node.children.map((child, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: positional identity inside declarative tree
        <DeclarativeTree key={i} node={child} values={values} onAction={onAction} />
      ))}
    </div>
  )
}

function dispatchDeclarativeAction<K extends ThemeSlotId>(slot: K, data: SlotDataMap[K], key: string): void {
  if (isRow(slot) && key === "select") (data as SlotDataMap["rail.row"]).onSelect()
  if (isGroup(slot) && key === "toggle") (data as SlotDataMap["rail.groupHeader"]).onToggle()
  if (isGroup(slot) && key === "newTask") (data as SlotDataMap["rail.groupHeader"]).onNewTask?.()
  if (slot === "rail.footer" && key === "settings") (data as SlotDataMap["rail.footer"]).onOpenSettings()
  if (slot === "rail.footer" && key === "inbox") (data as SlotDataMap["rail.footer"]).onOpenInbox()
  if (slot === "panel.tabs" && key === "close") (data as SlotDataMap["panel.tabs"]).onClose()
  if (slot === "panel.tabs" && key === "expand") (data as SlotDataMap["panel.tabs"]).onToggleExpand?.()
  if (slot === "status.bar" && key === "retry") (data as SlotDataMap["status.bar"]).onRetry()
}

function renderDeclarativeRowSlot(
  spec: ThemeSlotSpec,
  row: SlotDataMap["rail.row"],
  values: Record<string, string | number | boolean | null | undefined>,
  density: "compact" | "comfortable" | "spacious" | undefined,
): ReactNode {
  const primary = spec.fields ?? ["title", "pr", "statusLabel"]
  const secondary = spec.secondaryFields ?? []
  const style = row.engineColor ? ({ "--tp-engine-color": row.engineColor } as CSSProperties) : undefined
  return (
    <Button
      variant="row"
      className={`${TP_DECL_ROW_BASE} ${tpDensityRowClass(density)} ${tpSlotSurfaceClass(spec.surface, row.selected)} ${tpSlotVariantClass(spec.variant)}`}
      style={style}
      onClick={row.onSelect}
      data-tp-slot="rail.row"
    >
      <span className={TP_DECL_PRIMARY}>
        {primary.map((field) => {
          const val = values[field]
          if (!val) return null
          if (field === "title")
            return (
              <span key={field} className="min-w-0 flex-1 truncate font-medium">
                {String(val)}
              </span>
            )
          return (
            <span key={field} className={TP_DECL_PILL}>
              {String(val)}
            </span>
          )
        })}
      </span>
      {secondary.length > 0 && (
        <span className={TP_DECL_SECONDARY}>
          {secondary.map((field) => {
            const val = values[field]
            if (!val) return null
            return (
              <span key={field} className="truncate">
                {String(val)}
              </span>
            )
          })}
        </span>
      )}
    </Button>
  )
}

function renderDeclarativeSlot<K extends ThemeSlotId>(
  slot: K,
  spec: ThemeSlotSpec,
  data: SlotDataMap[K],
  defaultNode: ReactNode,
  density: "compact" | "comfortable" | "spacious" | undefined,
): ReactNode {
  const values = flattenFields(slot, data)

  if (spec.tree) {
    return (
      <DeclarativeTree
        node={spec.tree}
        values={values}
        onAction={(key) => dispatchDeclarativeAction(slot, data, key)}
      />
    )
  }

  if (isRow(slot) && (spec.fields || spec.secondaryFields || spec.surface || spec.variant)) {
    return renderDeclarativeRowSlot(spec, data as SlotDataMap["rail.row"], values, density)
  }

  if (slot === "panel.section" && (spec.fields || spec.secondaryFields)) {
    const fields = [...(spec.fields ?? []), ...(spec.secondaryFields ?? [])]
    const items = fields.map((f) => [f, values[f]] as const).filter(([, v]) => Boolean(v))
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-tp-slot="panel.section">
        {items.length > 0 && (
          <div className={TP_PANEL_SUMMARY}>
            {items.map(([k, v]) => (
              <span key={k} className={TP_DECL_PILL}>
                {k}: {String(v)}
              </span>
            ))}
          </div>
        )}
        {defaultNode}
      </div>
    )
  }

  if (slot === "panel.tabs" && (spec.fields || spec.surface || spec.variant)) {
    const d = data as SlotDataMap["panel.tabs"]
    const fields = spec.fields ?? ["title"]
    return (
      <div className={TP_PANEL_HEADER} data-tp-slot="panel.tabs">
        <span className="flex min-w-0 items-center gap-2 truncate">
          {fields.map((f) => (values[f] ? <span key={f}>{String(values[f])}</span> : null))}
        </span>
        <Button onClick={d.onClose}>
          <Mark is="close" />
        </Button>
      </div>
    )
  }

  if (slot === "status.bar" && (spec.fields || spec.secondaryFields)) {
    const fields = [...(spec.fields ?? []), ...(spec.secondaryFields ?? [])]
    const items = fields.map((f) => [f, values[f]] as const).filter(([, v]) => Boolean(v))
    if (items.length === 0) return defaultNode
    return (
      <footer className={TP_STATUS_BAR} data-tp-slot="status.bar">
        {items.map(([k, v]) => (
          <span key={k} className="truncate">
            {String(v)}
          </span>
        ))}
      </footer>
    )
  }

  return defaultNode
}

const EMPTY_EXTRAS: SlotExtras = {}

export function ThemeSlot<K extends ThemeSlotId>({
  slot,
  data,
  fallback,
}: {
  readonly slot: K
  readonly data: SlotDataMap[K]
  readonly fallback: ReactNode
}): ReactNode {
  const pack = useActiveThemePackage()
  const spec = pack?.manifest.slots?.[slot]
  if (!pack || !spec) return fallback
  if (spec.hidden) return null
  return <ActiveThemeSlot pack={pack} spec={spec} slot={slot} data={data} fallback={fallback} />
}

function ActiveThemeSlot<K extends ThemeSlotId>({
  pack,
  spec,
  slot,
  data,
  fallback,
}: {
  readonly pack: ThemePackageSummary
  readonly spec: ThemeSlotSpec
  readonly slot: K
  readonly data: SlotDataMap[K]
  readonly fallback: ReactNode
}): ReactNode {
  const state = useThemePackages()
  const mode = useMode()
  const locale = useLocale()
  const tokens = useStore(themeTokensStore)

  const CustomComp = state.slotComponents[slot] as React.ComponentType<ThemeSlotComponentProps<K>> | undefined
  const boundaryKey = `${pack.id}:${pack.fingerprint}:${slot}`

  if (CustomComp) {
    const props = { slot, data, defaultNode: fallback, spec, tokens, mode, locale }
    const inBody = (node: ReactNode) =>
      slot === "session.body" ? <SessionTerminal value={fallback}>{node}</SessionTerminal> : node
    const kinds = slotDataKinds(pack.manifest, slot)
    return (
      <SlotErrorBoundary key={boundaryKey} packId={pack.id} slot={slot} file={spec.component} fallback={fallback}>
        {inBody(
          kinds.length > 0 ? (
            <WithExtras Comp={CustomComp} props={props} kinds={kinds} />
          ) : (
            <CustomComp {...props}>{fallback}</CustomComp>
          ),
        )}
      </SlotErrorBoundary>
    )
  }

  if (spec.tree || spec.fields || spec.secondaryFields || spec.surface || spec.variant) {
    return (
      <SlotErrorBoundary key={boundaryKey} packId={pack.id} slot={slot} file={THEME_PACKAGE_FILE} fallback={fallback}>
        {renderDeclarativeSlot(slot, spec, data, fallback, pack.manifest.layout?.density)}
      </SlotErrorBoundary>
    )
  }

  return fallback
}

function WithExtras<K extends ThemeSlotId>({
  Comp,
  props,
  kinds,
}: {
  readonly Comp: React.ComponentType<ThemeSlotComponentProps<K>>
  readonly props: ThemeSlotComponentProps<K>
  readonly kinds: readonly SlotDataKind[]
}): ReactNode {
  const all = useContext(SlotExtrasContext)
  const extras = Object.fromEntries(kinds.flatMap((kind) => (kind in all ? [[kind, all[kind]]] : [])))
  return (
    <Comp {...props} data={{ ...props.data, ...extras }}>
      {props.defaultNode}
    </Comp>
  )
}

function ActiveSlotExtrasProvider({
  model,
  pack,
  kinds,
  children,
}: {
  readonly model: AppModel
  readonly pack: ThemePackageSummary
  readonly kinds: readonly SlotDataKind[]
  readonly children: ReactNode
}) {
  const mode = useMode()
  const extras = useSlotExtras(model, kinds, pack.manifest, mode)
  return <SlotExtrasContext value={extras}>{children}</SlotExtrasContext>
}

export function SlotExtrasProvider({ model, children }: { readonly model: AppModel; readonly children: ReactNode }) {
  const pack = useActiveThemePackage()
  useEffect(() => {
    hostModel.set(model)
    return () => hostModel.set(null)
  }, [model])
  const slots = pack?.manifest.slots
  const kinds = slots ? [...new Set(Object.keys(slots).flatMap((slot) => slotDataKinds(pack.manifest, slot)))] : []
  if (!pack || kinds.length === 0) return <SlotExtrasContext value={EMPTY_EXTRAS}>{children}</SlotExtrasContext>
  return (
    <ActiveSlotExtrasProvider model={model} pack={pack} kinds={kinds}>
      {children}
    </ActiveSlotExtrasProvider>
  )
}
