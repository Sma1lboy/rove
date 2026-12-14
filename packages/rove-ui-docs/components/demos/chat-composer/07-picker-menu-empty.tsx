import { PickerMenu } from "@sma1lboy/rove-ui/chat-composer.tsx"

export default function ChatComposerPickerMenuEmpty() {
  return (
    <div className="w-full max-w-md pt-16">
      <div className="relative">
        <PickerMenu rows={[]} at={0} empty="No session matches" onHover={() => {}} onPick={() => {}} />
        <div className="rounded-md border border-border bg-card px-3 py-2.5 text-body">@zzz</div>
      </div>
    </div>
  )
}
