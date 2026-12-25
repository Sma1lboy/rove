import { InputOtp } from "@sma1lboy/rove-ui/forms/input-otp.tsx"
import { useState } from "react"

export default function InputOtpVerify() {
  const [code, setCode] = useState("")
  const [state, setState] = useState<"idle" | "busy" | "valid" | "invalid">("idle")
  return (
    <div className="flex flex-col items-center gap-2.5">
      <InputOtp
        label="Verification code"
        value={code}
        state={state}
        onChange={(next) => {
          setCode(next)
          setState("idle")
        }}
        onComplete={(full) => {
          setState("busy")
          window.setTimeout(() => setState(full === "246810" ? "valid" : "invalid"), 700)
        }}
      />
      <span className="font-sans text-meta text-subtle-foreground" aria-live="polite">
        {state === "busy" && "Checking the code"}
        {state === "valid" && "This phone is paired."}
        {state === "invalid" && "That code is wrong. Try 246810."}
        {state === "idle" && "Type the six digits shown on your computer."}
      </span>
    </div>
  )
}
