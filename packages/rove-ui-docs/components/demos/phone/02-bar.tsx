import { PhoneBar } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneBarExample() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <PhoneBar back={{ label: "Back", onClick: () => {} }} title="fix/login-redirect" />
      <PhoneBar
        frame="screen"
        titleKind="heading"
        back={{ label: "Close", kind: "close", onClick: () => {} }}
        title="Settings"
      />
    </div>
  )
}
