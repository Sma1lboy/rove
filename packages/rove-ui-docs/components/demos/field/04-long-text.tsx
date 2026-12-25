import { Field } from "@sma1lboy/rove-ui/forms/field.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { useState } from "react"

export default function FieldLongText() {
  const [value, setValue] = useState("")
  return (
    <div className="w-full max-w-xs">
      <Field
        label="每个会话结束后自动推送到远端仓库的分支名前缀"
        required
        inset
        hint="Thisisaverylongprefixwithoutanyspacesthatstillhastowrapinsidethefield/and-not-push-the-card-wider"
        error={value.length === 0 && "前缀不能为空，否则 Rove 不知道该把分支推到哪里。"}
      >
        <TextField
          label="Branch prefix"
          value={value}
          invalid={value.length === 0}
          placeholder="rove/"
          clearLabel="Clear"
          onChange={setValue}
          onBlur={() => {}}
          onKeyDown={() => {}}
          onClear={() => setValue("")}
        />
      </Field>
    </div>
  )
}
