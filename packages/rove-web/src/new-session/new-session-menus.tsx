import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { CHAT_CHIP, CHAT_CHIP_WRAP } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { haptic } from "@sma1lboy/rove-ui/haptic.ts"
import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { HEADING, MENU } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { Popover } from "@sma1lboy/rove-ui/popover.tsx"
import type { ComponentProps, ReactNode } from "react"
import { t } from "../i18n/index.ts"
import { hideTip } from "../lib/tooltip.ts"
import { useNarrow } from "../shell/layout.ts"
import { BRANCHES, type ChipYield, FIELD, chipClass, chipWrap } from "../ui/chat/composer.ts"

export { type PickRow, SearchList } from "@sma1lboy/rove-ui/option-list.tsx"

export function ChipPopover(props: {
  label: ReactNode
  title: string
  field: string
  disabled?: boolean
  yields?: ChipYield
  align?: "start" | "end"
  sans?: boolean
  chat?: boolean
  part?: string
  className?: string
  action?: { id: string; onFocus: () => void; className?: string }
  onOpen?: () => void
  onClose?: () => void
  children: (close: () => void) => ReactNode
}) {
  const narrow = useNarrow()
  return (
    <Popover
      label={props.label}
      title={props.title}
      disabled={props.disabled}
      align={props.yields === "trail" ? "end" : props.align}
      sans={props.sans}
      narrow={narrow}
      wrapClassName={
        props.action
          ? "inline-flex min-w-0 max-w-full self-start"
          : props.chat
            ? CHAT_CHIP_WRAP
            : chipWrap(props.yields)
      }
      className={
        props.action
          ? `${buttonClass()} min-w-0 gap-1 ${props.action.className ?? ""}`
          : props.chat
            ? (props.className ?? CHAT_CHIP)
            : chipClass()
      }
      button={{
        id: props.action?.id,
        onFocus: props.action?.onFocus,
        "data-field": props.field,
        "data-tp-part": props.part,
      }}
      refocusOnAway={Boolean(props.action)}
      onOpen={() => {
        hideTip()
        if (narrow) haptic()
        props.onOpen?.()
      }}
      onClose={props.onClose}
    >
      {props.children}
    </Popover>
  )
}

export const ChoiceMenu = (props: Omit<ComponentProps<typeof OptionList>, "narrow">) => (
  <OptionList {...props} narrow={useNarrow()} />
)

export interface BranchRepo {
  readonly path: string
  readonly name: string
  readonly primary: boolean
  readonly branches: readonly string[]
  readonly current: string
  readonly base: string
}

export function BranchesMenu(props: {
  repos: readonly BranchRepo[]
  branch: string
  onBranch: (value: string) => void
  onBase: (path: string, ref: string) => void
}) {
  return (
    <div className={`${MENU} ${BRANCHES}`}>
      <p className={HEADING}>{t("newSession.branches")}</p>
      <label className={FIELD}>
        <span className="text-muted-foreground">{t("newSession.branchName")}</span>
        <input
          className={INPUT}
          // biome-ignore lint/a11y/noAutofocus: the menu's first field
          autoFocus
          spellCheck={false}
          placeholder={t("newSession.branchNamePlaceholder")}
          value={props.branch}
          onChange={(e) => props.onBranch(e.target.value)}
        />
      </label>
      {props.repos.map((repo) => (
        <label key={repo.path} className={FIELD}>
          <span>
            {repo.name}
            {repo.primary && <span className="text-muted-foreground"> {t("newSession.primary")}</span>}
          </span>
          <select
            className={INPUT}
            aria-label={repo.name}
            value={repo.base || repo.current}
            onChange={(e) => props.onBase(repo.path, e.target.value)}
          >
            {(repo.branches.includes(repo.base || repo.current)
              ? repo.branches
              : [repo.base || repo.current, ...repo.branches]
            )
              .filter((name) => name !== "")
              .map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
          </select>
        </label>
      ))}
    </div>
  )
}
