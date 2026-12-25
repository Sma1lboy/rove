import { Field } from "@sma1lboy/rove-ui/forms/field.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { useState } from "react"

export default function FieldDisabledAndInvalid() {
  const [token, setToken] = useState("tok_expired_920")
  const expired = token.startsWith("tok_expired")
  return (
    <div className="flex w-full max-w-xs flex-col gap-4">
      <Field label="Organization" disabled hint="Ask an admin to change it.">
        <TextField label="Organization" value="acme-core" clearLabel="Clear" onChange={() => {}} disabled />
      </Field>
      <Field label="Access token" error={expired && "This token has expired. Paste a new one."}>
        <TextField
          label="Access token"
          value={token}
          invalid={expired}
          placeholder="Paste a token"
          clearLabel="Clear"
          onChange={setToken}
        />
      </Field>
    </div>
  )
}
