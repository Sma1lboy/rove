import { Popover } from "@sma1lboy/rove-ui/popover.tsx"

export default function PopoverSans() {
  return (
    <>
      <Popover label="Mono label" title="Mono">
        {() => <p className="m-0 px-2 py-1 text-meta">Default type</p>}
      </Popover>
      <Popover label="Sans label" title="Sans" sans>
        {() => <p className="m-0 px-2 py-1 text-meta">Sans type</p>}
      </Popover>
    </>
  )
}
