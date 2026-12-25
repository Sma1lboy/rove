import { PhoneActions } from "@sma1lboy/rove-ui/phone.tsx"

export default function PhoneBusyAction() {
  return (
    <div className="flex w-full max-w-sm">
      <PhoneActions
        actions={[
          { label: "Discard", disabled: true },
          { label: "Merging", tone: "accent", busy: true, disabled: true },
        ]}
      />
    </div>
  )
}
