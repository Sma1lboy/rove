import { InputOtp } from "@sma1lboy/rove-ui/forms/input-otp.tsx"
import { useState } from "react"

export default function InputOtpLetters() {
  const [invite, setInvite] = useState("RV7K")
  const [pin, setPin] = useState("19")
  return (
    <div className="flex w-full flex-col items-center gap-4">
      <InputOtp label="Invite code" value={invite} onChange={setInvite} length={8} pattern="alphanumeric" />
      <InputOtp label="PIN" value={pin} onChange={setPin} length={4} mask />
      <InputOtp label="Expired code" value="731" onChange={() => {}} disabled />
    </div>
  )
}
