import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { TagsInput } from "@sma1lboy/rove-ui/forms/tags-input.tsx"
import { useState } from "react"

const EMAIL = /^\S+@\S+\.\S+$/

export default function TagsInputEmails() {
  const [people, setPeople] = useState(["mira@acme.dev", "a-very-long-address-that-has-to-be-cut@engineering.acme.dev"])
  const [bad, setBad] = useState(false)
  return (
    <div className="flex w-80 max-w-full flex-col gap-2">
      <TagsInput
        label="Invite people"
        value={people}
        invalid={bad}
        placeholder="Paste addresses, separated by commas"
        className="w-full"
        check={(tag) => {
          setBad(!EMAIL.test(tag))
          return EMAIL.test(tag)
        }}
        onType={() => setBad(false)}
        onChange={(next) => {
          setBad(false)
          setPeople(next)
        }}
      />
      {bad && <ErrorLine className="pl-4">That is not an email address.</ErrorLine>}
    </div>
  )
}
