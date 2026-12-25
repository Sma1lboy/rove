import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton, PhoneBar } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneBarCenter() {
  return (
    <div className="w-full max-w-sm">
      <PhoneBar
        back={{ label: "Back", onClick: () => {} }}
        center={
          <span className="flex h-14 min-w-0 items-center">
            <span className="truncate font-medium">Rounding in refunds to the nearest cent</span>
          </span>
        }
      >
        <GlassButton label="More" onClick={() => {}}>
          <Icon name="more" size="lg" />
        </GlassButton>
      </PhoneBar>
    </div>
  )
}
