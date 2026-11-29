import { ui } from "@rove/theme"
import type React from "react"
import RailHeader from "./RailHeader.tsx"
import { type Mode, root, words } from "./shared.tsx"

type HeaderProps = React.ComponentProps<typeof RailHeader>
interface Props extends HeaderProps {
  readonly data: HeaderProps["data"] & { readonly query: string; readonly onSearch: (query: string) => void }
  readonly mode: Mode
}

/** The phone's LINES card head: the rail header, then Rove's own search field for the list. */
export default function PhoneList(props: Props) {
  const t = words(props.locale)
  return (
    <>
      <RailHeader {...props} />
      <div {...root(props.mode, "sw-phsearch")}>
        <ui.SearchField value={props.data.query} onChange={props.data.onSearch} placeholder={t.phSearch} />
      </div>
    </>
  )
}
