import { CHAT_PANEL, PickerMenu } from "@sma1lboy/rove-ui/chat-composer.tsx"

export default function ChatComposerPickerMenuEmpty() {
  return (
    <div className="w-full max-w-md pt-16">
      <div className={CHAT_PANEL}>
        <PickerMenu rows={[]} at={0} empty="No session matches zzz" onHover={() => {}} onPick={() => {}} />
        <p className="m-0 px-edge-4 py-3 text-title">@zzz</p>
      </div>
    </div>
  )
}
