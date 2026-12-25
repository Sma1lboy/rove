import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { PhoneAction } from "@sma1lboy/rove-ui/phone.tsx"
import { TOOLBAR_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import type { ComponentProps, KeyboardEvent, ReactNode, Ref } from "react"
import { useNarrow } from "../../shell/layout.ts"
import { PhonePage } from "../phone/phone.tsx"
import {
  ON_CANVAS,
  PAGE,
  PAGE_BODY,
  PAGE_BODY_FILL,
  PAGE_COLUMN,
  PAGE_COLUMN_FILL,
  PAGE_NOTE,
  PAGE_SCROLL,
  PAGE_TITLE,
  PG_ACTIONS,
  PG_EMPTY,
  PG_TOP,
} from "./page.ts"

export function Page(props: {
  title: string
  note?: ReactNode
  tools?: ReactNode
  primary?: { label: string; onClick: () => void; disabled?: boolean }
  action?: PhoneAction
  fill?: boolean
  wide?: boolean
  bleed?: boolean
  className?: string
  keep?: string
  rootRef?: Ref<HTMLDivElement>
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
  children: ReactNode
}) {
  const phone = useNarrow()
  const { title, note, tools, primary, fill } = props
  if (phone)
    return (
      <PhonePage
        title={title}
        note={note}
        primary={primary?.disabled ? undefined : primary}
        action={props.action}
        keep={props.keep}
        fill={props.bleed}
        trailing={props.bleed && tools}
        rootRef={props.rootRef}
        onKeyDown={props.onKeyDown}
      >
        {!props.bleed && tools && <div className={`contents ${ON_CANVAS}`}>{tools}</div>}
        {props.children}
      </PhonePage>
    )
  return (
    <div
      className={`group/pane ${fill ? `${PAGE} flex flex-col overflow-hidden` : PAGE_SCROLL} ${props.className ?? ""}`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
      tabIndex={0}
      ref={props.rootRef}
      onKeyDown={props.onKeyDown}
    >
      <div className={`${fill ? PAGE_COLUMN_FILL : PAGE_COLUMN} ${props.wide ? "" : "max-w-[76rem]"}`}>
        <header className={PG_TOP} data-page-head>
          <div className="min-w-0 flex-1">
            <h1 className={PAGE_TITLE}>{title}</h1>
            {note && <p className={PAGE_NOTE}>{note}</p>}
          </div>
          {(tools || primary) && (
            <div className={PG_ACTIONS}>
              {tools}
              {primary && (
                <Button
                  tone="primary"
                  size="lg"
                  className="gap-1.5"
                  disabled={primary.disabled}
                  onClick={primary.onClick}
                >
                  <Icon name="add" />
                  {primary.label}
                </Button>
              )}
            </div>
          )}
        </header>
        <div className={fill ? PAGE_BODY_FILL : PAGE_BODY}>{props.children}</div>
      </div>
    </div>
  )
}

export function PageEmpty(props: {
  action?: { label: string; onClick: () => void }
  children: ReactNode
}) {
  return (
    <div className={PG_EMPTY}>
      <p className="m-0 text-pretty">{props.children}</p>
      {props.action && <Button onClick={props.action.onClick}>{props.action.label}</Button>}
    </div>
  )
}

export function PageTabs<Id extends string>(
  props: Pick<ComponentProps<typeof Tabs<Id>>, "tabs" | "value" | "onChange" | "label">,
) {
  const phone = useNarrow()
  return <Tabs {...props} boxed={!phone} full={phone} className={phone ? "" : TOOLBAR_HEIGHT} />
}
