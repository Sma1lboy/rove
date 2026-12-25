import { Combobox } from "@sma1lboy/rove-ui/forms/combobox.tsx"
import { useState } from "react"

const PEOPLE = [
  {
    heading: "Your team",
    options: [
      { value: "mira", label: "Mira Okafor", keywords: ["design"] },
      { value: "jonas", label: "Jonas Lindqvist", keywords: ["backend"] },
      { value: "wei", label: "陈伟", keywords: ["chen wei", "ios"] },
      { value: "priya", label: "Priya Raman", keywords: ["infra"] },
    ],
  },
  {
    heading: "Bots",
    options: [
      { value: "review-bot", label: "Review bot" },
      { value: "release-bot", label: "Release bot" },
    ],
  },
] as const

export default function ComboboxPickSeveral() {
  const [values, setValues] = useState<string[]>(["mira", "wei"])
  return (
    <div className="w-72 max-w-full">
      <Combobox
        label="Reviewers"
        placeholder="Add a reviewer"
        empty="No one by that name."
        className="w-full"
        options={PEOPLE}
        values={values}
        onChange={setValues}
      />
    </div>
  )
}
