import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"

export default function OptionListDemo() {
  return (
    <div className="w-64">
      <OptionList
        autoFocus={false}
        heading="Engine"
        value="claude"
        options={[
          { id: "claude", label: "Claude" },
          { id: "codex", label: "Codex" },
        ]}
        onPick={() => {}}
      />
    </div>
  )
}
