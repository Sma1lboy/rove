import { InputOtp } from "@sma1lboy/rove-ui/forms/input-otp.tsx"
import { useState } from "react"

export default function InputOtpDemo() {
  const [code, setCode] = useState("482")
  return <InputOtp label="Pairing code" value={code} onChange={setCode} />
}
