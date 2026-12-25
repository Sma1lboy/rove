import { Menu } from "@sma1lboy/rove-ui/menu.tsx"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { type ComponentProps, useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
] as const

const BRANCHES = [
  { value: "main", label: "main" },
  { value: "develop", label: "develop" },
] as const

export default function SelectSharedMenu() {
  const [engine, setEngine] = useState<string>("claude")
  const [branch, setBranch] = useState<string>("main")
  const [menu, setMenu] = useState<ComponentProps<typeof Menu>["state"]>(null)
  return (
    <>
      <Select label="Engine" value={engine} picks={ENGINES} onPick={setEngine} openMenu={setMenu} />
      <Select label="Base branch" value={branch} picks={BRANCHES} onPick={setBranch} openMenu={setMenu} />
      <Menu state={menu} onClose={() => setMenu(null)} />
    </>
  )
}
