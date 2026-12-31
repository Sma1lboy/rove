/** @jsxImportSource @opentui/react */

import { type RGBA, TextAttributes } from "@opentui/core"
import { type EngineHealthTone, engineHealth, engineLogin } from "@sma1lboy/rove-core/engine/routing/engine-health.ts"
import type { EngineStatus } from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import type { EngineIntegration } from "@sma1lboy/rove-core/engine/routing/integration-status.ts"
import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { useRef } from "react"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { Row, type SectionCursorProps } from "./rows"
import { EngineDetails } from "./sections-engines-details"

const NAME_MAX = 22

export function EngineSettingsSection(
  props: SectionCursorProps & {
    vendors: readonly VendorId[]
    statuses: readonly EngineStatus[] | null
    displayName: (vendor: VendorId) => string
    renamedFrom: (vendor: VendorId) => string | undefined
    commandText: (vendor: VendorId) => string
    hasCommandOverride: (vendor: VendorId) => boolean
    isCustom: (vendor: VendorId) => boolean
    engineProtocol: (vendor: VendorId) => VendorId | undefined
    engineProfiles: (vendor: VendorId) => readonly { name: string }[] | undefined
    isEnabled: (vendor: VendorId) => boolean
    isDefaultEngine: (vendor: VendorId) => boolean
    editEngine: (vendor: VendorId) => void
    toggleEngine: (vendor: VendorId) => void
    chooseDefault: (vendor: VendorId) => void
    onAddEngine: () => void
    integrations: readonly EngineIntegration[] | null
    needsHookInstall: readonly VendorId[]
    hooksInstalled: readonly VendorId[]
    onInstallHooks: () => void
    onUninstallHooks: () => void
    onInstallSkill: () => void
    skillError: string | null
    permissionBypass: boolean
    onTogglePermissionBypass: () => void
  },
) {
  const { theme } = useTheme()
  const t = useT()
  const addRowIndex = props.vendors.length
  const isBodyCursor = (row: number) => props.level === "body" && props.bodyRow === row
  const byVendor = new Map((props.statuses ?? []).map((s) => [s.vendor, s]))
  const integrationByVendor = new Map((props.integrations ?? []).map((row) => [row.vendor, row]))

  const lastFocused = useRef<VendorId | undefined>(undefined)
  const cursorVendor = props.level === "body" ? props.vendors[props.bodyRow] : undefined
  if (cursorVendor) lastFocused.current = cursorVendor
  const focused =
    lastFocused.current && props.vendors.includes(lastFocused.current) ? lastFocused.current : props.vendors[0]

  const health = (vendor: VendorId) => {
    const status = byVendor.get(vendor)
    const integration = integrationByVendor.get(vendor)
    return engineHealth({
      binaryFound: props.statuses === null ? undefined : (status?.binary.found ?? null),
      login: engineLogin(status),
      hooks: integration ? (integration.hooksSupported ? integration.hookState : "unsupported") : "unsupported",
      configIssue: integration?.configIssue,
      commandChosen: props.isCustom(vendor) || props.hasCommandOverride(vendor),
    })
  }
  const toneColor = (tone: EngineHealthTone): RGBA =>
    tone === "ready"
      ? theme.success
      : tone === "attention"
        ? theme.warning
        : tone === "error"
          ? theme.error
          : theme.textMuted

  const present = (vendor: VendorId) => byVendor.get(vendor)?.binary.found !== false

  const nameText = (vendor: VendorId): string => props.displayName(vendor)
  const subText = (vendor: VendorId): string => {
    const from = props.renamedFrom(vendor)
    if (from) return ` (${from})`
    return props.isCustom(vendor) ? ` (${t("settings.engines.customTag")})` : ""
  }
  const nameWidth = Math.min(
    NAME_MAX,
    props.vendors.reduce((max, v) => Math.max(max, displayWidth(nameText(v) + subText(v))), 0),
  )
  const rows = props.vendors.map((vendor) => ({ vendor, health: health(vendor) }))
  const statusWidth = rows.reduce((max, r) => Math.max(max, displayWidth(t(r.health.key))), 0)
  const pad = (text: string, width: number): string => text + " ".repeat(Math.max(0, width - displayWidth(text)))
  const availableLabel = t("settings.engines.available")
  const offLabel = t("settings.engines.off")
  const markWidth = Math.max(displayWidth(availableLabel), displayWidth(offLabel))

  const installCount = props.needsHookInstall.filter(present).length
  const removeCount = props.hooksInstalled.length
  const hookable = (props.integrations ?? []).filter((row) => row.hooksSupported && present(row.vendor))
  const hookTotal = hookable.length
  const hookCurrent = hookable.filter((row) => row.hookState === "installed").length
  const skillable = (props.integrations ?? []).filter((row) => row.skillDir)
  const skillCurrent = skillable.filter((row) => row.skillState === "installed").length
  const skillNeeded = skillable.length - skillCurrent

  return (
    <box flexDirection="column" gap={1}>
      <text fg={theme.text} attributes={TextAttributes.BOLD}>
        {t("settings.engines.title")}
      </text>
      <text fg={theme.textMuted} wrapMode="word">
        {t("settings.engines.hint")}
      </text>
      <box flexDirection="column" gap={0}>
        {rows.map(({ vendor, health: h }, i) => {
          const isCursor = isBodyCursor(i)
          const enabled = props.isEnabled(vendor)
          const isDefault = props.isDefaultEngine(vendor)
          const on = (idle: RGBA): RGBA => (isCursor ? theme.selectedListItemText : idle)
          const name = nameText(vendor)
          const sub = subText(vendor)
          const subFits = displayWidth(name + sub) <= nameWidth ? sub : ""
          return (
            <box
              key={vendor}
              ref={props.rowRef(i)}
              flexDirection="row"
              flexWrap="wrap"
              paddingLeft={1}
              paddingRight={1}
              overflow="hidden"
              backgroundColor={isCursor ? theme.primary : undefined}
              onMouseUp={() => {
                props.setLevel("body")
                props.setBodyRow(i)
                props.editEngine(vendor)
              }}
            >
              <box flexDirection="row" flexShrink={0} maxWidth="100%" marginRight={2} overflow="hidden">
                <text fg={on(enabled ? theme.text : theme.textMuted)} attributes={TextAttributes.BOLD} wrapMode="none">
                  {name}
                </text>
                {displayWidth(name) < nameWidth || subFits ? (
                  <text fg={on(theme.textMuted)} wrapMode="none">
                    {pad(subFits, nameWidth - displayWidth(name))}
                  </text>
                ) : null}
              </box>
              <box flexDirection="row" gap={1} flexShrink={0} marginRight={2}>
                <text fg={on(toneColor(h.tone))} wrapMode="none">
                  ●
                </text>
                <text fg={on(enabled ? theme.text : theme.textMuted)} wrapMode="none">
                  {pad(t(h.key), statusWidth)}
                </text>
              </box>
              <text
                fg={on(enabled ? theme.text : theme.textMuted)}
                wrapMode="none"
                flexShrink={0}
                onMouseUp={(evt: { stopPropagation(): void }) => {
                  evt.stopPropagation()
                  props.setLevel("body")
                  props.setBodyRow(i)
                  props.toggleEngine(vendor)
                }}
              >
                {pad(present(vendor) ? (enabled ? availableLabel : offLabel) : "", markWidth)}
              </text>
              <text
                fg={on(theme.accent)}
                attributes={TextAttributes.BOLD}
                wrapMode="none"
                flexGrow={1}
                flexShrink={0}
                marginLeft={isDefault ? 2 : 0}
                onMouseUp={(evt: { stopPropagation(): void }) => {
                  evt.stopPropagation()
                  props.setLevel("body")
                  props.setBodyRow(i)
                  props.chooseDefault(vendor)
                }}
              >
                {isDefault ? t("settings.engines.defaultMark") : ""}
              </text>
            </box>
          )
        })}
        <box
          ref={props.rowRef(addRowIndex)}
          flexDirection="row"
          paddingLeft={1}
          paddingRight={1}
          backgroundColor={isBodyCursor(addRowIndex) ? theme.primary : undefined}
          onMouseUp={() => {
            props.setLevel("body")
            props.setBodyRow(addRowIndex)
            props.onAddEngine()
          }}
        >
          <text fg={isBodyCursor(addRowIndex) ? theme.selectedListItemText : theme.primary} wrapMode="none">
            {t("settings.engines.addEngine")}
          </text>
        </box>
      </box>
      {focused ? (
        <EngineDetails
          name={props.displayName(focused)}
          status={byVendor.get(focused) ?? null}
          probing={props.statuses === null}
          integration={integrationByVendor.get(focused) ?? null}
          commandText={props.commandText(focused)}
          commandIsOwn={props.isCustom(focused) || props.hasCommandOverride(focused)}
          profiles={props.engineProfiles(focused)?.map((p) => p.name)}
          protocol={props.isCustom(focused) ? { declared: props.engineProtocol(focused) ?? null } : undefined}
        />
      ) : null}
      <box flexDirection="column" gap={0}>
        <box flexDirection="row" gap={2} paddingLeft={1}>
          <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none">
            {t("settings.engines.integrations.title")}
          </text>
          {hookTotal > 0 ? (
            <text fg={theme.textMuted} wrapMode="none">
              {t("settings.engines.integrations.summary", {
                installed: String(hookCurrent),
                total: String(hookTotal),
              })}
            </text>
          ) : null}
        </box>
        <box paddingLeft={1} paddingRight={1}>
          <text fg={theme.textMuted} wrapMode="word">
            {t("settings.engines.integrations.hint")}
          </text>
        </box>
        <box flexDirection="row" gap={2} paddingLeft={1} paddingRight={1}>
          <IntegrationButton
            rowRef={props.rowRef(addRowIndex + 1)}
            cursor={isBodyCursor(addRowIndex + 1)}
            live={installCount > 0}
            label={
              installCount > 0
                ? t("settings.engines.integrations.install", { count: String(installCount) })
                : props.integrations && hookTotal === 0
                  ? t("settings.engines.integrations.noEngines")
                  : t("settings.engines.integrations.upToDate")
            }
            onPress={() => {
              props.setLevel("body")
              props.setBodyRow(addRowIndex + 1)
              props.onInstallHooks()
            }}
          />
          <IntegrationButton
            rowRef={props.rowRef(addRowIndex + 2)}
            cursor={isBodyCursor(addRowIndex + 2)}
            live={removeCount > 0}
            label={
              removeCount > 0
                ? t("settings.engines.integrations.remove", { count: String(removeCount) })
                : t("settings.engines.integrations.noneInstalled")
            }
            onPress={() => {
              props.setLevel("body")
              props.setBodyRow(addRowIndex + 2)
              props.onUninstallHooks()
            }}
          />
        </box>
      </box>
      <box flexDirection="column" gap={0}>
        <box flexDirection="row" gap={2} paddingLeft={1}>
          <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none">
            {t("settings.engines.skill.title")}
          </text>
          {skillable.length > 0 ? (
            <text fg={theme.textMuted} wrapMode="none">
              {t("settings.engines.integrations.summary", {
                installed: String(skillCurrent),
                total: String(skillable.length),
              })}
            </text>
          ) : null}
        </box>
        <box paddingLeft={1} paddingRight={1}>
          <text fg={theme.textMuted} wrapMode="word">
            {t("settings.engines.skill.hint")}
          </text>
        </box>
        <box flexDirection="row" paddingLeft={1} paddingRight={1}>
          <IntegrationButton
            rowRef={props.rowRef(addRowIndex + 3)}
            cursor={isBodyCursor(addRowIndex + 3)}
            live={skillNeeded > 0}
            label={
              skillNeeded > 0
                ? t("settings.engines.skill.install", { count: String(skillNeeded) })
                : skillable.length > 0
                  ? t("settings.engines.integrations.upToDate")
                  : t("settings.engines.skill.noEngines")
            }
            onPress={() => {
              props.setLevel("body")
              props.setBodyRow(addRowIndex + 3)
              props.onInstallSkill()
            }}
          />
        </box>
        {props.skillError ? (
          <box paddingLeft={1} paddingRight={1}>
            <text fg={theme.error} wrapMode="word">
              {t("settings.engines.skill.failed", { reason: props.skillError })}
            </text>
          </box>
        ) : null}
      </box>
      <box flexDirection="column" gap={0}>
        <box paddingLeft={1}>
          <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none">
            {t("settings.engines.permissionsTitle")}
          </text>
        </box>
        <box paddingLeft={1} paddingRight={1}>
          <text fg={theme.textMuted} wrapMode="word">
            {t("settings.engines.permissionBypassHint")}
          </text>
        </box>
        <Row
          cursor={isBodyCursor(addRowIndex + 4)}
          rowRef={props.rowRef(addRowIndex + 4)}
          onMouseUp={() => {
            props.setLevel("body")
            props.setBodyRow(addRowIndex + 4)
            props.onTogglePermissionBypass()
          }}
          fg={props.permissionBypass ? theme.accent : theme.textMuted}
        >
          {`${props.permissionBypass ? "[x]" : "[ ]"} ${t("settings.engines.permissionBypass")}`}
        </Row>
      </box>
      <box paddingLeft={1}>
        <text fg={theme.textMuted} wrapMode="word">
          {t("settings.engines.keys")}
        </text>
      </box>
    </box>
  )
}

function IntegrationButton(props: {
  rowRef: ReturnType<SectionCursorProps["rowRef"]>
  cursor: boolean
  live: boolean
  label: string
  onPress: () => void
}) {
  const { theme } = useTheme()
  return (
    <box
      ref={props.rowRef}
      flexDirection="row"
      paddingLeft={1}
      paddingRight={1}
      backgroundColor={props.cursor ? theme.primary : theme.backgroundElement}
      onMouseUp={props.onPress}
    >
      <text fg={props.cursor ? theme.selectedListItemText : props.live ? theme.text : theme.textMuted} wrapMode="none">
        {props.label}
      </text>
    </box>
  )
}
