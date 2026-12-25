import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { type ComponentProps, useState } from "react"

const BRANCHES = ["main", "develop", "release"]

export default function TextFieldSuggestions() {
  const [value, setValue] = useState("main")
  const [menu, setMenu] = useState<ComponentProps<typeof Menu>["state"]>(null)
  return (
    <>
      <TextField
        label="Base branch"
        value={value}
        placeholder="Base branch"
        clearLabel="Clear"
        onChange={setValue}
        onBlur={() => {}}
        onKeyDown={() => {}}
        onClear={() => setValue("")}
        onOpen={(box, target) =>
          setMenu({
            x: box.left,
            y: box.bottom + 4,
            minWidth: box.width,
            target,
            items: BRANCHES.map((name) => ({ label: name, checked: name === value, run: () => setValue(name) })),
          })
        }
      />
      <Menu state={menu} onClose={() => setMenu(null)} />
    </>
  )
}
