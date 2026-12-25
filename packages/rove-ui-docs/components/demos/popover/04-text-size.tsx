import { Popover } from "@sma1lboy/rove-ui/popover.tsx"

const TEXT = "New sessions start from the branch you are on."

export default function PopoverSans() {
  return (
    <>
      <Popover label="12px text" title="Small text">
        {() => <p className="m-0 p-4">{TEXT}</p>}
      </Popover>
      <Popover label="13px text" title="Body text" sans>
        {() => <p className="m-0 p-4">{TEXT}</p>}
      </Popover>
    </>
  )
}
