"use client"
import { ChatPage } from "@sma1lboy/rove-ui/blocks/chat-page.tsx"
import { PhoneChat } from "@sma1lboy/rove-ui/blocks/phone-chat.tsx"
import { SessionsBoard } from "@sma1lboy/rove-ui/blocks/sessions-board.tsx"

export function AgentBlock() {
  return (
    <div className="h-dvh bg-canvas">
      <ChatPage />
    </div>
  )
}

export function BoardBlock() {
  return (
    <div className="h-dvh bg-canvas p-2 sm:p-4">
      <SessionsBoard />
    </div>
  )
}

export function PhoneBlock() {
  return (
    <div className="grid h-dvh grid-cols-[minmax(0,1fr)] place-items-center bg-canvas sm:p-4">
      <div className="h-full max-h-184 w-97.5 max-w-full">
        <PhoneChat />
      </div>
    </div>
  )
}
