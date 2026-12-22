import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { PhoneGroup, PhoneNavRow } from "@sma1lboy/rove-ui/phone.tsx"
import type { ReactNode } from "react"
import { t } from "../i18n/index.ts"
import {
  SETTINGS_CARD,
  SETTINGS_NAV,
  SETTINGS_NAV_GROUP,
  SETTINGS_NAV_LABEL,
  SETTINGS_NAV_TITLE,
  SETTINGS_NAV_TOP,
  settingsNavItemClass,
} from "../ui/pages/settings.ts"
import { PhoneScreen } from "../ui/phone/phone.tsx"
import { SectionIcon } from "./settings-icons.tsx"
import { sectionLabel } from "./settings-search.ts"
import { type SettingsSection, visibleSectionGroups } from "./settings-sections.ts"

export function SectionList(props: {
  current: SettingsSection
  narrow: boolean
  searching: boolean
  searchField: ReactNode
  phoneResults?: ReactNode
  onPick: (id: SettingsSection) => void
  foot?: ReactNode
  back: { label: string; onClick: () => void }
}) {
  const groups = visibleSectionGroups()
  if (props.narrow)
    return (
      <PhoneScreen title={t("settings.title")} back={props.back}>
        {props.searchField}
        {props.searching ? (
          props.phoneResults
        ) : (
          <nav className="flex flex-col gap-5" aria-label={t("settings.title")}>
            {groups.map((group) => (
              <PhoneGroup key={group.id} label={t(`settings.groups.${group.id}`)}>
                {group.sections.map((id) => (
                  <PhoneNavRow
                    key={id}
                    data-section={id}
                    icon={<SectionIcon id={id} />}
                    label={sectionLabel(id)}
                    onClick={() => props.onPick(id)}
                  />
                ))}
              </PhoneGroup>
            ))}
            {props.foot}
          </nav>
        )}
      </PhoneScreen>
    )
  return (
    <nav className={SETTINGS_NAV} aria-label={t("settings.title")}>
      <div className={SETTINGS_NAV_TOP}>
        <h1 className={SETTINGS_NAV_TITLE}>{t("settings.title")}</h1>
        {props.searchField}
      </div>
      {groups.map((group) => (
        <div key={group.id} className={SETTINGS_NAV_GROUP}>
          <p className={SETTINGS_NAV_LABEL}>{t(`settings.groups.${group.id}`)}</p>
          <div className={SETTINGS_CARD}>
            {group.sections.map((id) => {
              const active = !props.searching && props.current === id
              return (
                <Button
                  key={id}
                  variant="row"
                  data-section={id}
                  className={settingsNavItemClass(active)}
                  aria-current={active ? "page" : undefined}
                  onClick={() => props.onPick(id)}
                >
                  {sectionLabel(id)}
                </Button>
              )
            })}
          </div>
        </div>
      ))}
    </nav>
  )
}
