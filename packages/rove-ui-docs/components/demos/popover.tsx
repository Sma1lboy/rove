import { Popover } from "@sma1lboy/rove-ui/popover.tsx"

export default function PopoverDemo() {
  return (
    <Popover label="Engine: claude" title="Pick an engine">
      {(close) => (
        <button type="button" className="px-2 py-1 text-left text-meta" onClick={close}>
          Claude
        </button>
      )}
    </Popover>
  )
}
