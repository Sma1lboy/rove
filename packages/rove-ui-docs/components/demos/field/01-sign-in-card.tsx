import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Checkbox } from "@sma1lboy/rove-ui/forms/checkbox.tsx"
import { Field } from "@sma1lboy/rove-ui/forms/field.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { useState } from "react"

export default function FieldSignInCard() {
  const [email, setEmail] = useState("mira@acme.dev")
  const [code, setCode] = useState("")
  const [keep, setKeep] = useState(true)
  const [tried, setTried] = useState(false)
  const bad = tried && !/^\S+@\S+\.\S+$/.test(email)
  const empty = tried && code.length === 0
  return (
    <form
      className="flex w-full max-w-xs flex-col gap-4 rounded-panel bg-canvas p-5"
      onSubmit={(e) => {
        e.preventDefault()
        setTried(true)
      }}
    >
      <div className="flex flex-col gap-0.5">
        <strong className="font-sans text-display font-semibold text-foreground">Sign in to Rove</strong>
        <span className="font-sans text-meta text-subtle-foreground">Your sessions stay on your own machine.</span>
      </div>
      <Field label="Email" inset error={bad && "Enter an address like name@company.com."}>
        <TextField
          label="Email"
          value={email}
          invalid={bad}
          placeholder="name@company.com"
          clearLabel="Clear"
          onChange={setEmail}
          onBlur={() => {}}
          onKeyDown={() => {}}
          onClear={() => setEmail("")}
        />
      </Field>
      <Field label="Access code" inset side="Sent by email" error={empty && "Enter the code we sent you."}>
        <TextField
          label="Access code"
          value={code}
          invalid={empty}
          placeholder="8 characters"
          clearLabel="Clear"
          onChange={setCode}
          onBlur={() => {}}
          onKeyDown={() => {}}
          onClear={() => setCode("")}
        />
      </Field>
      <Checkbox checked={keep} onChange={setKeep} label="Keep me signed in on this computer" />
      <Button tone="primary" size="lg" type="submit">
        Sign in
      </Button>
    </form>
  )
}
