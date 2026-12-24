import { PhoneActions } from "@sma1lboy/rove-ui/phone.tsx"
import { Sheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { fill, useCopy } from "../mods/pages-kit.ts"
import { ISSUE_SHEET, ISSUE_SHEET_META, ISSUE_SHEET_TITLE } from "../ui/shell/page.ts"

export interface IssueSheetItem {
  readonly number: number
  readonly title: string
  readonly author?: string
  readonly labels: readonly string[]
  readonly age: string
}

export function IssueSheet(props: {
  item: IssueSheetItem
  linked: string | null
  busy: boolean
  onGo: () => void
  onClose: () => void
}) {
  const { items: copy } = useCopy()
  const { item } = props
  return (
    <Sheet label={item.title} onClose={props.onClose}>
      {(close) => (
        <div className={ISSUE_SHEET} data-issue-sheet={item.number}>
          <h2 className={ISSUE_SHEET_TITLE}>{item.title}</h2>
          <p className={ISSUE_SHEET_META}>{[`#${item.number}`, item.author, item.age].filter(Boolean).join(" · ")}</p>
          {item.labels.length > 0 && <p className={ISSUE_SHEET_META}>{item.labels.join(" · ")}</p>}
          {props.linked && <p className={ISSUE_SHEET_META}>{fill(copy.linkedTo, { title: props.linked })}</p>}
          <PhoneActions
            actions={[
              {
                label: props.linked ? copy.openSession : copy.startWork,
                tone: "accent",
                disabled: props.busy,
                onClick: () => {
                  close()
                  props.onGo()
                },
              },
            ]}
          />
        </div>
      )}
    </Sheet>
  )
}
