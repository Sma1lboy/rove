import { IconChevronDown } from "@tabler/icons-react"
export function Chevron(props: { readonly className?: string; readonly right?: boolean }) {
  return (
    <IconChevronDown
      className={`block size-2.5 flex-none transition-[rotate,opacity,color,translate] duration-150 ease-[ease] motion-reduce:transition-none ${props.right ? "-rotate-90 is-right" : ""} ${props.className ?? ""}`}
      stroke={3}
      aria-hidden="true"
    />
  )
}
